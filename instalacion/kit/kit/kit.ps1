# UndreoCol · Kit del técnico (USB). Lo abre «UndreoCol Kit.bat» (con permisos de administrador).
#
#   1. Revisar este PC antes de instalar      5. Acta de instalación y entrega
#   2. Instalar o actualizar UndreoCol        6. Conectar celulares (código QR)
#   3. Activar o cambiar la licencia          7. Recoger diagnóstico para soporte
#   4. Diagnosticar y reparar
#
# Sin menú (soporte y pruebas):  kit.ps1 -Accion antes|revisar|reparar|acta|recoger|licencia [-Licencia archivo]
# Compatible con Windows PowerShell 5.1.
[CmdletBinding()]
param(
    [string]$Kit,
    [string]$Raiz = 'C:\UndreoCol',
    [switch]$HerramientasDelSistema,          # solo pruebas en Linux
    [ValidateSet('', 'antes', 'revisar', 'reparar', 'acta', 'recoger', 'licencia')][string]$Accion = '',
    [string]$Licencia = ''
)
$ErrorActionPreference = 'Stop'
if (-not $Kit) { $Kit = Split-Path -Parent $PSScriptRoot }
$Kit = (Resolve-Path $Kit).Path
$script:Raiz = $Raiz
$script:HerramientasDelSistema = [bool]$HerramientasDelSistema
$script:EsWindows = ($env:OS -eq 'Windows_NT')
. (Join-Path $PSScriptRoot 'kit-revisiones.ps1')

# El sistema instalado trae sus propios scripts (comun.ps1, copias.ps1): se cargan aquí, en el
# ámbito del kit, para reutilizar las funciones probadas del instalador.
$script:SistemaCargado = $false
function Hay-Sistema { (Test-Path (Join-Path $Raiz 'scripts/comun.ps1')) -and (Test-Path (Join-Path $Raiz 'app/be/artisan')) }
if (Hay-Sistema) {
    . (Join-Path $Raiz 'scripts/comun.ps1'); . (Join-Path $Raiz 'scripts/copias.ps1')
    Iniciar-Entorno -Raiz $Raiz -HerramientasDelSistema:$HerramientasDelSistema
    $script:SistemaCargado = $true
}

$VersionKit = if (Test-Path (Join-Path $Kit 'UNDREOCOL-KIT.txt')) { (Get-Content (Join-Path $Kit 'UNDREOCOL-KIT.txt') | Where-Object { $_ -match '^Versión' } | Select-Object -First 1) -replace '^Versión[^:]*:\s*', '' } else { 'desconocida' }

function Encabezado {
    Clear-Host
    Write-Host ''
    Write-Host '   ╔══════════════════════════════════════════════════════════╗' -ForegroundColor DarkGreen
    Write-Host '   ║   UndreoCol · Kit del técnico                            ║' -ForegroundColor DarkGreen
    Write-Host '   ╚══════════════════════════════════════════════════════════╝' -ForegroundColor DarkGreen
    $estado = if ($script:SistemaCargado) { "instalado (" + ((Get-Content (Join-Path $Raiz 'VERSION.txt') -ErrorAction SilentlyContinue | Select-Object -First 1)) + ")" } else { 'no instalado' }
    Write-Host ("   Kit: {0}   ·   Este PC ({1}): UndreoCol {2}" -f $VersionKit, [Environment]::MachineName, $estado) -ForegroundColor Gray
    Write-Host ''
}

function Pausa { Write-Host ''; [void](Read-Host '   Presione Enter para volver al menú') }
function Pedir([string]$Texto, [string]$Defecto = '') {
    $r = Read-Host $(if ($Defecto) { "   $Texto [$Defecto]" } else { "   $Texto" })
    if ([string]::IsNullOrWhiteSpace($r)) { return $Defecto } else { return $r.Trim() }
}
function Confirmar([string]$Texto, [bool]$Defecto = $false) {
    $d = if ($Defecto) { 'S/n' } else { 's/N' }
    $r = Read-Host "   $Texto ($d)"
    if ([string]::IsNullOrWhiteSpace($r)) { return $Defecto }
    return ($r.Trim().ToLower() -in @('s', 'si', 'sí'))
}
function Exigir-Sistema {
    if ($script:SistemaCargado) { return $true }
    Write-Host '   UndreoCol no está instalado en este PC. Use primero «Instalar».' -ForegroundColor Yellow
    return $false
}

