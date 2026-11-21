# Instala una versión nueva de UndreoCol SIN perder datos.
# Se ejecuta desde la carpeta del paquete NUEVO (ACTUALIZAR.bat).
#
# Orden (si algo falla, vuelve atrás solo):
#   1. Copia de seguridad cifrada (USB + R2) con el motivo "antes-de-actualizar".
#   2. Copia local extra de la base (datos\anterior\...).
#   3. Se detiene el servidor.  4. Se cambia SOLO el código (app\): datos\ no se toca.
#   5. Migraciones (nunca borran tablas ni fotos).  6. Se arranca y se comprueba.
[CmdletBinding()]
param(
    [string]$Raiz = 'C:\UndreoCol',
    [switch]$HerramientasDelSistema,
    [switch]$SinCopia,          # permite seguir si la copia cifrada no se puede hacer
    [switch]$NoPreguntar,
    [ValidateSet('fastcgi', 'http')][string]$ModoPhp = 'fastcgi'
)
. (Join-Path $PSScriptRoot 'comun.ps1')
. (Join-Path $PSScriptRoot 'copias.ps1')
Iniciar-Entorno -Raiz $Raiz -HerramientasDelSistema:$HerramientasDelSistema
$preguntar = -not $NoPreguntar

$appAnterior = $null
$snapshot = $null
$servidorDetenido = $false
$cambioHecho = $false
try {
    Titulo 'Actualización de UndreoCol'
    if (-not (Es-Administrador)) { throw 'Falta permiso de administrador (clic derecho → Ejecutar como administrador).' }
    if (-not (Test-Path (Join-Path $script:Config 'instalacion-completa.txt')) -or -not (Test-Path (Join-Path $script:Be 'artisan'))) {
        throw "No hay una instalación de UndreoCol en $Raiz. Para instalar por primera vez use INSTALAR.bat."
    }
    $codigoNuevo = Join-Path $script:Paquete 'app'
    if (-not (Test-Path (Join-Path $codigoNuevo 'be/artisan'))) { throw 'Este paquete está incompleto (falta app).' }
    $verActual = if (Test-Path (Join-Path $Raiz 'VERSION.txt')) { (Get-Content (Join-Path $Raiz 'VERSION.txt') | Select-Object -First 1) } else { 'desconocida' }
    $verNueva = if (Test-Path (Join-Path $script:Paquete 'VERSION.txt')) { (Get-Content (Join-Path $script:Paquete 'VERSION.txt') | Select-Object -First 1) } else { 'desconocida' }
    Log "Versión instalada: $verActual  →  versión nueva: $verNueva" 'actualizacion.log'
    $inst = Leer-JsonConfig 'instalacion.json'
    if (-not $inst) { throw 'Falta datos\config\instalacion.json.' }

    # ---- 1. Copia cifrada previa ----
    Titulo 'Paso 1 · Copia de seguridad antes de actualizar'
    $hayCopias = Test-Path (Join-Path $script:Config 'copias.json')
    if ($hayCopias) {
        $p = @{ Raiz = $Raiz; Motivo = 'antes-de-actualizar' }
        if ($HerramientasDelSistema) { $p.HerramientasDelSistema = $true }
        & (Join-Path $PSScriptRoot 'respaldar.ps1') @p
        $codCopia = $LASTEXITCODE
        if ($codCopia -eq 2) {
            if (-not $SinCopia) { throw 'La copia de seguridad previa NO se pudo completar en ningún destino. No se actualiza para no arriesgar los datos. Resuelva el problema (¿USB conectada? ¿internet?) y repita; o use -SinCopia bajo su responsabilidad.' }
            Log 'Aviso: se sigue sin copia cifrada porque se pidió -SinCopia.' 'actualizacion.log'
        } elseif ($codCopia -eq 1) {
            Log 'Aviso: una de las dos copias falló (la otra sí se guardó). Se continúa; revise datos\logs\copias.log.' 'actualizacion.log'
        }
    } else {
        Log 'Aviso: las copias no están configuradas; solo se hará la copia local.' 'actualizacion.log'
        if ($preguntar -and -not $SinCopia) {
            $r = Read-Host 'Las copias de seguridad no están configuradas. ¿Actualizar de todos modos? (s/N)'
            if ($r.Trim().ToLower() -notin @('s', 'si', 'sí')) { throw 'Actualización cancelada. Configure las copias con CONFIGURAR-COPIAS.bat.' }
        }
    }

    # ---- 2. Copia local extra ----
    Titulo 'Paso 2 · Copia local de seguridad de la base'
    $ts = Get-Date -Format 'yyyyMMdd-HHmmss'
    $snapDir = Join-Path $script:Datos "anterior/actualizacion-$ts"
    New-Item -ItemType Directory -Path $snapDir -Force | Out-Null
    $snapshot = Join-Path $snapDir 'database.sqlite'
    $null = Artisan -Argumentos @('undreocol:respaldo', $snapshot) -Archivo 'actualizacion.log'
    Copy-Item (Join-Path $script:Be '.env') (Join-Path $snapDir 'env.txt')
    $resumenPrevio = @(Artisan -Argumentos @('undreocol:verificar') -Silencioso -IgnorarError | Where-Object { $_.Trim() -and $_ -notmatch '^migraciones' })
    Log ("  Datos antes: " + (($resumenPrevio | ForEach-Object { ($_ -replace '\s+', ' ') }) -join ' · ')) 'actualizacion.log'
    # Se conservan las 5 copias locales más recientes.
    Get-ChildItem (Join-Path $script:Datos 'anterior') -Directory -Filter 'actualizacion-*' | Sort-Object Name -Descending | Select-Object -Skip 5 | Remove-Item -Recurse -Force

    # ---- 3. Herramientas (si el paquete trae versiones nuevas) ----
    if (-not $HerramientasDelSistema) {
        $p = @{ Raiz = $Raiz; SoloHerramientas = $true; NoPreguntar = $true }
        Detener-Servidor; $servidorDetenido = $true
        & (Join-Path $PSScriptRoot 'instalar.ps1') @p
        if ($LASTEXITCODE -ne 0) { throw 'No se pudieron actualizar PHP/Caddy/restic.' }
    }

    # ---- 4. Cambiar el código ----
    Titulo 'Paso 3 · Instalando el código nuevo'
    if (-not $servidorDetenido) { Detener-Servidor; $servidorDetenido = $true }
    $appAnterior = Join-Path $Raiz "app.anterior-$ts"
    Move-Item $script:App $appAnterior
    $cambioHecho = $true
    New-Item -ItemType Directory -Path $script:App -Force | Out-Null
    if ($script:EsWindows) { $null = & robocopy.exe $codigoNuevo $script:App /E /NFL /NDL /NJH /NJS /NP; if ($LASTEXITCODE -ge 8) { throw "No se pudo copiar el programa nuevo (robocopy $LASTEXITCODE)." } }
    else { Copy-Item -Path (Join-Path $codigoNuevo '*') -Destination $script:App -Recurse -Force }
    Copy-Item (Join-Path $appAnterior 'be/.env') (Join-Path $script:Be '.env') -Force
    Asegurar-AjustesBase -ArchivoEnv (Join-Path $script:Be '.env')
    New-Item -ItemType Directory -Path (Join-Path $script:Be 'bootstrap/cache') -Force | Out-Null
    Escribir-RutaDatos
    Copiar-Scripts
    $puertoHttps = [int]$inst.puerto_https; $puertoHttp = [int]$inst.puerto_http
    $modo = if ($inst.modo_php) { $inst.modo_php } else { $ModoPhp }
    $null = Escribir-Caddyfile -Ip $inst.ip -PuertoHttps $puertoHttps -PuertoHttp $puertoHttp -ModoPhp $modo

    # ---- 5. Migraciones ----
    Titulo 'Paso 4 · Migraciones de la base de datos'
    $null = Artisan -Argumentos @('optimize:clear') -Silencioso
    $null = Artisan -Argumentos @('migrate', '--force') -Archivo 'actualizacion.log'
    Optimizar-App

    # ---- 6. Arrancar y comprobar ----
    Titulo 'Paso 5 · Arrancando y comprobando'
    if ($script:EsWindows) { Registrar-TareaServidor }
    Iniciar-Servidor -ModoPhp $modo
    if ($script:EsWindows) {
        $bien = $false
        for ($i = 0; $i -lt 20 -and -not $bien; $i++) { Start-Sleep -Seconds 3; $bien = Servidor-Probar -Ip $inst.ip -PuertoHttps $puertoHttps }
        if (-not $bien) { throw 'El servidor no responde después de actualizar.' }
    }
    $resumenAhora = @(Artisan -Argumentos @('undreocol:verificar') -Silencioso -IgnorarError | Where-Object { $_.Trim() -and $_ -notmatch '^migraciones' })
    $distintos = @(Compare-Object $resumenPrevio $resumenAhora)
    if ($distintos.Count -gt 0) { throw 'Los datos después de actualizar NO coinciden con los de antes.' }
    Log '  Los datos coinciden con los de antes de actualizar.' 'actualizacion.log'
    Set-Content -Path (Join-Path $Raiz 'VERSION.txt') -Value $verNueva -ErrorAction SilentlyContinue

    # Se conserva solo la carpeta app anterior más reciente.
    Get-ChildItem $Raiz -Directory -Filter 'app.anterior-*' | Where-Object { $_.FullName -ne $appAnterior } | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
    Titulo 'ACTUALIZACIÓN TERMINADA'
    Write-Host "  UndreoCol está en la versión $verNueva. Los datos y las fotos están intactos." -ForegroundColor Green
    Write-Host '  Los celulares recibirán la versión nueva la próxima vez que abran la app con conexión.'
    exit 0
} catch {
    Log "ERROR: $($_.Exception.Message)" 'actualizacion.log'
    Write-Host ''
    Write-Host 'La actualización falló. Se vuelve a la versión anterior...' -ForegroundColor Red
    try {
        Detener-Servidor
        if ($cambioHecho -and $appAnterior -and (Test-Path $appAnterior)) {
            if (Test-Path $script:App) { Remove-Item $script:App -Recurse -Force }
            Move-Item $appAnterior $script:App
        }
        # La base se devuelve SOLO si ya se cambió el código (pudo correr una migración).
        # Antes de eso la base no se tocó, y la copia local podría estar a medias (T32).
        if ($cambioHecho -and $snapshot -and (Test-Path $snapshot)) {
            Quitar-ArchivosBase
            Copy-Item $snapshot $script:DbRuta -Force
        }
        Escribir-RutaDatos
        Optimizar-App
        $inst2 = Leer-JsonConfig 'instalacion.json'
        $null = Escribir-Caddyfile -Ip $inst2.ip -PuertoHttps ([int]$inst2.puerto_https) -PuertoHttp ([int]$inst2.puerto_http) -ModoPhp $(if ($inst2.modo_php) { $inst2.modo_php } else { $ModoPhp })
        Iniciar-Servidor -ModoPhp $(if ($inst2.modo_php) { $inst2.modo_php } else { $ModoPhp })
        Write-Host 'Se volvió a la versión anterior. Sus datos están a salvo.' -ForegroundColor Yellow
    } catch {
        Write-Host "No se pudo volver atrás automáticamente: $($_.Exception.Message)" -ForegroundColor Red
        Write-Host "Su copia de la base está en $snapshot y el código anterior en $appAnterior. Avise a quien instaló el sistema." -ForegroundColor Red
    }
    exit 1
}
