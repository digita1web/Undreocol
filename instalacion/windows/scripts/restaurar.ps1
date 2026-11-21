# Restaura UndreoCol desde una copia de seguridad cifrada (USB o Cloudflare R2).
# Sirve para un PC nuevo (después de instalar el programa con
# INSTALAR.bat → "Restaurar") y para volver a una copia anterior en el mismo PC.
#
# Necesita la CLAVE de cifrado (la hoja de papel de la oficina).
[CmdletBinding()]
param(
    [string]$Raiz = 'C:\UndreoCol',
    [switch]$HerramientasDelSistema,
    [ValidateSet('usb', 'r2', '')][string]$Origen = '',
    [string]$UsbRuta,             # carpeta de la USB (si no, se busca por etiqueta o se pregunta)
    [string]$UsbEtiqueta = 'UNDREOCOL',
    [string]$R2Cuenta,
    [string]$R2Bucket,
    [string]$R2Endpoint,
    [string]$R2AccessKey,
    [string]$R2SecretKey,
    [string]$Clave,
    [string]$Instantanea = 'latest',
    [switch]$Forzar,              # permite reemplazar datos existentes (los anteriores se guardan aparte)
    [switch]$NoPreguntar,
    [switch]$SinArrancar,
    [int]$PuertoHttps = 443,
    [int]$PuertoHttp = 80,
    [ValidateSet('fastcgi', 'http')][string]$ModoPhp = 'fastcgi',
    [string]$Ip
)
. (Join-Path $PSScriptRoot 'comun.ps1')
. (Join-Path $PSScriptRoot 'copias.ps1')
Iniciar-Entorno -Raiz $Raiz -HerramientasDelSistema:$HerramientasDelSistema
$preguntar = -not $NoPreguntar
function Preguntar([string]$texto, [string]$defecto = '') {
    if (-not $preguntar) { return $defecto }
    $r = Read-Host $(if ($defecto) { "$texto [$defecto]" } else { $texto })
    if ([string]::IsNullOrWhiteSpace($r)) { return $defecto }
    return $r.Trim()
}

if (-not (Es-Administrador)) { throw 'Ejecute este programa como administrador.' }
if (-not (Test-Path (Join-Path $script:Be 'artisan'))) { throw "No está instalado el programa en $($script:App). Primero ejecute INSTALAR.bat y elija 'Restaurar'." }

Titulo 'Restaurar desde una copia de seguridad'
Detener-Servidor

