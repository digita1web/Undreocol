# Supervisor del servidor de UndreoCol. Lo inicia la tarea "UndreoCol - Servidor"
# al encender el PC (sin necesidad de iniciar sesión) y reinicia lo que se caiga.
#   Windows:       php-cgi (FastCGI, uno por puerto del Caddyfile: 2 a 4 según la memoria) + Caddy (HTTPS)
#   -ModoPhp http: php -S + Caddy; SOLO para las pruebas en Linux.
[CmdletBinding()]
param(
    [string]$Raiz = 'C:\UndreoCol',
    [switch]$HerramientasDelSistema,
    [ValidateSet('fastcgi', 'http')][string]$ModoPhp = 'fastcgi'
)
. (Join-Path $PSScriptRoot 'comun.ps1')
. (Join-Path $PSScriptRoot 'copias.ps1')
Iniciar-Entorno -Raiz $Raiz -HerramientasDelSistema:$HerramientasDelSistema

$php = Ruta-Herramienta 'php'
$caddy = Ruta-Herramienta 'caddy'
$caddyfile = Join-Path $script:Config 'Caddyfile'
if (-not (Test-Path $caddyfile)) { throw "Falta $caddyfile. Ejecute INSTALAR.bat." }

# El certificado raíz y los certificados de Caddy viven en datos\caddy (entran en las copias).
$env:XDG_DATA_HOME = $script:CaddyDatos
$env:XDG_CONFIG_HOME = Join-Path $script:Datos 'caddy-config'
$env:PHPRC = Split-Path -Parent $php
# php-cgi se cierra solo tras N peticiones (por defecto 500, unas pocas sincronizaciones
# con fotos): con 5000 se reinicia mucho menos, y Caddy reintenta con otro mientras tanto.
$env:PHP_FCGI_MAX_REQUESTS = '5000'
# Caddy (Go): límite suave de memoria; con poco tráfico usa unos 30–50 MB y así no crece.
$env:GOMEMLIMIT = '96MiB'

# Ajustes de PHP que viajan con cada actualización (el php.ini solo se escribe al instalar):
#  - OPcache: 64 MB alcanzan para el sistema (usa unos 30); antes reservaba 128.
#  - Caché de rutas de archivos: en Windows cada archivo PHP cuesta varias consultas al
#    disco; con 4 MB y 10 min se evitan casi todas (mucho más rápido en discos lentos).
#  - Revisa si cambió un .php cada 30 s (no cada 2): al actualizar, el servidor se reinicia.
$ajustesPhp = @(
    '-d', 'opcache.memory_consumption=64', '-d', 'opcache.interned_strings_buffer=8',
    '-d', 'opcache.max_accelerated_files=10000', '-d', 'opcache.revalidate_freq=30',
    '-d', 'realpath_cache_size=4096K', '-d', 'realpath_cache_ttl=600'
)

function Puertos-Php {
    # Los mismos puertos que Caddy usa (Escribir-Caddyfile): así nunca quedan distintos.
    $texto = Get-Content -Raw -Path $caddyfile
    $puertos = @([regex]::Matches($texto, '127\.0\.0\.1:(9\d{3})') | ForEach-Object { [int]$_.Groups[1].Value } | Sort-Object -Unique)
    if ($puertos.Count -eq 0) { $puertos = @(0..((Procesos-PhpRecomendados) - 1) | ForEach-Object { 9000 + $_ }) }
    return $puertos
}

$procesos = @{}
function Lanzar {
    param([string]$Nombre, [string]$Exe, [string[]]$Argumentos, [string]$Dir)
    $salida = Join-Path $script:Logs "$Nombre.log"
    $error_ = Join-Path $script:Logs "$Nombre.err.log"
    $sp = @{ FilePath = $Exe; ArgumentList = $Argumentos; WorkingDirectory = $Dir; PassThru = $true
             RedirectStandardOutput = $salida; RedirectStandardError = $error_ }
    if ($script:EsWindows) { $sp.WindowStyle = 'Hidden' }
    $p = Start-Process @sp
    $procesos[$Nombre] = @{ Proceso = $p; Exe = $Exe; Argumentos = $Argumentos; Dir = $Dir }
    Add-Content -Path (Join-Path $script:Datos 'servidor.pids') -Value $p.Id
    Log "Iniciado $Nombre (PID $($p.Id))" 'servidor.log'
}

function Lanzar-Todo {
    if ($ModoPhp -eq 'fastcgi') {
        $cgi = Ruta-Herramienta 'php-cgi'
        $puertos = Puertos-Php
        Log "php-cgi: $($puertos.Count) procesos ($($puertos -join ', '))" 'servidor.log'
        foreach ($puerto in $puertos) {
            Lanzar -Nombre "php-cgi-$($puerto - 9000)" -Exe $cgi -Argumentos ($ajustesPhp + @('-b', "127.0.0.1:$puerto")) -Dir (Join-Path $script:Be 'public')
        }
    } else {
        $router = Join-Path $script:Be 'vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php'
        Lanzar -Nombre 'php-servidor' -Exe $php -Argumentos ($ajustesPhp + @('-S', '127.0.0.1:8000', $router)) -Dir (Join-Path $script:Be 'public')
    }
    Lanzar -Nombre 'caddy' -Exe $caddy -Argumentos @('run', '--config', $caddyfile, '--adapter', 'caddyfile') -Dir $script:Config
}

try {
    Log '=== Servidor UndreoCol: iniciando ===' 'servidor.log'
    Lanzar-Todo
    $ultimaAlerta = Get-Date '2000-01-01'
    while ($true) {
        Start-Sleep -Seconds 1
        foreach ($nombre in @($procesos.Keys)) {
            $p = $procesos[$nombre].Proceso
            if ($p.HasExited) {
                Log "$nombre se detuvo (código $($p.ExitCode)). Reiniciando..." 'servidor.log'
                Start-Sleep -Milliseconds 300
                Lanzar -Nombre $nombre -Exe $procesos[$nombre].Exe -Argumentos $procesos[$nombre].Argumentos -Dir $procesos[$nombre].Dir
            }
        }
        if (((Get-Date) - $ultimaAlerta).TotalMinutes -ge 30) {
            $ultimaAlerta = Get-Date
            try { Actualizar-Alerta } catch { }
        }
    }
} finally {
    foreach ($nombre in @($procesos.Keys)) {
        try { if (-not $procesos[$nombre].Proceso.HasExited) { $procesos[$nombre].Proceso.Kill() } } catch { }
    }
    Log '=== Servidor UndreoCol: detenido ===' 'servidor.log'
}
