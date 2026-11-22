# Copia de seguridad cifrada: USB y Cloudflare R2.
# La ejecuta la tarea programada "UndreoCol - Copia diaria" y COPIA-AHORA.bat.
#
# Códigos de salida: 0 = todo bien · 1 = un destino falló pero otro sí se guardó ·
# 2 = no se guardó en NINGÚN destino (o ni se pudo preparar la copia).
[CmdletBinding()]
param(
    [string]$Raiz = 'C:\UndreoCol',
    [switch]$HerramientasDelSistema,
    [string]$Motivo = 'diaria',
    [switch]$SoloUsb,
    [switch]$SoloNube
)
. (Join-Path $PSScriptRoot 'comun.ps1')
. (Join-Path $PSScriptRoot 'copias.ps1')
Iniciar-Entorno -Raiz $Raiz -HerramientasDelSistema:$HerramientasDelSistema

$candado = Join-Path $script:Datos 'copia.candado'
$codigoSalida = 0
$exitosos = 0
$tengoCandado = $false
try {
    if ((Test-Path $candado) -and (((Get-Date) - (Get-Item $candado).LastWriteTime).TotalHours -lt 3)) {
        Log 'Ya hay una copia en curso. No se hace otra a la vez.' 'copias.log'
        exit 0
    }
    Set-Content -Path $candado -Value (Get-Date).ToString('s')
    $tengoCandado = $true

    Titulo "Copia de seguridad ($Motivo)"
    $cfg = Cargar-ConfigCopias
    $destinos = @(Obtener-Destinos $cfg)
    if ($SoloUsb)  { $destinos = @($destinos | Where-Object { $_.Nombre -eq 'usb' }) }
    if ($SoloNube) { $destinos = @($destinos | Where-Object { $_.Nombre -eq 'r2' }) }
    if ($destinos.Count -eq 0) { throw 'No hay ningún destino de copia configurado.' }

    $archivoClave = Join-Path $script:Config 'restic.clave'
    if (-not (Test-Path $archivoClave)) { throw 'Falta datos\config\restic.clave: sin la clave no se puede cifrar.' }

    # ---- 1. Preparar una copia CONSISTENTE (la app sigue funcionando) ----
    Log '1. Preparando la copia de la base de datos...' 'copias.log'
    if (Test-Path $script:CopiaTmp) { Remove-Item $script:CopiaTmp -Recurse -Force }
    New-Item -ItemType Directory -Path $script:CopiaTmp -Force | Out-Null
    $null = Artisan -Argumentos @('undreocol:respaldo', (Join-Path $script:CopiaTmp 'database.sqlite')) -Archivo 'copias.log'

    $envApp = Join-Path $script:Be '.env'
    if (Test-Path $envApp) { Copy-Item $envApp (Join-Path $script:CopiaTmp 'env.txt') }
    $caDir = Join-Path $script:CaddyDatos 'caddy'
    if (Test-Path $caDir) {
        # La CA propia: sin ella, un PC nuevo obligaría a reinstalar el certificado en todos los celulares.
        Copy-Item $caDir (Join-Path $script:CopiaTmp 'caddy') -Recurse -Force -ErrorAction SilentlyContinue
    }
    $inst = Join-Path $script:Config 'instalacion.json'
    if (Test-Path $inst) { Copy-Item $inst (Join-Path $script:CopiaTmp 'instalacion.json') }
    # Dónde van las copias (sin llaves): para no tener que reconstruirlo en un PC nuevo.
    $cop = Join-Path $script:Config 'copias.json'
    if (Test-Path $cop) { Copy-Item $cop (Join-Path $script:CopiaTmp 'copias.json') }
    # Aprovecha la copia diaria para renovar la licencia en línea (sin internet no pasa nada).
    $null = Artisan -Argumentos @('undreocol:licencia', '--renovar') -Silencioso -IgnorarError -Archivo 'copias.log'
    # Resumen de datos: sirve para comprobar una restauración (las cifras deben coincidir).
    $resumen = Artisan -Argumentos @('undreocol:verificar') -Silencioso -IgnorarError -Archivo 'copias.log'
    Set-Content -Path (Join-Path $script:CopiaTmp 'resumen.txt') -Value $resumen -Encoding UTF8
    Log ('   Resumen: ' + (($resumen | Where-Object { $_ -match '^(suscriptores|lecturas|fotos_registradas)\s' }) -join ' · ')) 'copias.log'

    # ---- 2. Guardar en cada destino ----
    $n = 1
    foreach ($d in $destinos) {
        $n++
        Log "$n. Destino: $($d.Nombre)" 'copias.log'
        if (-not $d.Disponible) {
            Log "   OMITIDO: $($d.Motivo)" 'copias.log'
            Guardar-EstadoCopia -Destino $d.Nombre -Ok $false -Mensaje $d.Motivo
            $codigoSalida = 1
            continue
        }
        try {
            Asegurar-Repositorio -Destino $d -ArchivoClave $archivoClave
            Push-Location $script:Datos
            try {
                $null = Invocar-Restic -Destino $d -ArchivoClave $archivoClave -Argumentos @(
                    'backup', '--host', $script:NombreHost, '--tag', $script:EtiquetaRepo, '--tag', $Motivo,
                    '--exclude-caches', 'copia-temporal', 'storage/app')
            } finally { Pop-Location }
            # Retención: 7 diarias + 4 semanales (y siempre la última).
            $null = Invocar-Restic -Destino $d -ArchivoClave $archivoClave -Argumentos @(
                'forget', '--host', $script:NombreHost, '--keep-last', '1', '--keep-daily', '7', '--keep-weekly', '4', '--prune')
            # Revisión rápida de que el repositorio está sano.
            $null = Invocar-Restic -Destino $d -ArchivoClave $archivoClave -Argumentos @('check')
            Guardar-EstadoCopia -Destino $d.Nombre -Ok $true -Mensaje 'Copia completa y verificada.'
            Log "   Listo: $($d.Nombre)" 'copias.log'
            $exitosos++
        } catch {
            $msg = $_.Exception.Message
            Log "   FALLÓ ($($d.Nombre)): $msg" 'copias.log'
            Guardar-EstadoCopia -Destino $d.Nombre -Ok $false -Mensaje $msg
            $codigoSalida = 1
        }
    }
} catch {
    Log "ERROR: $($_.Exception.Message)" 'copias.log'
    $codigoSalida = 2
    $exitosos = -1
} finally {
    # La copia temporal tiene la base y el .env sin cifrar: no se deja en el disco.
    if ($tengoCandado -and $script:CopiaTmp -and (Test-Path $script:CopiaTmp)) { Remove-Item $script:CopiaTmp -Recurse -Force -ErrorAction SilentlyContinue }
    if ($tengoCandado -and (Test-Path $candado)) { Remove-Item $candado -Force -ErrorAction SilentlyContinue }
    try { Actualizar-Alerta } catch { }
}
if ($codigoSalida -eq 1 -and $exitosos -eq 0) { $codigoSalida = 2 }
if ($codigoSalida -eq 0) { Log 'Copia terminada sin problemas.' 'copias.log' }
else { Log 'La copia terminó CON PROBLEMAS: revise datos\logs\copias.log.' 'copias.log' }
exit $codigoSalida
