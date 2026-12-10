# Actualización automática de UndreoCol (la ejecuta la tarea «UndreoCol - Actualizaciones»
# cada 10 minutos, como SYSTEM). Casi siempre termina en un instante sin hacer nada.
#
# 0. Avisa al panel del proveedor que este PC está en línea (`undreocol:latido`): estado
#    técnico y conteos, nunca datos de suscriptores.
# 1. Pregunta al sistema si toca actualizar (`undreocol:actualizacion --preparar`): el
#    sistema decide (pedido del administrador o modo automático de noche), descarga el
#    paquete y verifica la FIRMA del proveedor y la huella SHA-256.
# 2. Descomprime el paquete y ejecuta SU actualizar.ps1: el mismo proceso del instalador
#    (copia de seguridad previa, migraciones, comprobación y vuelta atrás sola si falla).
# 3. Informa el resultado (`--terminar`), que el administrador ve en Ajustes.
[CmdletBinding()]
param(
    [string]$Raiz = 'C:\UndreoCol',
    [switch]$HerramientasDelSistema     # solo pruebas en Linux
)
. (Join-Path $PSScriptRoot 'comun.ps1')
Iniciar-Entorno -Raiz $Raiz -HerramientasDelSistema:$HerramientasDelSistema
$archivoLog = 'actualizacion.log'
if (-not (Test-Path (Join-Path $script:Be 'artisan'))) { exit 0 }

function Terminar([string]$Estado, [string]$Mensaje, [string]$Version) {
    # Sin comillas dobles: PowerShell 5.1 las pasa mal a programas externos.
    $a = @('undreocol:actualizacion', "--terminar=$Estado", "--mensaje=$($Mensaje -replace '"', "'")")
    if ($Version) { $a += "--intentada=$Version" }
    $null = Artisan -Argumentos $a -Silencioso -IgnorarError -Archivo $archivoLog
}

# «Sigo vivo» para el panel del proveedor (tiempo real). Primero, para que se envíe aunque la
# actualización tarde o falle. No imprime nada, no falla y sin internet no hace nada.
# Con «-v» el comando dice POR QUÉ no pudo avisar (sin internet, certificado, servidor caído…): eso se anota en
# datos\logs\latido.log SOLO cuando falla (una línea cada 10 minutos como mucho), para poder diagnosticarlo.
$latido = @(Artisan -Argumentos @('undreocol:latido', '-v') -Silencioso -IgnorarError -Archivo 'latido.log')
$textoLatido = ($latido | Where-Object { $_.Trim() }) -join ' '
if ($textoLatido -like 'Latido no enviado*') { Log "Panel del proveedor: $textoLatido" 'latido.log' }

# Acceso por datos móviles: si el proveedor lo activó, cambió o quitó en su panel, se aplica aquí (el
# latido de arriba ya trajo el cambio). Casi siempre no hay nada que hacer. Nunca detiene la actualización.
try { Sincronizar-Tunel } catch { Log "Túnel: $($_.Exception.Message)" 'tunel.log' }

$salida = @(Artisan -Argumentos @('undreocol:actualizacion', '--preparar') -Silencioso -IgnorarError -Archivo $archivoLog)
if ($script:UltimoCodigo -ne 0) {
    Log ('Actualización automática: no se pudo preparar. ' + (($salida | Where-Object { $_.Trim() }) -join ' ')) $archivoLog
    exit 1
}
$zip = ($salida | Where-Object { $_ -like 'ARCHIVO=*' } | Select-Object -First 1)
if (-not $zip) { exit 0 }    # nada que hacer
$zip = $zip.Substring(8).Trim()
$version = (($salida | Where-Object { $_ -like 'VERSION=*' } | Select-Object -First 1) -replace '^VERSION=', '').Trim()

$carpeta = Join-Path $script:Datos 'actualizaciones'
$destino = Join-Path $carpeta 'paquete'
try {
    Log "Actualización automática a la versión $version." $archivoLog
    if (Test-Path $destino) { Remove-Item $destino -Recurse -Force }
    New-Item -ItemType Directory -Path $destino -Force | Out-Null
    Expand-Archive -Path $zip -DestinationPath $destino -Force
    $paquete = Get-ChildItem $destino -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'scripts/actualizar.ps1') } | Select-Object -First 1
    if (-not $paquete) { throw 'El paquete descargado está incompleto (falta scripts\actualizar.ps1).' }
    $verPaquete = (Get-Content (Join-Path $paquete.FullName 'VERSION.txt') -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($verPaquete -and $version -and $verPaquete.Trim() -ne $version) { throw "El paquete dice ser la versión $verPaquete y se esperaba $version." }

    # Proceso aparte (el mismo PowerShell): actualizar.ps1 reemplaza estos scripts mientras corre.
    $ps = (Get-Process -Id $PID).Path
    $argumentos = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $paquete.FullName 'scripts/actualizar.ps1'), '-Raiz', $Raiz, '-NoPreguntar')
    if ($HerramientasDelSistema) { $argumentos += '-HerramientasDelSistema' }
    $marcaLog = if (Test-Path (Join-Path $script:Logs $archivoLog)) { @(Get-Content (Join-Path $script:Logs $archivoLog)).Count } else { 0 }
    $p = Start-Process -FilePath $ps -ArgumentList ($argumentos | ForEach-Object { if ($_ -match '\s') { "`"$_`"" } else { $_ } }) -Wait -PassThru -NoNewWindow `
        -RedirectStandardOutput (Join-Path $carpeta 'salida.txt') -RedirectStandardError (Join-Path $carpeta 'errores.txt')
    if ($p.ExitCode -eq 0) {
        Terminar 'ok' "UndreoCol quedó en la versión $version. Los datos se comprobaron iguales a los de antes." $version
        Log "Actualización automática terminada: versión $version." $archivoLog
        exit 0
    }
    # El detalle: la última línea de ERROR que dejó actualizar.ps1 en el registro.
    $nuevas = @(Get-Content (Join-Path $script:Logs $archivoLog) -ErrorAction SilentlyContinue | Select-Object -Skip $marcaLog)
    $detalle = ($nuevas | Where-Object { $_ -match 'ERROR:' } | Select-Object -Last 1) -replace '^.*ERROR:\s*', ''
    if (-not $detalle) { $detalle = "código $($p.ExitCode)" }
    throw "No se pudo actualizar: $detalle. UndreoCol sigue en la versión anterior y los datos están intactos."
} catch {
    Log "Actualización automática: $($_.Exception.Message)" $archivoLog
    Terminar 'error' $_.Exception.Message $version
    exit 1
} finally {
    if (Test-Path $destino) { Remove-Item $destino -Recurse -Force -ErrorAction SilentlyContinue }
}
