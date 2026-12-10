# Conecta (o desconecta) este PC al túnel de Cloudflare del acueducto: acceso desde datos móviles.
#   TUNEL.bat                       pide la dirección y el token (el técnico los pega)
#   tunel.ps1 -UrlPublica https://limonar.undreocol.com   (el token se pide oculto o va en $env:UNDREOCOL_TOKEN_TUNEL)
#   tunel.ps1 -Quitar               quita el servicio (el sistema sigue funcionando en la oficina)
# El token y la dirección los entrega scripts/cloudflare/tunel_acueducto.py (en el PC del proveedor).
[CmdletBinding()]
param([string]$Raiz = 'C:\UndreoCol', [switch]$HerramientasDelSistema, [string]$UrlPublica, [string]$TokenTunel, [switch]$Quitar, [switch]$NoPreguntar)
. (Join-Path $PSScriptRoot 'comun.ps1')
Iniciar-Entorno -Raiz $Raiz -HerramientasDelSistema:$HerramientasDelSistema
if ($script:EsWindows -and -not (Es-Administrador)) { throw 'Ejecute este programa como administrador.' }
$inst = Leer-JsonConfig 'instalacion.json'
if (-not $inst) { throw 'UndreoCol no está instalado en este PC.' }
$envApp = Join-Path $script:Be '.env'

if ($Quitar) {
    Titulo 'Quitar el túnel de Cloudflare'
    Quitar-ServicioTunel
    if (Test-Path $envApp) { Poner-ValorEnv $envApp 'UNDREOCOL_URL_PUBLICA' ''; Optimizar-App }
    Write-Host '  Listo. UndreoCol sigue funcionando en la red de la oficina; el QR vuelve al modo oficina.' -ForegroundColor Green
    exit 0
}

Titulo 'Conectar este PC al túnel de Cloudflare'
if (-not $TokenTunel) { $TokenTunel = $env:UNDREOCOL_TOKEN_TUNEL }
if (-not $UrlPublica -and -not $NoPreguntar) { $UrlPublica = (Read-Host '  Dirección del acueducto (ejemplo: https://limonar.undreocol.com)').Trim() }
if (-not $TokenTunel -and -not $NoPreguntar) {
    $segura = Read-Host '  Token del túnel (péguelo aquí; no se muestra)' -AsSecureString
    $TokenTunel = [System.Net.NetworkCredential]::new('', $segura).Password
}
if (-not $TokenTunel) { throw 'Falta el token del túnel.' }
if (-not $UrlPublica) { throw 'Falta la dirección del acueducto (https://<acueducto>.undreocol.com).' }

# Caddy debe tener el sitio del túnel (solo en este PC): se regenera el Caddyfile y se reinicia el servidor.
Detener-Servidor
$modo = if ($inst.modo_php) { $inst.modo_php } else { 'fastcgi' }
$null = Escribir-Caddyfile -Ip $inst.ip -PuertoHttps ([int]$inst.puerto_https) -PuertoHttp ([int]$inst.puerto_http) -ModoPhp $modo
try {
    Configurar-Tunel -Token $TokenTunel -UrlPublica $UrlPublica -ArchivoEnv $envApp
} finally {
    $TokenTunel = $null; $env:UNDREOCOL_TOKEN_TUNEL = $null
    Iniciar-Servidor -ModoPhp $modo
}
Write-Host ''
Write-Host "  Listo. Este acueducto ya se puede usar con datos móviles en $(Validar-UrlPublica $UrlPublica)." -ForegroundColor Green
Write-Host '  En Lectores → «Conectar celular (QR)» el código ya no necesita certificado.'
