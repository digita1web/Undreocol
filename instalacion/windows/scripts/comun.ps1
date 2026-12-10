# Funciones comunes de los scripts de UndreoCol para Windows.
# Se usa con:  . (Join-Path $PSScriptRoot 'comun.ps1'); Iniciar-Entorno -Raiz $Raiz
#
# Compatible con Windows PowerShell 5.1 (el que trae Windows 10/11): no usar
# sintaxis de PowerShell 7 (operador ternario, ??, &&, ||).
# Este archivo se guarda en UTF-8 CON BOM para que 5.1 lea bien las tildes.

$ErrorActionPreference = 'Stop'
$script:EsWindows = ($env:OS -eq 'Windows_NT')

try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

function Iniciar-Entorno {
    param(
        [string]$Raiz = 'C:\UndreoCol',
        # Solo para pruebas en Linux: usa php/caddy/restic que ya estén en el PATH.
        [switch]$HerramientasDelSistema
    )
    $script:Raiz = $Raiz
    $script:HerramientasDelSistema = [bool]$HerramientasDelSistema
    $script:App       = Join-Path $Raiz 'app'
    $script:Be        = Join-Path $script:App 'be'
    $script:Fe        = Join-Path $script:App 'fe'
    $script:FeDist    = Join-Path $script:Fe 'dist'
    $script:Herr      = Join-Path $Raiz 'herramientas'
    $script:Datos     = Join-Path $Raiz 'datos'
    $script:Storage   = Join-Path $script:Datos 'storage'
    $script:Config    = Join-Path $script:Datos 'config'
    $script:Logs      = Join-Path $script:Datos 'logs'
    $script:CaddyDatos = Join-Path $script:Datos 'caddy'
    $script:CopiaTmp  = Join-Path $script:Datos 'copia-temporal'
    $script:DbRuta    = Join-Path $script:Datos 'database.sqlite'
    $script:Paquete   = Split-Path -Parent $PSScriptRoot   # carpeta con scripts\, plantillas\, app\
    $script:Versiones = Import-PowerShellDataFile (Join-Path $script:Paquete 'versiones.psd1')
    foreach ($d in @($script:Datos, $script:Config, $script:Logs)) {
        if (-not (Test-Path $d)) { New-Item -ItemType Directory -Path $d -Force | Out-Null }
    }
}

function Nombre-Exe([string]$nombre) {
    if ($script:EsWindows) { return "$nombre.exe" }
    return $nombre
}

function Ruta-Herramienta {
    # Devuelve la ruta del ejecutable: 'php', 'php-cgi', 'caddy', 'restic' o 'cloudflared'.
    param([Parameter(Mandatory)][ValidateSet('php', 'php-cgi', 'caddy', 'restic', 'cloudflared')][string]$Nombre)
    if (-not $script:HerramientasDelSistema) {
        $sub = $Nombre
        if ($Nombre -eq 'php-cgi') { $sub = 'php' }
        $ruta = Join-Path (Join-Path $script:Herr $sub) (Nombre-Exe $Nombre)
        if (Test-Path $ruta) { return $ruta }
    }
    $cmd = Get-Command (Nombre-Exe $Nombre) -CommandType Application -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    throw "No se encontró $Nombre. Vuelva a ejecutar INSTALAR.bat."
}

function Log {
    param([string]$Mensaje, [string]$Archivo = 'instalacion.log')
    $linea = '{0:yyyy-MM-dd HH:mm:ss}  {1}' -f (Get-Date), $Mensaje
    Write-Host $Mensaje
    try {
        if (Test-Path $script:Logs) { Add-Content -Path (Join-Path $script:Logs $Archivo) -Value $linea -Encoding UTF8 }
    } catch { }
}

function Titulo([string]$texto) {
    Write-Host ''
    Write-Host ('=' * 64) -ForegroundColor Green
    Write-Host "  $texto" -ForegroundColor Green
    Write-Host ('=' * 64) -ForegroundColor Green
}

function Ejecutar {
    # Ejecuta un programa externo, registra su salida y falla si el código no es 0.
    # (En PowerShell 5.1, redirigir stderr con $ErrorActionPreference='Stop' lanza
    # una excepción por cada línea de error: por eso se baja a 'Continue' aquí.)
    param(
        [Parameter(Mandatory)][string]$Exe,
        [string[]]$Argumentos = @(),
        [string]$Archivo = 'instalacion.log',
        [switch]$Silencioso,
        [switch]$IgnorarError
    )
    $previo = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $salida = @(& $Exe @Argumentos 2>&1 | ForEach-Object { $_.ToString() })
        $codigo = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previo
    }
    if (-not $Silencioso) { foreach ($l in $salida) { if ($l.Trim()) { Log "    $l" $Archivo } } }
    if ($codigo -ne 0 -and -not $IgnorarError) {
        throw "Falló: $(Split-Path -Leaf $Exe) $($Argumentos -join ' ') (código $codigo)"
    }
    $script:UltimoCodigo = $codigo
    return $salida
}

