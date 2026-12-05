# Biblioteca de copias de seguridad (restic). Se usa después de comun.ps1.
#
# Diseño:
#  - Una sola herramienta (restic, BSD-2): cifra (AES-256), deduplica y guarda
#    versiones. Dos destinos con la MISMA clave: la USB y Cloudflare R2.
#  - La clave de cifrado vive en datos\config\restic.clave (solo SYSTEM y
#    Administradores). Sin ella NO se pueden abrir las copias: va también en
#    PAPEL, en la oficina (ver docs/INSTALACION-WINDOWS.md).
#  - Qué se copia:
#      copia-temporal\  = base SQLite (VACUUM INTO, nunca el archivo abierto),
#                         .env, certificado raíz de Caddy y resumen de datos
#      storage\app      = fotos de medidores, soportes de pago, logos, recibos

$script:NombreHost = 'acueducto'   # fijo: las copias se agrupan aunque cambie el nombre del PC
$script:EtiquetaRepo = 'undreocol'

function Cargar-ConfigCopias {
    $cfg = Leer-JsonConfig 'copias.json'
    if (-not $cfg) { throw 'Las copias aún no están configuradas. Ejecute CONFIGURAR-COPIAS.bat.' }
    return $cfg
}

function Horas-Copia {
    # Horas de la copia diaria guardadas en copias.json. Las configuraciones viejas
    # tenían una sola ("hora"): se les agrega la de la tarde.
    param($Cfg)
    if ($Cfg -and $Cfg.PSObject.Properties['horas'] -and $Cfg.horas) { return @($Cfg.horas) }
    $primera = '13:00'
    if ($Cfg -and $Cfg.PSObject.Properties['hora'] -and $Cfg.hora) { $primera = $Cfg.hora }
    return @($primera, '16:30')
}

function Leer-ArchivoClaves {
    # r2.env: líneas CLAVE=valor
    param([string]$Ruta)
    $h = @{}
    if (Test-Path $Ruta) {
        foreach ($l in (Get-Content -Path $Ruta -Encoding UTF8)) {
            if ($l -match '^\s*([A-Z0-9_]+)=(.*)$') { $h[$Matches[1]] = $Matches[2].Trim() }
        }
    }
    return $h
}

function Ruta-Usb {
    param($Cfg)
    if ($Cfg.PSObject.Properties['usb_ruta'] -and $Cfg.usb_ruta) { return (Join-Path $Cfg.usb_ruta 'UndreoCol-copias') }
    if (-not $script:EsWindows) { return $null }
    $etiqueta = 'UNDREOCOL'
    if ($Cfg.PSObject.Properties['usb_etiqueta'] -and $Cfg.usb_etiqueta) { $etiqueta = $Cfg.usb_etiqueta }
    $v = Get-Volume -ErrorAction SilentlyContinue | Where-Object { $_.FileSystemLabel -eq $etiqueta -and $_.DriveLetter } | Select-Object -First 1
    if (-not $v) { return $null }
    return ('{0}:\UndreoCol-copias' -f $v.DriveLetter)
}

function Probar-Conexion {
    # restic reintenta ~15 minutos si el servidor no responde: antes de llamarlo se
    # comprueba (máx. 8 s) que se puede abrir una conexión TCP al servidor de R2.
    param([string]$Url, [int]$Segundos = 8)
    try {
        $u = [Uri]$Url
        $puerto = $u.Port
        $cliente = New-Object System.Net.Sockets.TcpClient
        try {
            $tarea = $cliente.ConnectAsync($u.Host, $puerto)
            return ($tarea.Wait($Segundos * 1000) -and $cliente.Connected)
        } finally { $cliente.Close() }
    } catch { return $false }
}

function Obtener-Destinos {
    # Devuelve los destinos configurados: @{ Nombre; Repo; Entorno; Disponible; Motivo }
    param($Cfg)
    $destinos = @()
    if ($Cfg.PSObject.Properties['usar_usb'] -and $Cfg.usar_usb) {
        $ruta = Ruta-Usb $Cfg
        $destinos += [pscustomobject]@{
            Nombre = 'usb'; Repo = $ruta; Entorno = @{}
            Disponible = [bool]$ruta
            Motivo = $(if ($ruta) { '' } else { 'No está conectada la memoria USB (etiqueta ' + $Cfg.usb_etiqueta + ').' })
        }
    }
    if ($Cfg.PSObject.Properties['usar_r2'] -and $Cfg.usar_r2) {
        $claves = Leer-ArchivoClaves (Join-Path $script:Config 'r2.env')
        $endpoint = $null
        if ($Cfg.PSObject.Properties['r2_endpoint'] -and $Cfg.r2_endpoint) { $endpoint = $Cfg.r2_endpoint.TrimEnd('/') }
        else { $endpoint = "https://$($Cfg.r2_cuenta).r2.cloudflarestorage.com" }
        $destinos += [pscustomobject]@{
            Nombre = 'r2'; Repo = "s3:$endpoint/$($Cfg.r2_bucket)"
            Entorno = @{
                AWS_ACCESS_KEY_ID     = $claves['AWS_ACCESS_KEY_ID']
                AWS_SECRET_ACCESS_KEY = $claves['AWS_SECRET_ACCESS_KEY']
                AWS_DEFAULT_REGION    = 'auto'
            }
            Disponible = [bool]($claves['AWS_ACCESS_KEY_ID'] -and $claves['AWS_SECRET_ACCESS_KEY'])
            Motivo = $(if ($claves['AWS_ACCESS_KEY_ID']) { '' } else { 'Faltan las llaves de Cloudflare R2 (datos\config\r2.env).' })
        }
        if ($destinos[-1].Disponible -and -not (Probar-Conexion -Url $endpoint)) {
            $destinos[-1].Disponible = $false
            $destinos[-1].Motivo = 'No hay conexión con Cloudflare R2 (¿hay internet?).'
        }
    }
    return $destinos
}