function Elegir-Licencia {
    # Lista las licencias de la carpeta licencias del kit (descargadas del panel). $null = ninguna.
    $lics = @(Leer-LicenciasKit (Join-Path $Kit 'licencias'))
    if (-not $lics.Count) {
        Write-Host '   No hay licencias en la carpeta «licencias» del kit (se descargan del panel: «Licencia para instalar sin internet»).' -ForegroundColor Yellow
        return $null
    }
    Write-Host '   Licencias en el kit:'
    for ($i = 0; $i -lt $lics.Count; $i++) { Write-Host ("     {0}. {1}  ·  vence {2}  ·  {3}" -f ($i + 1), $lics[$i].Acueducto, $lics[$i].Vence, $lics[$i].Correo) }
    Write-Host '     0. Ninguna (activar después)'
    $n = Pedir '¿Cuál es la de este acueducto?' '1'
    if ($n -match '^\d+$' -and [int]$n -ge 1 -and [int]$n -le $lics.Count) { return $lics[[int]$n - 1] }
    return $null
}

function Instalar-Licencia([string]$Clave) {
    $salida = @(Artisan -Argumentos @('undreocol:licencia', $Clave) -Silencioso -IgnorarError -Archivo 'kit.log')
    if ($script:UltimoCodigo -ne 0) { throw ('La licencia no se pudo instalar: ' + (($salida | Where-Object { $_.Trim() }) -join ' ')) }
    return $salida
}

# ----------------------------------------------------------------- 1. antes de instalar
function Accion-Antes {
    Write-Host '   Revisando este PC (no se cambia nada)...' -ForegroundColor Cyan
    $r = Revisar-AntesDeInstalar -Raiz $Raiz
    Mostrar-Revisiones $r
    $malos = @($r | Where-Object Estado -eq 'MAL').Count
    Write-Host ''
    if ($malos) { Write-Host "   Hay $malos puntos en MAL: resuélvalos antes de instalar." -ForegroundColor Red } else { Write-Host '   Este PC está listo para instalar UndreoCol.' -ForegroundColor Green }
    return $r
}

# ----------------------------------------------------------------- 2. instalar
function Accion-Instalar {
    $exe = Join-Path $Kit 'kit/instalador/UndreoCol-Instalador.exe'
    $sha = "$exe.sha256"
    if (-not (Test-Path $exe) -or -not (Test-Path $sha)) { throw 'Falta el instalador en el kit (kit\instalador). Prepare el kit de nuevo en el PC del proveedor.' }
    Write-Host '   Comprobando que el instalador del kit esté íntegro...' -ForegroundColor Cyan
    $esperada = ((Get-Content $sha -Raw) -split '\s+')[0].ToLower()
    $real = (Get-FileHash -Algorithm SHA256 $exe).Hash.ToLower()
    if ($esperada -ne $real) { throw 'El instalador del kit está DAÑADO o fue modificado (la huella no coincide). No se instala. Prepare el kit de nuevo.' }
    Write-Host '   Instalador íntegro.' -ForegroundColor Green

    $antes = Revisar-AntesDeInstalar -Raiz $Raiz
    $malos = @($antes | Where-Object Estado -eq 'MAL')
    if ($malos.Count) {
        Mostrar-Revisiones $malos
        if (-not (Confirmar 'Hay problemas en este PC. ¿Instalar de todas formas?')) { return }
    }
    $actualizando = Test-Path (Join-Path $Raiz 'datos/config/instalacion-completa.txt')
    $correo = ''; $clave = ''
    if (-not $actualizando) {
        Write-Host ''
        $lic = Elegir-Licencia
        if ($lic) { $clave = $lic.Clave; $correo = $lic.Correo }
        $correo = Pedir 'Correo de la cuenta del acueducto (Enter = sin activar en línea)' $correo
        if ($correo) {
            Write-Host '   Contraseña de la cuenta: si hay internet, la licencia queda atada a este PC y el'
            Write-Host '   administrador entra con ese correo. Enter = sin internet (se usa la licencia del kit).'
            $segura = Read-Host '   Contraseña' -AsSecureString
            $plano = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($segura))
            if ($plano) { $env:UNDREOCOL_CONTRASENA = $plano } else { $correo = '' }
        }
    } else { Write-Host '   UndreoCol ya está instalado: se ACTUALIZA conservando datos, licencia y configuración.' -ForegroundColor Yellow }

    $argumentos = @('/S')
    if ($correo) { $argumentos += "/CORREO=$correo" }
    if ($clave) { $argumentos += "/CLAVE=$clave" }
    Write-Host ''
    Write-Host '   Instalando... (unos minutos; no cierre esta ventana)' -ForegroundColor Cyan
    $inicio = Get-Date
    try {
        $p = Start-Process -FilePath $exe -ArgumentList $argumentos -PassThru
        $null = $p.Handle   # PowerShell 5.1: sin esto, ExitCode queda vacío al terminar
        $logs = @((Join-Path $Raiz 'datos/logs/instalacion.log'), (Join-Path $Raiz 'datos/logs/actualizacion.log'))
        $vistos = @{}
        while (-not $p.HasExited) {
            Start-Sleep -Seconds 2
            foreach ($l in $logs) {
                if (-not (Test-Path $l)) { continue }
                $lineas = @(Get-Content $l -ErrorAction SilentlyContinue)
                $desde = if ($vistos.ContainsKey($l)) { $vistos[$l] } else { $lineas.Count }   # ya existía: solo lo nuevo
                if (-not $vistos.ContainsKey($l) -and (Get-Item $l).LastWriteTime -gt $inicio) { $desde = 0 }
                for ($i = $desde; $i -lt $lineas.Count; $i++) {
                    if ($lineas[$i] -match 'Paso|LISTO|ERROR|AVISO|Licencia|activado|TERMINADA') { Write-Host ('     ' + ($lineas[$i] -replace '^\S+ \S+\s+', '').Trim()) }
                }
                $vistos[$l] = $lineas.Count
            }
        }
        $p.WaitForExit()
        $codigo = $p.ExitCode
    } finally {
        $env:UNDREOCOL_CONTRASENA = $null
    }
    $minutos = [math]::Round(((Get-Date) - $inicio).TotalMinutes, 1)
    if ($codigo -ne 0) { throw "La instalación no terminó (código $codigo). El detalle está en $Raiz\datos\logs. Use «Recoger diagnóstico»." }
    Write-Host ("   Instalación terminada en {0} minutos." -f $minutos) -ForegroundColor Green
    $resumen = Join-Path ([Environment]::GetFolderPath('Desktop')) 'UndreoCol - datos de acceso.txt'
    if (Test-Path $resumen) {
        Write-Host ''
        Get-Content $resumen | ForEach-Object { Write-Host ('   ' + $_) -ForegroundColor White }
        Write-Host "   (También quedó en el Escritorio: «UndreoCol - datos de acceso.txt»)" -ForegroundColor DarkGray
    }
}

