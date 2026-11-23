# Configura las copias de seguridad cifradas (USB + Cloudflare R2) y programa la
# tarea diaria. Se puede repetir cuando se quiera: no cambia la clave de cifrado
# si ya existe (cambiarla dejaría ilegibles las copias anteriores).
#
# Con parámetros funciona sin preguntas (para pruebas); sin parámetros pregunta.
[CmdletBinding()]
param(
    [string]$Raiz = 'C:\UndreoCol',
    [switch]$HerramientasDelSistema,
    [string]$UsbEtiqueta,
    [string]$UsbRuta,             # solo pruebas: carpeta en vez de buscar la USB por etiqueta
    [switch]$SinUsb,
    [switch]$SinR2,
    [string]$R2Cuenta,
    [string]$R2Bucket,
    [string]$R2Endpoint,          # solo pruebas (servidor compatible con S3)
    [string]$R2AccessKey,
    [string]$R2SecretKey,
    [Alias('Hora')][string[]]$Horas = @('13:00', '16:30'),
    [switch]$NoPreguntar,
    [switch]$MostrarClaves
)
. (Join-Path $PSScriptRoot 'comun.ps1')
. (Join-Path $PSScriptRoot 'copias.ps1')
Iniciar-Entorno -Raiz $Raiz -HerramientasDelSistema:$HerramientasDelSistema

if (-not (Es-Administrador)) { throw 'Ejecute este programa como administrador (clic derecho → Ejecutar como administrador).' }

$archivoClave = Join-Path $script:Config 'restic.clave'
$archivoR2 = Join-Path $script:Config 'r2.env'

if ($MostrarClaves) {
    Titulo 'Claves de las copias (para la hoja de papel)'
    Write-Host ('Clave de cifrado : ' + (Get-Content -Raw $archivoClave).Trim())
    $c = Leer-JsonConfig 'copias.json'
    if ($c -and $c.usar_r2) {
        $k = Leer-ArchivoClaves $archivoR2
        Write-Host "Cloudflare R2    : cuenta $($c.r2_cuenta) · bucket $($c.r2_bucket)"
        Write-Host "R2 Access Key ID : $($k['AWS_ACCESS_KEY_ID'])"
        Write-Host "R2 Secret Key    : $($k['AWS_SECRET_ACCESS_KEY'])"
    }
    return
}

Titulo 'Copias de seguridad cifradas'
$preguntar = -not $NoPreguntar
function Preguntar([string]$texto, [string]$defecto = '') {
    if (-not $preguntar) { return $defecto }
    $r = Read-Host $(if ($defecto) { "$texto [$defecto]" } else { $texto })
    if ([string]::IsNullOrWhiteSpace($r)) { return $defecto }
    return $r.Trim()
}

# ---- Clave de cifrado ----
$claveNueva = $false
if (-not (Test-Path $archivoClave)) {
    $clave = Clave-Aleatoria -Largo 24
    Escribir-Texto $archivoClave $clave
    Proteger-Archivo $archivoClave
    $claveNueva = $true
}
$clave = (Get-Content -Raw $archivoClave).Trim()