function Invocar-Restic {
    # Ejecuta restic contra un destino. $ArchivoClave: archivo con la clave del repositorio.
    param(
        [Parameter(Mandatory)]$Destino,
        [Parameter(Mandatory)][string[]]$Argumentos,
        [string]$ArchivoClave,
        [string]$Archivo = 'copias.log',
        [switch]$IgnorarError,
        [switch]$Silencioso
    )
    if (-not $ArchivoClave) { $ArchivoClave = Join-Path $script:Config 'restic.clave' }
    $anteriores = @{}
    # GOGC/GOMEMLIMIT: restic (Go) usa menos memoria durante la copia, a cambio de algo más
    # de procesador; importa en PC de 4 GB, donde la copia corre mientras se trabaja.
    $vars = @{ RESTIC_REPOSITORY = $Destino.Repo; RESTIC_PASSWORD_FILE = $ArchivoClave; RESTIC_CACHE_DIR = (Join-Path $script:Datos 'restic-cache'); GOGC = '50'; GOMEMLIMIT = '256MiB' }
    foreach ($k in $Destino.Entorno.Keys) { $vars[$k] = $Destino.Entorno[$k] }
    foreach ($k in $vars.Keys) { $anteriores[$k] = [Environment]::GetEnvironmentVariable($k); [Environment]::SetEnvironmentVariable($k, $vars[$k]) }
    try {
        return (Ejecutar -Exe (Ruta-Herramienta 'restic') -Argumentos $Argumentos -Archivo $Archivo -IgnorarError:$IgnorarError -Silencioso:$Silencioso)
    } finally {
        foreach ($k in $vars.Keys) { [Environment]::SetEnvironmentVariable($k, $anteriores[$k]) }
    }
}

function Asegurar-Repositorio {
    # Crea el repositorio cifrado si todavía no existe.
    param($Destino, [string]$ArchivoClave)
    $null = Invocar-Restic -Destino $Destino -Argumentos @('cat', 'config') -ArchivoClave $ArchivoClave -IgnorarError -Silencioso
    if ($script:UltimoCodigo -ne 0) {
        if ($Destino.Nombre -eq 'usb') { New-Item -ItemType Directory -Path $Destino.Repo -Force | Out-Null }
        Log "  Creando el repositorio cifrado en $($Destino.Nombre)..." 'copias.log'
        $null = Invocar-Restic -Destino $Destino -Argumentos @('init') -ArchivoClave $ArchivoClave
    }
}

function Leer-EstadoCopias {
    $e = Leer-JsonConfig 'estado-copias.json'
    if (-not $e) { $e = [pscustomobject]@{} }
    return $e
}

function Guardar-EstadoCopia {
    param([string]$Destino, [bool]$Ok, [string]$Mensaje)
    $e = Leer-EstadoCopias
    $ahora = (Get-Date).ToString('s')
    $previo = $null
    if ($e.PSObject.Properties[$Destino]) { $previo = $e.$Destino }
    $ultimoOk = $null
    if ($previo -and $previo.PSObject.Properties['ultimo_ok']) { $ultimoOk = $previo.ultimo_ok }
    if ($Ok) { $ultimoOk = $ahora }
    $nuevo = [pscustomobject]@{ ultimo_intento = $ahora; ok = $Ok; ultimo_ok = $ultimoOk; mensaje = $Mensaje }
    if ($e.PSObject.Properties[$Destino]) { $e.$Destino = $nuevo } else { $e | Add-Member -NotePropertyName $Destino -NotePropertyValue $nuevo }
    Guardar-JsonConfig 'estado-copias.json' $e
}

function Actualizar-Alerta {
    # Deja un archivo bien visible en el Escritorio si las copias fallan o están
    # atrasadas; lo borra cuando todo vuelve a estar bien.
    param([int]$HorasMaximas = 36)
    if (-not $script:EsWindows) { return }
    $archivo = Join-Path $env:PUBLIC 'Desktop\ALERTA-COPIAS-UNDREOCOL.txt'
    $cfg = Leer-JsonConfig 'copias.json'
    if (-not $cfg) { return }
    $problemas = @()
    $estado = Leer-EstadoCopias
    foreach ($d in (Obtener-Destinos $cfg)) {
        $e = $null
        if ($estado.PSObject.Properties[$d.Nombre]) { $e = $estado.($d.Nombre) }
        if (-not $e -or -not $e.ultimo_ok) { $problemas += "La copia a '$($d.Nombre)' todavía no se ha hecho nunca."; continue }
        $horas = ((Get-Date) - [datetime]$e.ultimo_ok).TotalHours
        if ($horas -gt $HorasMaximas) { $problemas += ("La última copia a '{0}' fue hace {1:N0} horas. {2}" -f $d.Nombre, $horas, $e.mensaje) }
    }
    if ($problemas.Count -gt 0) {
        $txt = "ATENCIÓN: las copias de seguridad de UndreoCol tienen problemas`r`n`r`n" + ($problemas -join "`r`n") +
            "`r`n`r`nQué hacer: conecte la memoria USB, revise que haya internet y ejecute COPIA-AHORA.bat (carpeta C:\UndreoCol).`r`nSi no se resuelve, avise a quien instaló el sistema."
        try { [System.IO.File]::WriteAllText($archivo, $txt, (New-Object System.Text.UTF8Encoding($true))) } catch { }
    } elseif (Test-Path $archivo) {
        Remove-Item $archivo -Force -ErrorAction SilentlyContinue
    }
}