function Artisan {
    param([Parameter(Mandatory)][string[]]$Argumentos, [switch]$Silencioso, [switch]$IgnorarError, [string]$Archivo = 'instalacion.log')
    $php = Ruta-Herramienta 'php'
    Push-Location $script:Be
    try {
        $todo = @('artisan') + $Argumentos
        return (Ejecutar -Exe $php -Argumentos $todo -Silencioso:$Silencioso -IgnorarError:$IgnorarError -Archivo $Archivo)
    } finally { Pop-Location }
}

function Clave-Aleatoria {
    # Sin caracteres confusos (0/O, 1/l/I) para que sea fácil de copiar a mano.
    param([int]$Largo = 16)
    $alfabeto = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    $bytes = New-Object 'byte[]' ($Largo * 2)
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $salida = New-Object System.Text.StringBuilder
    $i = 0
    while ($salida.Length -lt $Largo) {
        # Se descartan los bytes que sesgarían el reparto (rechazo).
        if ($bytes[$i] -lt (256 - (256 % $alfabeto.Length))) { [void]$salida.Append($alfabeto[$bytes[$i] % $alfabeto.Length]) }
        $i++
        if ($i -ge $bytes.Length) { $rng2 = [System.Security.Cryptography.RandomNumberGenerator]::Create(); $rng2.GetBytes($bytes); $rng2.Dispose(); $i = 0 }
    }
    return $salida.ToString()
}

function Proteger-Archivo {
    # Solo SYSTEM y Administradores pueden leer los archivos con claves.
    param([Parameter(Mandatory)][string]$Ruta)
    if ($script:EsWindows) {
        $null = & icacls.exe $Ruta /inheritance:r /grant:r '*S-1-5-18:(F)' '*S-1-5-32-544:(F)' 2>&1
    } else {
        & chmod 600 $Ruta
    }
}

function Escribir-Texto {
    # UTF-8 sin BOM (el .env y los archivos de claves no deben llevar BOM).
    param([string]$Ruta, [string]$Contenido)
    [System.IO.File]::WriteAllText($Ruta, $Contenido, (New-Object System.Text.UTF8Encoding($false)))
}

function Leer-JsonConfig {
    param([string]$Nombre)
    $ruta = Join-Path $script:Config $Nombre
    if (-not (Test-Path $ruta)) { return $null }
    return (Get-Content -Raw -Path $ruta -Encoding UTF8 | ConvertFrom-Json)
}

function Guardar-JsonConfig {
    param([string]$Nombre, $Objeto)
    Escribir-Texto (Join-Path $script:Config $Nombre) ($Objeto | ConvertTo-Json -Depth 6)
}

function Ruta-CaRaiz {
    # Certificado raíz que crea Caddy la primera vez que atiende HTTPS.
    return (Join-Path $script:CaddyDatos 'caddy/pki/authorities/local/root.crt')
}

function Sufijo-Puerto([int]$Puerto) {
    if ($Puerto -eq 443) { return '' }
    return ":$Puerto"
}

function Reemplazar-Plantilla {
    param([string]$Texto, [hashtable]$Valores)
    foreach ($k in $Valores.Keys) { $Texto = $Texto.Replace('{{' + $k + '}}', [string]$Valores[$k]) }
    if ($Texto -match '\{\{[A-Z_]+\}\}') { throw "Quedó un marcador sin reemplazar en la plantilla: $($Matches[0])" }
    return $Texto
}

function Normalizar-RutaCaddy([string]$ruta) {
    # Caddy acepta barras normales también en Windows; evita problemas con '\'.
    return ($ruta -replace '\\', '/')
}