# ---- 1. ¿De dónde? ----
if (-not $Origen) {
    Write-Host '  1) Memoria USB de las copias'
    Write-Host '  2) Cloudflare R2 (internet)'
    $op = Preguntar 'Elija 1 o 2' '1'
    $Origen = if ($op -eq '2') { 'r2' } else { 'usb' }
}
$destino = $null
if ($Origen -eq 'usb') {
    $cfgTmp = [pscustomobject]@{ usb_etiqueta = $UsbEtiqueta }
    if ($UsbRuta) { $cfgTmp | Add-Member -NotePropertyName usb_ruta -NotePropertyValue $UsbRuta }
    $repo = Ruta-Usb $cfgTmp
    if (-not $repo) { $r = Preguntar 'No encuentro la USB. Escriba la letra de la unidad (por ejemplo E)' ''; if ($r) { $repo = ('{0}:\UndreoCol-copias' -f $r.TrimEnd(':', '\')) } }
    if (-not $repo -or -not (Test-Path $repo)) { throw 'No se encontró la carpeta UndreoCol-copias en la USB.' }
    $destino = [pscustomobject]@{ Nombre = 'usb'; Repo = $repo; Entorno = @{}; Disponible = $true; Motivo = '' }
} else {
    $cuenta = if ($R2Cuenta) { $R2Cuenta } else { Preguntar 'ID de cuenta de Cloudflare' }
    $bucket = if ($R2Bucket) { $R2Bucket } else { Preguntar 'Nombre del bucket' 'undreocol-copias' }
    $ak = if ($R2AccessKey) { $R2AccessKey } else { Preguntar 'Access Key ID' }
    $sk = $R2SecretKey
    if (-not $sk -and $preguntar) {
        $seg = Read-Host 'Secret Access Key (no se verá al escribir)' -AsSecureString
        $sk = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto([System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($seg))
    }
    $endpoint = if ($R2Endpoint) { $R2Endpoint.TrimEnd('/') } else { "https://$cuenta.r2.cloudflarestorage.com" }
    if (-not (Probar-Conexion -Url $endpoint)) { throw 'No hay conexión con Cloudflare R2. Revise que el PC tenga internet.' }
    $destino = [pscustomobject]@{
        Nombre = 'r2'; Repo = "s3:$endpoint/$bucket"; Disponible = $true; Motivo = ''
        Entorno = @{ AWS_ACCESS_KEY_ID = $ak; AWS_SECRET_ACCESS_KEY = $sk; AWS_DEFAULT_REGION = 'auto' }
    }
}

# ---- 2. Clave de cifrado ----
if (-not $Clave) {
    if (-not $preguntar) { throw 'Falta la clave de cifrado (-Clave).' }
    $seg = Read-Host 'Clave de cifrado de las copias (la hoja de papel)' -AsSecureString
    $Clave = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto([System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($seg))
}
$archivoClave = Join-Path $script:Config 'restic.clave'
Escribir-Texto $archivoClave $Clave.Trim()
Proteger-Archivo $archivoClave

Log "Abriendo las copias en $($destino.Nombre)..." 'restauracion.log'
$null = Invocar-Restic -Destino $destino -ArchivoClave $archivoClave -Argumentos @('snapshots', '--host', $script:NombreHost) -Archivo 'restauracion.log'

# ---- 3. No pisar datos existentes sin permiso ----
if ((Test-Path $script:DbRuta) -or (Test-Path (Join-Path $script:Storage 'app/meter-photos'))) {
    if (-not $Forzar) { throw "Ya hay datos en $($script:Datos). Si de verdad quiere reemplazarlos, repita con -Forzar (los actuales se guardarán aparte)." }
    $aparte = Join-Path $script:Datos ('anterior-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
    New-Item -ItemType Directory -Path $aparte -Force | Out-Null
    if (Test-Path $script:DbRuta) {
        Move-Item $script:DbRuta $aparte
        # Archivos de SQLite (modo WAL) de esa base: van con ella, no con la restaurada.
        foreach ($s in @('-wal', '-shm', '-journal')) { if (Test-Path ($script:DbRuta + $s)) { Move-Item ($script:DbRuta + $s) $aparte } }
    }
    if (Test-Path (Join-Path $script:Storage 'app')) { Move-Item (Join-Path $script:Storage 'app') $aparte }
    if (Test-Path (Join-Path $script:CaddyDatos 'caddy')) { Move-Item (Join-Path $script:CaddyDatos 'caddy') $aparte }
    Log "Los datos que había se guardaron en $aparte" 'restauracion.log'
}

# ---- 4. Restaurar a una carpeta temporal y colocar cada cosa ----
$tmp = Join-Path $script:Datos 'restauracion-tmp'
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
New-Item -ItemType Directory -Path $tmp -Force | Out-Null
try {
    Log "Restaurando la copia '$Instantanea'..." 'restauracion.log'
    $null = Invocar-Restic -Destino $destino -ArchivoClave $archivoClave -Argumentos @('restore', $Instantanea, '--host', $script:NombreHost, '--target', $tmp, '--verify') -Archivo 'restauracion.log'

    # restic recrea la ruta original dentro de $tmp: se buscan las carpetas por nombre.
    $copia = Get-ChildItem -Path $tmp -Recurse -Directory -Filter 'copia-temporal' | Where-Object { Test-Path (Join-Path $_.FullName 'database.sqlite') } | Select-Object -First 1
    if (-not $copia) { throw 'La copia no contiene la base de datos (copia-temporal\database.sqlite).' }
    $fotos = Get-ChildItem -Path $tmp -Recurse -Directory -Filter 'app' | Where-Object { $_.Parent.Name -eq 'storage' } | Select-Object -First 1

    Crear-CarpetasStorage
    Quitar-ArchivosBase
    Move-Item (Join-Path $copia.FullName 'database.sqlite') $script:DbRuta -Force
    if ($fotos) {
        $dest = Join-Path $script:Storage 'app'
        if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
        Move-Item $fotos.FullName $dest
    }
    $caCopia = Join-Path $copia.FullName 'caddy'
    if (Test-Path $caCopia) {
        New-Item -ItemType Directory -Path $script:CaddyDatos -Force | Out-Null
        $dest = Join-Path $script:CaddyDatos 'caddy'
        if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
        Move-Item $caCopia $dest
    }
    $envCopia = Join-Path $copia.FullName 'env.txt'
    if (-not (Test-Path $envCopia)) { throw 'La copia no trae el archivo de configuración (.env).' }
    Copy-Item $envCopia (Join-Path $script:Be '.env') -Force
    foreach ($nombre in @('instalacion.json', 'copias.json')) {
        if (Test-Path (Join-Path $copia.FullName $nombre)) { Copy-Item (Join-Path $copia.FullName $nombre) (Join-Path $script:Config $nombre) -Force }
    }
    $resumen = Join-Path $copia.FullName 'resumen.txt'
    $resumenLocal = Join-Path $script:Datos 'resumen-restaurado.txt'
    if (Test-Path $resumen) { Copy-Item $resumen $resumenLocal -Force }
} finally {
    if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}

# ---- 5. Ajustar rutas e IP a ESTE PC ----
$envApp = Join-Path $script:Be '.env'
Poner-ValorEnv $envApp 'DB_DATABASE' $script:DbRuta
Asegurar-AjustesBase -ArchivoEnv $envApp
Escribir-RutaDatos
$inst = Leer-JsonConfig 'instalacion.json'
$ipNueva = $Ip
if (-not $ipNueva) { $det = Detectar-Ip; if ($det) { $ipNueva = $det.Ip } }
if (-not $ipNueva -and $inst) { $ipNueva = $inst.ip }
if (-not $ipNueva) { throw 'No se pudo determinar la IP de este PC. Use -Ip.' }
if ($inst -and $inst.ip -and $ipNueva -ne $inst.ip) {
    # Lo ideal es que el PC nuevo tenga la MISMA dirección: las lecturas que los
    # celulares tengan sin enviar están atadas a la dirección vieja (trampa T33).
    Write-Host ''
    Write-Host "  ATENCIÓN: este PC tiene la dirección $ipNueva y el anterior tenía $($inst.ip)." -ForegroundColor Yellow
    Write-Host '  Las lecturas que los celulares tengan SIN ENVIAR solo se envían a la dirección vieja.' -ForegroundColor Yellow
    Write-Host "  Recomendado: cancele (N), reserve $($inst.ip) para este PC en el router, reinicie y repita." -ForegroundColor Yellow
    if ($preguntar) {
        $r = Read-Host "  ¿Seguir con la dirección nueva $ipNueva de todos modos? (s/N)"
        if ($r.Trim().ToLower() -notin @('s', 'si', 'sí')) { throw "Restauración cancelada para conservar la dirección $($inst.ip). Los datos restaurados quedaron en su lugar; repita cuando el PC tenga esa dirección." }
    }
    Log "Este PC usa otra IP ($ipNueva) que el PC anterior ($($inst.ip)). La CA es la misma: los celulares no reinstalan el certificado, pero deben abrir la dirección nueva." 'restauracion.log'
}
Actualizar-UrlEnEnv -ArchivoEnv $envApp -Ip $ipNueva -PuertoHttps $PuertoHttps
$null = Escribir-Caddyfile -Ip $ipNueva -PuertoHttps $PuertoHttps -PuertoHttp $PuertoHttp -ModoPhp $ModoPhp
Guardar-JsonConfig 'instalacion.json' ([pscustomobject]@{ ip = $ipNueva; puerto_https = $PuertoHttps; puerto_http = $PuertoHttp; modo_php = $ModoPhp; restaurado = (Get-Date).ToString('s') })

# Si la restauración vino de R2, se conservan las llaves para seguir copiando.
if ($destino.Nombre -eq 'r2' -and $destino.Entorno['AWS_ACCESS_KEY_ID']) {
    $archivoR2 = Join-Path $script:Config 'r2.env'
    Escribir-Texto $archivoR2 ("AWS_ACCESS_KEY_ID=$($destino.Entorno['AWS_ACCESS_KEY_ID'])`nAWS_SECRET_ACCESS_KEY=$($destino.Entorno['AWS_SECRET_ACCESS_KEY'])`n")
    Proteger-Archivo $archivoR2
}

# ---- 6. Dejar la app al día y comprobar ----
Log 'Aplicando migraciones pendientes (si la copia es de una versión anterior)...' 'restauracion.log'
$null = Artisan -Argumentos @('migrate', '--force') -Archivo 'restauracion.log'
Optimizar-App
Log 'Comprobando que los datos coinciden con los de la copia:' 'restauracion.log'
$coincide = Comparar-Resumen -ArchivoResumen $resumenLocal

Registrar-TareaServidor
if (Test-Path (Join-Path $script:Config 'copias.json')) {
    $c = Leer-JsonConfig 'copias.json'
    Registrar-TareaCopia -Hora $(if ($c.hora) { $c.hora } else { '13:00' })
}
if (-not $SinArrancar) { Iniciar-Servidor -ModoPhp $ModoPhp }
Titulo 'Restauración terminada'
if ($coincide) { Write-Host 'Los datos restaurados coinciden con los de la copia.' -ForegroundColor Green }
else { Write-Host 'ATENCIÓN: hay diferencias con el resumen de la copia (ver arriba).' -ForegroundColor Red }
Write-Host "Dirección: https://$ipNueva$(Sufijo-Puerto $PuertoHttps)"
Write-Host 'Siguiente: ejecute CONFIGURAR-COPIAS.bat para revisar la USB y las llaves de R2.'
if (-not $coincide) { exit 1 }