# ---- Destinos ----
$cfg = [ordered]@{ usar_usb = (-not $SinUsb); usb_etiqueta = 'UNDREOCOL'; usar_r2 = (-not $SinR2); horas = @($Horas) }
if ($cfg.usar_usb) {
    $cfg.usb_etiqueta = Preguntar 'Nombre (etiqueta) de la memoria USB de las copias' $(if ($UsbEtiqueta) { $UsbEtiqueta } else { 'UNDREOCOL' })
    if ($UsbRuta) { $cfg.usb_ruta = $UsbRuta }
}
# La nube es OPCIONAL: sin cuenta de Cloudflare R2 las copias van solo a la USB.
if ($cfg.usar_r2 -and $preguntar -and -not $R2Cuenta) {
    $previa = Leer-JsonConfig 'copias.json'   # $null si es la primera vez
    $antes = [bool]($previa -and $previa.PSObject.Properties['usar_r2'] -and $previa.usar_r2)
    Write-Host ''
    Write-Host 'Copia en la nube (Cloudflare R2): es opcional. Necesita la cuenta y los datos de la guía, sección 5.2.'
    $d = if ($antes) { 'S/n' } else { 's/N' }
    $r = Read-Host "¿Guardar también una copia en Cloudflare R2? ($d)"
    $cfg.usar_r2 = if ([string]::IsNullOrWhiteSpace($r)) { $antes } else { $r.Trim().ToLower() -in @('s', 'si', 'sí', 'y', 'yes') }
    if (-not $cfg.usar_r2) { Write-Host '  Sin nube: las copias irán solo a la memoria USB. Puede agregar la nube después, ejecutando esto de nuevo.' }
}
if ($cfg.usar_r2) {
    Write-Host ''
    Write-Host 'Cloudflare R2 (plan gratis). Los datos están en el panel de Cloudflare → R2 (ver la guía).'
    $cfg.r2_cuenta = Preguntar 'ID de cuenta de Cloudflare (32 letras y números)' $R2Cuenta
    $cfg.r2_bucket = Preguntar 'Nombre del bucket' $(if ($R2Bucket) { $R2Bucket } else { 'undreocol-copias' })
    if ($R2Endpoint) { $cfg.r2_endpoint = $R2Endpoint }
    $ak = $R2AccessKey; $sk = $R2SecretKey
    if (-not $ak) { $ak = Preguntar 'Access Key ID' }
    if (-not $sk) {
        if ($preguntar) {
            $seg = Read-Host 'Secret Access Key (no se verá al escribir)' -AsSecureString
            $sk = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto([System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($seg))
        }
    }
    if (-not $cfg.r2_cuenta -or -not $ak -or -not $sk) { throw 'Faltan datos de Cloudflare R2. Ejecute CONFIGURAR-COPIAS.bat de nuevo, o use -SinR2.' }
    Escribir-Texto $archivoR2 ("AWS_ACCESS_KEY_ID=$ak`nAWS_SECRET_ACCESS_KEY=$sk`n")
    Proteger-Archivo $archivoR2
}
Guardar-JsonConfig 'copias.json' ([pscustomobject]$cfg)

# ---- Probar cada destino ----
Write-Host ''
$todoBien = $true
foreach ($d in (Obtener-Destinos (Cargar-ConfigCopias))) {
    Write-Host "Probando $($d.Nombre)..."
    if (-not $d.Disponible) { Write-Host "  No disponible: $($d.Motivo)" -ForegroundColor Yellow; if ($d.Nombre -eq 'r2') { $todoBien = $false }; continue }
    try { Asegurar-Repositorio -Destino $d -ArchivoClave $archivoClave; Write-Host '  Funciona.' -ForegroundColor Green }
    catch { Write-Host "  FALLÓ: $($_.Exception.Message)" -ForegroundColor Red; $todoBien = $false }
}

Registrar-TareaCopia -Horas $Horas
if ($script:EsWindows) { Write-Host "Copias programadas todos los días a las $($Horas -join ' y ') (si el PC está apagado a esa hora, se hace al encenderlo)." }

if ($claveNueva) {
    Titulo 'ESCRIBA ESTA CLAVE EN PAPEL AHORA'
    Write-Host ''
    Write-Host "     $clave" -ForegroundColor Yellow
    Write-Host ''
    Write-Host '  Sin esta clave las copias NO se pueden abrir, ni siquiera por el desarrollador.'
    Write-Host '  Guarde la hoja en la oficina (caja fuerte o carpeta bajo llave), con los datos de'
    Write-Host '  Cloudflare R2. NO la guarde en este mismo PC ni la envíe por WhatsApp.'
    Write-Host '  Para volver a verla: CONFIGURAR-COPIAS.bat con la opción -MostrarClaves.'
    if ($preguntar) { Read-Host 'Cuando la haya escrito, presione Enter' | Out-Null }
}
if (-not $todoBien) { Write-Host 'Hay destinos que no funcionaron: corríjalos y repita CONFIGURAR-COPIAS.bat.' -ForegroundColor Yellow; exit 1 }