# ----------------------------------------------------------------- 3. licencia
function Accion-Licencia([string]$Archivo = '') {
    $actual = Leer-Salida-Artisan @('undreocol:licencia')
    Write-Host ("   Licencia actual: {0} · {1} · vence {2}" -f (Valor-De $actual 'estado'), (Valor-De $actual 'acueducto'), (Valor-De $actual 'vence'))
    if ($Archivo) {
        $clave = (Get-Content -Raw $Archivo).Trim()
    } else {
        Write-Host ''
        Write-Host '   1. Activar en línea con el correo y la contraseña de la cuenta (necesita internet)'
        Write-Host '   2. Instalar la licencia de la carpeta «licencias» del kit (sin internet)'
        Write-Host '   3. Pedir ya la licencia vigente al servidor (si se renovó en el panel)'
        $op = Pedir 'Opción' '1'
        if ($op -eq '1') {
            $correo = Pedir 'Correo de la cuenta'
            if (-not $correo) { return }
            $segura = Read-Host '   Contraseña' -AsSecureString
            $env:UNDREOCOL_CONTRASENA = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($segura))
            try { $salida = @(Artisan -Argumentos @('undreocol:activar', $correo) -Silencioso -IgnorarError -Archivo 'kit.log') } finally { $env:UNDREOCOL_CONTRASENA = $null }
            if ($script:UltimoCodigo -ne 0) { Write-Host ('   No se activó: ' + (($salida | Where-Object { $_.Trim() }) -join ' ')) -ForegroundColor Red; return }
            Write-Host ('   ' + ($salida -join ' ')) -ForegroundColor Green
            Write-Host '   El administrador entra ahora con ese correo y esa contraseña (le pedirá cambiarla).'
            return
        }
        if ($op -eq '3') { $salida = Leer-Salida-Artisan @('undreocol:licencia', '--renovar'); $salida | ForEach-Object { Write-Host "   $_" }; return }
        $lic = Elegir-Licencia
        if (-not $lic) { return }
        $clave = $lic.Clave
    }
    $salida = Instalar-Licencia $clave
    Write-Host ("   Licencia instalada: {0} · vence {1}" -f (Valor-De $salida 'acueducto'), (Valor-De $salida 'vence')) -ForegroundColor Green
}

# ----------------------------------------------------------------- 4. diagnosticar y reparar
function Accion-Diagnosticar([switch]$SinPreguntar) {
    Write-Host '   Revisando el sistema...' -ForegroundColor Cyan
    $r = Revisar-Sistema
    Mostrar-Revisiones $r
    $arreglables = @($r | Where-Object { $_.Estado -in @('MAL', 'AVISO') -and $_.Reparar })
    if (-not $arreglables.Count) {
        $malos = @($r | Where-Object Estado -eq 'MAL').Count
        Write-Host ''
        if ($malos) { Write-Host '   Hay problemas que se resuelven a mano: siga las indicaciones (→).' -ForegroundColor Yellow } else { Write-Host '   Todo está bien.' -ForegroundColor Green }
        return $r
    }
    Write-Host ''
    if ($SinPreguntar -or (Confirmar ("Se pueden reparar {0} puntos automáticamente. ¿Repararlos ahora?" -f $arreglables.Count) $true)) {
        $null = Reparar-Revisiones $r
        Write-Host ''
        Write-Host '   Revisando de nuevo...' -ForegroundColor Cyan
        $r = Revisar-Sistema
        Mostrar-Revisiones $r
    }
    return $r
}