function Procesos-PhpRecomendados {
    # Cuántos php-cgi dejar encendidos según la memoria del PC. Cada uno ocupa memoria
    # aunque no haga nada; un acueducto pequeño casi nunca tiene más de 2 peticiones a la
    # vez (las demás esperan milisegundos en la cola). 4 GB → 2 · hasta 8 GB → 3 · más → 4.
    param([double]$MemoriaGb = -1)
    if ($MemoriaGb -lt 0) {
        $MemoriaGb = 8
        try {
            if ($script:EsWindows) { $MemoriaGb = (Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB }
            elseif (Test-Path '/proc/meminfo') { $MemoriaGb = [double](((Get-Content '/proc/meminfo' -TotalCount 1) -replace '\D', '')) / 1MB }
        } catch { }
    }
    if ($MemoriaGb -le 5) { return 2 }
    if ($MemoriaGb -le 9) { return 3 }
    return 4
}

function Escribir-Caddyfile {
    # Genera Caddyfile a partir de la plantilla.
    #   Modo 'fastcgi' (Windows): N procesos php-cgi en 127.0.0.1:9000… (N según la memoria del
    #   PC: Procesos-PhpRecomendados). servidor.ps1 lanza exactamente los puertos de este archivo.
    #   Modo 'http' (solo pruebas en Linux): php -S en 127.0.0.1:8000.
    param(
        [Parameter(Mandatory)][string]$Ip,
        [int]$PuertoHttps = 443,
        [int]$PuertoHttp = 80,
        [ValidateSet('fastcgi', 'http')][string]$ModoPhp = 'fastcgi',
        [int]$ProcesosPhp = 0
    )
    if ($ProcesosPhp -le 0) { $ProcesosPhp = Procesos-PhpRecomendados }
    $plantilla = Get-Content -Raw -Path (Join-Path $script:Paquete 'plantillas/Caddyfile.plantilla') -Encoding UTF8
    if ($ModoPhp -eq 'fastcgi') {
        $puertos = 0..($ProcesosPhp - 1) | ForEach-Object { "127.0.0.1:$(9000 + $_)" }
        # Si un php-cgi se está reiniciando, Caddy reintenta con otro durante 10 s
        # (en vez de responder 502 a un celular que está sincronizando).
        $bloque = "`t`tphp_fastcgi " + ($puertos -join ' ') + " {`n`t`t`tlb_try_duration 10s`n`t`t`tlb_try_interval 250ms`n`t`t`tfail_duration 10s`n`t`t}"
    } else {
        $bloque = "`t`treverse_proxy 127.0.0.1:8000"
    }
    $texto = Reemplazar-Plantilla $plantilla @{
        IP                  = $Ip
        PUERTO_HTTPS        = $PuertoHttps
        PUERTO_HTTP         = $PuertoHttp
        SUFIJO_PUERTO_HTTPS = (Sufijo-Puerto $PuertoHttps)
        BE_PUBLIC           = (Normalizar-RutaCaddy (Join-Path $script:Be 'public'))
        FE_DIST             = (Normalizar-RutaCaddy $script:FeDist)
        LOGS                = (Normalizar-RutaCaddy $script:Logs)
        CA_DIR              = (Normalizar-RutaCaddy $script:CaddyDatos)
        STORAGE_PUBLICO     = (Normalizar-RutaCaddy (Join-Path $script:Storage 'app/public'))
        BLOQUE_PHP          = $bloque
        PUERTO_TUNEL        = $script:PuertoTunel
    }
    $destino = Join-Path $script:Config 'Caddyfile'
    Escribir-Texto $destino $texto
    return $destino
}

function Escribir-RutaDatos {
    # Le dice a Laravel dónde está la carpeta storage (fuera del código).
    # Lo lee be/bootstrap/app.php.
    $ruta = (Join-Path $script:Be 'bootstrap/ruta-datos.php')
    $storage = $script:Storage -replace "'", "\'"
    Escribir-Texto $ruta "<?php return '$storage';`n"
}

function Crear-CarpetasStorage {
    foreach ($s in @('app', 'framework/cache/data', 'framework/sessions', 'framework/views', 'logs')) {
        $d = Join-Path $script:Storage $s
        if (-not (Test-Path $d)) { New-Item -ItemType Directory -Path $d -Force | Out-Null }
    }
}

function Poner-ValorEnv {
    # Cambia (o agrega) una línea CLAVE=valor del .env.
    param([string]$Archivo, [string]$Clave, [string]$Valor)
    $lineas = @()
    if (Test-Path $Archivo) { $lineas = @(Get-Content -Path $Archivo -Encoding UTF8) }
    $hallada = $false
    $nuevas = foreach ($l in $lineas) {
        if ($l -match ('^' + [regex]::Escape($Clave) + '=')) { $hallada = $true; "$Clave=$Valor" } else { $l }
    }
    if (-not $hallada) { $nuevas = @($nuevas) + "$Clave=$Valor" }
    Escribir-Texto $Archivo (($nuevas -join "`n") + "`n")
}

function Detectar-Ip {
    # La IP de la red local por la que sale este PC (la del Wi‑Fi o cable de la oficina).
    if (-not $script:EsWindows) {
        $ip = (& hostname -I).Split(' ')[0]
        return [pscustomobject]@{ Ip = $ip; Dhcp = $true; Interfaz = 0; Nombre = 'prueba' }
    }
    $ruta = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object RouteMetric | Select-Object -First 1
    if (-not $ruta) { return $null }
    $dir = Get-NetIPAddress -InterfaceIndex $ruta.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1
    if (-not $dir) { return $null }
    return [pscustomobject]@{
        Ip       = $dir.IPAddress
        Dhcp     = ($dir.PrefixOrigin -eq 'Dhcp')
        Interfaz = $ruta.InterfaceIndex
        Nombre   = (Get-NetAdapter -InterfaceIndex $ruta.InterfaceIndex -ErrorAction SilentlyContinue).Name
    }
}

function Es-Administrador {
    if (-not $script:EsWindows) { return $true }
    $id = [Security.Principal.WindowsIdentity]::GetCurrent()
    return (New-Object Security.Principal.WindowsPrincipal $id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Servidor-Probar {
    # Pide https://IP/api/health a la MISMA dirección que usan los celulares.
    #  - No se usa 127.0.0.1 con cabecera Host: en Windows PowerShell 5.1 "Host" es
    #    una cabecera restringida (Invoke-WebRequest lanza excepción) y, sin SNI,
    #    Caddy no encuentra certificado para 127.0.0.1 (trampa T30).
    #  - Sin proxy: el proxy del sistema no conoce la red de la oficina.
    #  - Es solo una prueba de vida: no se valida el certificado aquí.
    param([string]$Ip, [int]$PuertoHttps = 443)
    $url = "https://$Ip$(Sufijo-Puerto $PuertoHttps)/api/health"
    if ($PSVersionTable.PSVersion.Major -ge 6) {
        try {
            $r = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 10 -SkipCertificateCheck -NoProxy
            return ($r.StatusCode -eq 200)
        } catch { return $false }
    }
    $previo = [System.Net.ServicePointManager]::ServerCertificateValidationCallback
    try {
        [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12
        [System.Net.ServicePointManager]::ServerCertificateValidationCallback = { $true }
        $req = [System.Net.HttpWebRequest]::Create($url)
        $req.Proxy = $null
        $req.Timeout = 10000
        $resp = $req.GetResponse()
        try { return ([int]$resp.StatusCode -eq 200) } finally { $resp.Close() }
    } catch { return $false } finally { [System.Net.ServicePointManager]::ServerCertificateValidationCallback = $previo }
}

function Quitar-ArchivosBase {
    # Borra los archivos auxiliares de SQLite (modo WAL) de una base. Se llama SOLO
    # con el servidor detenido, antes de reemplazar database.sqlite: un -wal viejo
    # junto a una base nueva la daña (trampa T31).
    param([string]$Ruta = $script:DbRuta)
    foreach ($s in @('-wal', '-shm', '-journal')) {
        if (Test-Path ($Ruta + $s)) { Remove-Item ($Ruta + $s) -Force }
    }
}

function Asegurar-AjustesBase {
    # SQLite en modo WAL con espera ante bloqueos: varios procesos PHP escriben a la
    # vez (celulares sincronizando y subiendo fotos). Se agrega a .env viejos
    # (restaurados o anteriores a este ajuste).
    param([string]$ArchivoEnv)
    $texto = ''
    if (Test-Path $ArchivoEnv) { $texto = Get-Content -Raw -Path $ArchivoEnv -Encoding UTF8 }
    foreach ($par in @(@('DB_JOURNAL_MODE', 'wal'), @('DB_BUSY_TIMEOUT', '15000'), @('DB_SYNCHRONOUS', 'normal'))) {
        if ($texto -notmatch ('(?m)^' + $par[0] + '=')) { Poner-ValorEnv $ArchivoEnv $par[0] $par[1] }
    }
    # Identificador de ESTE PC (ata la licencia en línea al equipo). Se escribe siempre con
    # el valor del PC actual: un .env restaurado en otro PC no se lleva el del PC viejo.
    $equipo = Identificador-Equipo
    if ($equipo) { Poner-ValorEnv $ArchivoEnv 'UNDREOCOL_EQUIPO' $equipo }
    # Certificado raíz de la red local: su huella va en el QR de la app (APK) del lector.
    # Siempre con la ruta de ESTE PC (un .env restaurado trae la del PC viejo).
    Poner-ValorEnv $ArchivoEnv 'UNDREOCOL_CA_ARCHIVO' (Join-Path $script:CaddyDatos 'UndreoCol-CA.crt')
}

function Identificador-Equipo {
    # MachineGuid de Windows: único por instalación de Windows. En las pruebas de Linux, vacío.
    if (-not $script:EsWindows) { return $env:UNDREOCOL_EQUIPO_PRUEBA }
    try { return [string](Get-ItemPropertyValue -Path 'HKLM:\SOFTWARE\Microsoft\Cryptography' -Name 'MachineGuid' -ErrorAction Stop) } catch { return '' }
}

# ---------------------------------------------------------------------------
# Servicio y tareas programadas (solo Windows)
# ---------------------------------------------------------------------------
$script:PuertoTunel   = 8081          # Caddy escucha aquí SOLO en 127.0.0.1; cloudflared le entrega lo que llega de internet
$script:ServicioTunel = 'Cloudflared' # nombre que le pone «cloudflared service install»
$script:TareaServidor = 'UndreoCol - Servidor'
$script:TareaCopia    = 'UndreoCol - Copia diaria'
$script:TareaActualizacion = 'UndreoCol - Actualizaciones'

function Detener-Servidor {
    if (-not $script:EsWindows) {
        # Pruebas en Linux: servidor.ps1 deja sus PID en datos/servidor.pids.
        # El supervisor relanza lo que muera: se repite hasta que no aparezcan PID
        # nuevos (si se mata a los hijos antes que al supervisor, este los relanza).
        $f = Join-Path $script:Datos 'servidor.pids'
        for ($vuelta = 0; $vuelta -lt 6 -and (Test-Path $f); $vuelta++) {
            $ids = @(Get-Content $f | Where-Object { $_ })
            Remove-Item $f -Force
            foreach ($id in $ids) { & kill $id 2>$null }
            Start-Sleep -Seconds 2
        }
        return
    }
    Stop-ScheduledTask -TaskName $script:TareaServidor -ErrorAction SilentlyContinue
    # Los procesos hijos pueden quedar vivos al detener la tarea: se cierran por ruta.
    Get-Process -Name 'php-cgi', 'caddy' -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -and $_.Path.StartsWith($script:Raiz, [StringComparison]::OrdinalIgnoreCase) } |
        Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
}

function Iniciar-Servidor {
    param([string]$ModoPhp = 'fastcgi')
    if ($script:EsWindows) { Start-ScheduledTask -TaskName $script:TareaServidor; return }
    # Pruebas en Linux: se lanza el supervisor sin tarea programada.
    $guion = Join-Path $script:Raiz 'scripts/servidor.ps1'
    $args_ = @('-NoProfile', '-File', $guion, '-Raiz', $script:Raiz, '-ModoPhp', $ModoPhp)
    if ($script:HerramientasDelSistema) { $args_ += '-HerramientasDelSistema' }
    $p = Start-Process -FilePath 'pwsh' -ArgumentList $args_ -PassThru -RedirectStandardOutput (Join-Path $script:Logs 'supervisor.out') -RedirectStandardError (Join-Path $script:Logs 'supervisor.err')
    Add-Content -Path (Join-Path $script:Datos 'servidor.pids') -Value $p.Id
}

function Registrar-TareaServidor {
    if (-not $script:EsWindows) { return }
    # El script del servidor se instala junto a la app (sobrevive aunque se borre la carpeta del paquete).
    $guion = Join-Path $script:Raiz 'scripts\servidor.ps1'
    $arg = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$guion`" -Raiz `"$($script:Raiz)`""
    $accion = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arg
    $gatillo = New-ScheduledTaskTrigger -AtStartup
    $ajustes = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
        -RestartCount 99 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
    $principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
    Register-ScheduledTask -TaskName $script:TareaServidor -Action $accion -Trigger $gatillo -Settings $ajustes -Principal $principal `
        -Description 'Servidor web HTTPS y PHP de UndreoCol. Arranca con Windows.' -Force | Out-Null
    Registrar-TareaActualizacion
}

function Registrar-TareaActualizacion {
    # Cada 10 minutos pregunta al sistema si debe actualizarse (pedido del administrador en
    # Ajustes, o modo automático de noche). Casi siempre responde «nada» en un instante; la
    # consulta a internet la limita el propio sistema (cada 6 horas).
    # También manda el «sigo vivo» al panel del proveedor (tiempo real), cada 10 minutos.
    if (-not $script:EsWindows) { return }
    $guion = Join-Path $script:Raiz 'scripts\actualizar-en-linea.ps1'
    $arg = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$guion`" -Raiz `"$($script:Raiz)`""
    $accion = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arg
    $gatillo = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddMinutes(5) -RepetitionInterval (New-TimeSpan -Minutes 10)
    $ajustes = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
        -ExecutionTimeLimit (New-TimeSpan -Hours 3) -MultipleInstances IgnoreNew
    $principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
    Register-ScheduledTask -TaskName $script:TareaActualizacion -Action $accion -Trigger $gatillo -Settings $ajustes -Principal $principal `
        -Description 'Aplica las actualizaciones de UndreoCol firmadas por el proveedor (cuando el administrador lo pide o de noche si está activado).' -Force | Out-Null
}

function Registrar-TareaCopia {
    # Dos copias al día: al mediodía y antes del cierre de la oficina (5–6 p. m.), para
    # no perder una tarde de lecturas sincronizadas si el PC se daña de noche.
    param([string[]]$Horas = @('13:00', '16:30'))
    if (-not $script:EsWindows) { return }
    $guion = Join-Path $script:Raiz 'scripts\respaldar.ps1'
    $arg = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$guion`" -Raiz `"$($script:Raiz)`""
    $accion = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arg
    $gatillo = @($Horas | ForEach-Object { New-ScheduledTaskTrigger -Daily -At $_ })
    # StartWhenAvailable: si el PC estaba apagado a esa hora, la copia corre al encenderlo.
    $ajustes = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
        -ExecutionTimeLimit (New-TimeSpan -Hours 3) -MultipleInstances IgnoreNew
    $principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
    Register-ScheduledTask -TaskName $script:TareaCopia -Action $accion -Trigger $gatillo -Settings $ajustes -Principal $principal `
        -Description 'Copia de seguridad cifrada de UndreoCol (USB y Cloudflare R2).' -Force | Out-Null
}

# ---------------------------------------------------------------------------
# Túnel de Cloudflare (cloudflared): acceso desde datos móviles
# ---------------------------------------------------------------------------
# El token de conexión del PC es un SECRETO (lo crea scripts/cloudflare/tunel_acueducto.py): nunca se
# escribe en los registros ni en mensajes de error.
function Validar-TokenTunel {
    # El token de cloudflared es Base64 de {"a":cuenta,"t":túnel,"s":secreto}. Devuelve el token limpio,
    # o $null si no tiene esa forma (así un texto pegado a medias no llega a instalar un servicio roto).
    param([string]$Token)
    $t = ([string]$Token) -replace '\s', ''
    if ($t -notmatch '^[A-Za-z0-9+/=_-]{60,1500}$') { return $null }
    try {
        $b = $t.Replace('-', '+').Replace('_', '/')
        while ($b.Length % 4) { $b += '=' }
        $j = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b)) | ConvertFrom-Json
        if ($j.a -and $j.s -and ([string]$j.t -match '^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$')) { return $t }
    } catch { $null = $_ }   # no es Base64/JSON: se devuelve $null
    return $null
}

function Validar-UrlPublica {
    # Solo https://<un-subdominio>.undreocol.com (la misma regla que aplican el servidor y la app).
    param([string]$Url)
    $u = ([string]$Url).Trim().TrimEnd('/').ToLower()
    if ($u -match '^https://[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?\.undreocol\.com$') { return $u }
    return $null
}

function Servicio-Tunel {
    if (-not $script:EsWindows) { return $null }
    return (Get-Service -Name $script:ServicioTunel -ErrorAction SilentlyContinue)
}

function Detener-ServicioTunel {
    # Antes de reemplazar cloudflared.exe (un programa en marcha no se puede sobrescribir).
    $svc = Servicio-Tunel
    if ($svc -and $svc.Status -ne 'Stopped') { Stop-Service -Name $script:ServicioTunel -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 2 }
    return [bool]$svc
}

function Quitar-ServicioTunel {
    if (-not $script:EsWindows) { return }
    $svc = Servicio-Tunel
    if (-not $svc) { return }
    Stop-Service -Name $script:ServicioTunel -Force -ErrorAction SilentlyContinue
    $cf = Join-Path (Join-Path $script:Herr 'cloudflared') 'cloudflared.exe'
    if (Test-Path $cf) { $null = & $cf service uninstall 2>&1 }
    if (Servicio-Tunel) { $null = & sc.exe delete $script:ServicioTunel 2>&1 }
    Log '  Servicio del túnel (Cloudflared) quitado.'
}

function Instalar-ServicioTunel {
    # «cloudflared service install <token>» (lo oficial de Cloudflare): servicio de Windows que arranca
    # solo con el PC y se reinicia si se cae. Después se fija el protocolo http2 (TCP): el de
    # por defecto usa UDP y muchas redes lo bloquean (hallazgo del 2026-12-09), y se apaga la
    # autoactualización para que el programa sea siempre el verificado con SHA-256 en versiones.psd1.
    param([Parameter(Mandatory)][string]$Token)
    if (-not $script:EsWindows) { Log '  (pruebas en Linux: no se instala el servicio del túnel)'; return }
    $cf = Ruta-Herramienta 'cloudflared'
    $limpiar = { param($t) if ($null -eq $t) { return '' } return ([string]$t).Replace($Token, '***') }
    if (Servicio-Tunel) { Quitar-ServicioTunel }
    $previo = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    try {
        $salida = @(& $cf service install $Token 2>&1 | ForEach-Object { & $limpiar $_.ToString() })
        $codigo = $LASTEXITCODE
    } finally { $ErrorActionPreference = $previo }
    foreach ($l in $salida) { if ($l.Trim()) { Log "    $l" } }
    if ($codigo -ne 0 -or -not (Servicio-Tunel)) { throw "No se pudo instalar el servicio del túnel (código $codigo). Revise datos\logs\instalacion.log." }
    # Línea de comando del servicio: siempre http2, sin autoactualización.
    $nombre = $script:ServicioTunel
    $ruta = (Get-CimInstance Win32_Service -Filter "Name='$nombre'").PathName
    if ($ruta -notmatch '--protocol\s+http2' -or $ruta -notmatch '--no-autoupdate') {
        $nueva = '"{0}" tunnel --no-autoupdate --protocol http2 run --token {1}' -f $cf, $Token
        # Se escribe directo en el registro (ImagePath): evita los problemas de comillas de sc.exe en PowerShell 5.1.
        try { Set-ItemProperty -Path "HKLM:\SYSTEM\CurrentControlSet\Services\$nombre" -Name ImagePath -Value $nueva -ErrorAction Stop }
        catch { throw "No se pudo fijar el protocolo http2 del túnel: $(& $limpiar $_.Exception.Message)" }
    }
    $null = & sc.exe config $nombre start= delayed-auto 2>&1
    # Si se cae: reinicia a los 5 s, a los 5 s y a los 30 s; el contador se limpia al día.
    $null = & sc.exe failure $nombre reset= 86400 actions= restart/5000/restart/5000/restart/30000 2>&1
    $null = & sc.exe failureflag $nombre 1 2>&1
    Start-Service -Name $nombre -ErrorAction Stop
    $enMarcha = $false
    for ($i = 0; $i -lt 20 -and -not $enMarcha; $i++) { $enMarcha = ((Servicio-Tunel).Status -eq 'Running'); if (-not $enMarcha) { Start-Sleep -Seconds 1 } }
    if (-not $enMarcha) { throw 'El servicio del túnel se instaló pero no arrancó. Revise el Visor de eventos de Windows (Aplicación → Cloudflared).' }
    $ver = (& $cf --version 2>&1 | Select-Object -First 1)
    Log "  Túnel en marcha: servicio $nombre ($ver), protocolo http2, arranque automático."
}

function Configurar-Tunel {
    # Deja este PC accesible desde internet: guarda la dirección pública en el .env (el QR de los
    # celulares pasa al modo público), regenera Caddy (sitio del túnel, solo en este PC) e instala el servicio.
    param([Parameter(Mandatory)][string]$Token, [string]$UrlPublica, [string]$ArchivoEnv)
    $t = Validar-TokenTunel $Token
    if (-not $t) { throw 'El token del túnel no tiene el formato correcto (debe ser el texto largo que entrega tunel_acueducto.py). Cópielo completo, sin comillas.' }
    if ($UrlPublica) {
        $u = Validar-UrlPublica $UrlPublica
        if (-not $u) { throw "La dirección pública «$UrlPublica» no es válida: debe ser como https://limonar.undreocol.com (un solo nombre, sin puerto ni ruta)." }
        if ($ArchivoEnv) { Poner-ValorEnv $ArchivoEnv 'UNDREOCOL_URL_PUBLICA' $u; Optimizar-App }
        Log "  Dirección en internet: $u"
    } else {
        Log '  AVISO: no se indicó la dirección pública (https://<acueducto>.undreocol.com). El túnel funciona, pero el código QR de los celulares seguirá en modo oficina.'
    }
    Instalar-ServicioTunel -Token $t
}

function Sincronizar-Tunel {
    # Aplica lo que el servidor de licencias asignó a ESTE acueducto (acceso por datos móviles): instala o
    # actualiza el servicio del túnel con el token que recibió, o lo quita si el proveedor lo apagó.
    # Lo llaman instalar.ps1 (al terminar) y la tarea de cada 10 minutos. Si no hay nada que hacer, es instantáneo.
    # El token sale de `artisan undreocol:tunel` y pasa directo al servicio: nunca se escribe en ningún registro.
    if (-not (Test-Path (Join-Path $script:Be 'artisan'))) { return }
    $hay = if (Servicio-Tunel) { 'si' } else { 'no' }
    $salida = @(Artisan -Argumentos @('undreocol:tunel', "--servicio=$hay") -Silencioso -IgnorarError)
    if ($script:UltimoCodigo -ne 0) { return }
    $dato = { param($n) (($salida | Where-Object { $_ -like "$n=*" } | Select-Object -First 1) -replace "^$n=", '').Trim() }
    $accion = & $dato 'ACCION'
    $envApp = Join-Path $script:Be '.env'
    if ($accion -eq 'instalar') {
        $url = Validar-UrlPublica (& $dato 'URL')
        $id = & $dato 'ID'
        $token = Validar-TokenTunel (& $dato 'TOKEN')
        $salida = $null
        if (-not $url -or -not $token -or $id -notmatch '^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$') { Log '  Túnel: el servidor mandó datos con formato incorrecto; se ignoran.' 'tunel.log'; return }
        # El sitio del túnel (solo en este PC) debe estar en el Caddyfile; los PC actualizados por OTA lo regeneran al actualizar.
        $caddyfile = Join-Path $script:Config 'Caddyfile'
        $inst = Leer-JsonConfig 'instalacion.json'
        if ($inst -and (Test-Path $caddyfile) -and -not ((Get-Content -Raw $caddyfile) -match "http://:$($script:PuertoTunel)\b")) {
            Log '  Túnel: se actualiza el Caddyfile con el sitio del túnel.' 'tunel.log'
            Detener-Servidor
            $modo = if ($inst.modo_php) { $inst.modo_php } else { 'fastcgi' }
            $null = Escribir-Caddyfile -Ip $inst.ip -PuertoHttps ([int]$inst.puerto_https) -PuertoHttp ([int]$inst.puerto_http) -ModoPhp $modo
            Iniciar-Servidor -ModoPhp $modo
        }
        Log "  Túnel: instalando el acceso por internet $url." 'tunel.log'
        Configurar-Tunel -Token $token -UrlPublica $url -ArchivoEnv $envApp
        $token = $null
        $null = Artisan -Argumentos @('undreocol:tunel', "--aplicado=$id") -Silencioso -IgnorarError
    } elseif ($accion -eq 'quitar') {
        Log '  Túnel: el proveedor quitó el acceso por internet; se desinstala.' 'tunel.log'
        Quitar-ServicioTunel
        if (Test-Path $envApp) { Poner-ValorEnv $envApp 'UNDREOCOL_URL_PUBLICA' ''; Optimizar-App }
        $null = Artisan -Argumentos @('undreocol:tunel', '--aplicado=') -Silencioso -IgnorarError
    }
    $salida = $null
}

function Copiar-Scripts {
    # Los scripts se instalan en C:\UndreoCol\scripts para que las tareas y los .bat
    # no dependan de la carpeta del paquete (que el usuario puede borrar).
    $destino = Join-Path $script:Raiz 'scripts'
    if (-not (Test-Path $destino)) { New-Item -ItemType Directory -Path $destino -Force | Out-Null }
    Copy-Item -Path (Join-Path $script:Paquete 'scripts\*') -Destination $destino -Force
    Copy-Item -Path (Join-Path $script:Paquete 'plantillas') -Destination $script:Raiz -Recurse -Force
    Copy-Item -Path (Join-Path $script:Paquete 'versiones.psd1') -Destination $script:Raiz -Force
    foreach ($b in (Get-ChildItem -Path $script:Paquete -Filter '*.bat' -File)) { Copy-Item $b.FullName $script:Raiz -Force }
    # VERSION.txt NO se copia aquí: solo se escribe cuando la instalación/actualización termina bien.
    foreach ($t in (Get-ChildItem -Path $script:Paquete -Filter '*.txt' -File | Where-Object { $_.Name -ne 'VERSION.txt' })) { Copy-Item $t.FullName $script:Raiz -Force }
}

function Optimizar-App {
    # Cachea configuración, rutas, eventos y vistas: cada petición a PHP-CGI arranca más
    # rápido y con menos memoria. DESPUÉS de migrar/sembrar: con la configuración en
    # caché, env() ya no lee el .env (lo usa el seeder). Si la caché de rutas o eventos
    # fallara, se borra y el sistema funciona igual (solo un poco más lento).
    $null = Artisan -Argumentos @('optimize:clear') -Silencioso
    $null = Artisan -Argumentos @('config:cache') -Silencioso
    $null = Artisan -Argumentos @('view:cache') -Silencioso
    foreach ($cache in @('route', 'event')) {
        try { $null = Artisan -Argumentos @("${cache}:cache") -Silencioso }
        catch { $null = Artisan -Argumentos @("${cache}:clear") -Silencioso -IgnorarError; Log "Aviso: no se pudo cachear $cache ($($_.Exception.Message)); sigue sin caché." }
    }
}

function Actualizar-UrlEnEnv {
    # Cambia la IP en las variables del .env que la mencionan.
    param([string]$ArchivoEnv, [string]$Ip, [int]$PuertoHttps)
    $url = "https://$Ip$(Sufijo-Puerto $PuertoHttps)"
    Poner-ValorEnv $ArchivoEnv 'APP_URL' $url
    Poner-ValorEnv $ArchivoEnv 'FRONTEND_URL' $url
    Poner-ValorEnv $ArchivoEnv 'FRONTEND_URLS' $url
    Poner-ValorEnv $ArchivoEnv 'SANCTUM_STATEFUL_DOMAINS' "$Ip$(Sufijo-Puerto $PuertoHttps)"
}

function Huella-CaRaiz {
    $ca = Ruta-CaRaiz
    if (-not (Test-Path $ca)) { return $null }
    $cert = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2 $ca
    $hash = [System.Security.Cryptography.SHA256]::Create().ComputeHash($cert.RawData)
    return (($hash | ForEach-Object { $_.ToString('X2') }) -join ':')
}

function Publicar-CaRaiz {
    # Copia la CA raíz a un nombre fijo que sirve el puerto 80 (http://IP/ca.crt) y
    # a la carpeta de la instalación (para llevarla en USB).
    $ca = Ruta-CaRaiz
    if (-not (Test-Path $ca)) { return $false }
    Copy-Item $ca (Join-Path $script:CaddyDatos 'UndreoCol-CA.crt') -Force
    Copy-Item $ca (Join-Path $script:Raiz 'UndreoCol-CA.crt') -Force
    return $true
}

function Esperar-CaRaiz {
    param([int]$Segundos = 90)
    for ($i = 0; $i -lt $Segundos; $i++) {
        if (Test-Path (Ruta-CaRaiz)) { return $true }
        Start-Sleep -Seconds 1
    }
    return $false
}

function Comparar-Resumen {
    # Compara el resumen guardado en la copia con lo que hay ahora. Devuelve $true si coinciden.
    param([string]$ArchivoResumen)
    if (-not (Test-Path $ArchivoResumen)) { Log '  (la copia no trae resumen para comparar)'; return $true }
    $antes = @(Get-Content -Path $ArchivoResumen -Encoding UTF8 | Where-Object { $_.Trim() })
    $ahora = @(Artisan -Argumentos @('undreocol:verificar') -Silencioso -IgnorarError | Where-Object { $_.Trim() })
    $iguales = $true
    foreach ($l in $antes) {
        $marca = if ($ahora -contains $l) { 'igual    ' } else { 'DISTINTO ' ; $iguales = $false }
        Log "  $marca $l"
    }
    return $iguales
}