# ----------------------------------------------------------------- 5/6/7
function Accion-Acta {
    $r = Revisar-Sistema
    $ruta = Escribir-Acta -Kit $Kit -Revisiones $r
    Write-Host "   Acta guardada en la USB: $ruta" -ForegroundColor Green
    return $ruta
}

function Accion-Celulares {
    $inst = Leer-JsonConfig 'instalacion.json'
    $url = "https://$($inst.ip)$(Sufijo-Puerto ([int]$inst.puerto_https))/admin/conectar-celular"
    Write-Host "   Se abre: $url (entre como administrador). Imprima el código QR o muéstrelo a cada lector."
    if ($script:EsWindows) { Start-Process $url }
}

function Accion-Recoger {
    Write-Host '   Recogiendo registros y estado (sin contraseñas ni llaves)...' -ForegroundColor Cyan
    $zip = Recoger-Diagnostico -Kit $Kit
    Write-Host "   Guardado en la USB: $zip" -ForegroundColor Green
    return $zip
}

# ----------------------------------------------------------------- sin menú
if ($Accion) {
    switch ($Accion) {
        'antes' { $r = Accion-Antes; exit (@($r | Where-Object Estado -eq 'MAL').Count) }
        'revisar' { if (-not (Exigir-Sistema)) { exit 2 }; $r = Revisar-Sistema; Mostrar-Revisiones $r; exit (@($r | Where-Object Estado -eq 'MAL').Count) }
        'reparar' { if (-not (Exigir-Sistema)) { exit 2 }; $r = Accion-Diagnosticar -SinPreguntar; exit (@($r | Where-Object Estado -eq 'MAL').Count) }
        'acta' { if (-not (Exigir-Sistema)) { exit 2 }; $null = Accion-Acta; exit 0 }
        'recoger' { if (-not (Exigir-Sistema)) { exit 2 }; $null = Accion-Recoger; exit 0 }
        'licencia' { if (-not (Exigir-Sistema)) { exit 2 }; Accion-Licencia -Archivo $Licencia; exit 0 }
    }
}

# ----------------------------------------------------------------- menú
while ($true) {
    Encabezado
    Write-Host '   1. Revisar este PC antes de instalar'
    Write-Host '   2. Instalar o actualizar UndreoCol'
    Write-Host '   3. Activar o cambiar la licencia'
    Write-Host '   4. Diagnosticar y reparar'
    Write-Host '   5. Acta de instalación y entrega'
    Write-Host '   6. Conectar celulares (código QR)'
    Write-Host '   7. Recoger diagnóstico para soporte'
    Write-Host '   0. Salir'
    Write-Host ''
    $op = Read-Host '   Elija una opción'
    Write-Host ''
    try {
        switch ($op.Trim()) {
            '1' { $null = Accion-Antes }
            '2' {
                Accion-Instalar
                if (-not $script:SistemaCargado -and (Hay-Sistema)) {
                    . (Join-Path $Raiz 'scripts/comun.ps1'); . (Join-Path $Raiz 'scripts/copias.ps1')
                    Iniciar-Entorno -Raiz $Raiz -HerramientasDelSistema:$HerramientasDelSistema
                    $script:SistemaCargado = $true
                }
                if ($script:SistemaCargado) {
                    Write-Host ''
                    Write-Host '   Comprobando el sistema y preparando el acta...' -ForegroundColor Cyan
                    $r = Accion-Diagnosticar
                    $ruta = Escribir-Acta -Kit $Kit -Revisiones $r
                    Write-Host "   Acta: $ruta" -ForegroundColor Green
                    if ($script:EsWindows) { Start-Process $ruta }
                }
            }
            '3' { if (Exigir-Sistema) { Accion-Licencia } }
            '4' { if (Exigir-Sistema) { $null = Accion-Diagnosticar } }
            '5' { if (Exigir-Sistema) { $ruta = Accion-Acta; if ($script:EsWindows) { Start-Process $ruta } } }
            '6' { if (Exigir-Sistema) { Accion-Celulares } }
            '7' { if (Exigir-Sistema) { $null = Accion-Recoger } }
            '0' { exit 0 }
            default { continue }
        }
    } catch {
        Write-Host ''
        Write-Host ("   ERROR: {0}" -f $_.Exception.Message) -ForegroundColor Red
    }
    Pausa
}
