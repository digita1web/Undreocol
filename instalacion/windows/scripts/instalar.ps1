# Instalador de UndreoCol para Windows 10/11.
# Lo ejecuta INSTALAR.bat (pide permisos de administrador).
#
#   Instalación nueva:   instalar.ps1
#   PC nuevo con copia:  instalar.ps1 -Restaurar   (instala el programa y restaura los datos)
[CmdletBinding()]
param(
    [string]$Raiz = 'C:\UndreoCol',
    [switch]$HerramientasDelSistema,   # solo pruebas en Linux
    [switch]$Restaurar,
    [string]$Ip,
    [int]$PuertoHttps = 443,
    [int]$PuertoHttp = 80,
    [ValidateSet('fastcgi', 'http')][string]$ModoPhp = 'fastcgi',
    [switch]$NoPreguntar,
    [switch]$SinCopias,                # no ofrecer configurar las copias al final
    [string]$ClaveAdmin,
    [string]$ClaveLicencia,            # clave que entrega el proveedor (opción manual)
    [string]$TokenTunel,               # token del túnel de Cloudflare de este acueducto (o en $env:UNDREOCOL_TOKEN_TUNEL); opcional
    [string]$UrlPublica,               # https://<acueducto>.undreocol.com (va con el token del túnel)
    [string]$Correo,                   # cuenta del acueducto (activación en línea); la contraseña va en $env:UNDREOCOL_CONTRASENA
    [string]$ArchivoResumen,           # lo usa el instalador .exe: ahí deja la dirección y la contraseña inicial
    [switch]$SoloHerramientas,         # lo usa ACTUALIZAR: solo pone al día PHP, Caddy, restic y cloudflared
    # Solo con -Restaurar y -NoPreguntar (si no, se preguntan en pantalla):
    [ValidateSet('usb', 'r2', '')][string]$Origen = '',
    [string]$UsbRuta,
    [string]$R2Cuenta,
    [string]$R2Bucket,
    [string]$R2Endpoint,
    [string]$R2AccessKey,
    [string]$R2SecretKey,
    [string]$Clave
)
. (Join-Path $PSScriptRoot 'comun.ps1')
. (Join-Path $PSScriptRoot 'copias.ps1')
Iniciar-Entorno -Raiz $Raiz -HerramientasDelSistema:$HerramientasDelSistema
$preguntar = -not $NoPreguntar
$activado = $false   # licencia activada en línea durante esta instalación
if (-not $TokenTunel) { $TokenTunel = $env:UNDREOCOL_TOKEN_TUNEL }   # por entorno: no queda en la línea de comandos
function Preguntar([string]$texto, [string]$defecto = '') {
    if (-not $preguntar) { return $defecto }
    $r = Read-Host $(if ($defecto) { "$texto [$defecto]" } else { $texto })
    if ([string]::IsNullOrWhiteSpace($r)) { return $defecto }
    return $r.Trim()
}
function Confirmar([string]$texto, [bool]$defecto = $true) {
    if (-not $preguntar) { return $defecto }
    $d = if ($defecto) { 'S/n' } else { 's/N' }
    $r = Read-Host "$texto ($d)"
    if ([string]::IsNullOrWhiteSpace($r)) { return $defecto }
    return ($r.Trim().ToLower() -in @('s', 'si', 'sí', 'y', 'yes'))
}

try {
    Titulo 'Instalación de UndreoCol'
    if ($script:EsWindows) {
        if (-not (Es-Administrador)) { throw 'Falta permiso de administrador. Cierre esta ventana, haga clic derecho en INSTALAR.bat y elija "Ejecutar como administrador".' }
        if ([Environment]::OSVersion.Version.Major -lt 10) { throw 'UndreoCol necesita Windows 10 u 11.' }
        if (-not [Environment]::Is64BitOperatingSystem) { throw 'UndreoCol necesita Windows de 64 bits.' }
        $ramGb = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB, 1)
        if ($ramGb -lt 3.5) { Log "Aviso: este PC tiene $ramGb GB de memoria; se recomiendan 4 GB o más. Puede ir lento." }
        $unidad = (Split-Path -Qualifier $Raiz).TrimEnd(':')
        $libreGb = [math]::Round((Get-PSDrive $unidad).Free / 1GB, 1)
        if ($libreGb -lt 5) { throw "Hay solo $libreGb GB libres en $unidad`: se necesitan al menos 5 GB." }
    }
    # Túnel de Cloudflare (opcional): se revisa ANTES de tocar nada, para no instalar a medias por un dato mal pegado.
    if ($TokenTunel -and -not $SoloHerramientas) {
        $TokenTunel = Validar-TokenTunel $TokenTunel
        if (-not $TokenTunel) { throw 'El token del túnel no tiene el formato correcto (es el texto largo que entrega tunel_acueducto.py). Cópielo completo o déjelo vacío.' }
        if ($UrlPublica -and -not (Validar-UrlPublica $UrlPublica)) { throw "La dirección pública «$UrlPublica» no es válida: debe ser como https://limonar.undreocol.com." }
    }
    $marcaCompleta = Join-Path $script:Config 'instalacion-completa.txt'
    # Reinstalación: se desinstaló conservando los datos (desinstalar.ps1) y ahora se instala
    # de nuevo. Se reutilizan la base, las fotos, la licencia, la dirección y el .env guardado.
    $envConservado = Join-Path $script:Config 'env.conservado'
    $reinstalar = (Test-Path $marcaCompleta) -and (Test-Path $envConservado) -and -not (Test-Path (Join-Path $script:Be 'artisan')) -and -not $Restaurar -and -not $SoloHerramientas
    if ($reinstalar) { Log '  Se encontraron datos de una instalación anterior: se reinstala el programa y se conservan.' }
    if ((Test-Path $marcaCompleta) -and -not $Restaurar -and -not $SoloHerramientas -and -not $reinstalar) {
        throw "UndreoCol ya está instalado en $Raiz. Para instalar una versión nueva use ACTUALIZAR.bat. No se borra nada."
    }
    if ((Test-Path $script:DbRuta) -and -not (Test-Path $marcaCompleta) -and -not $Restaurar -and -not $SoloHerramientas) {
        # Una instalación anterior se cortó a medias: esa base nunca tuvo datos reales.
        Move-Item $script:DbRuta ($script:DbRuta + '.incompleta-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
    }
    $codigoPaquete = Join-Path $script:Paquete 'app'
    if (-not $SoloHerramientas -and -not (Test-Path (Join-Path $codigoPaquete 'be/artisan'))) { throw "Este paquete está incompleto: falta la carpeta app (se esperaba $codigoPaquete)." }
    New-Item -ItemType Directory -Path $Raiz -Force | Out-Null

    # ---------------- 1. Herramientas ----------------
    Titulo 'Paso 1 de 7 · Programas necesarios (PHP, Caddy, restic, cloudflared)'
    function Descargar-Verificado {
        param([string]$Nombre, [string[]]$Urls, [string]$Sha256)
        $local = Join-Path $script:Paquete "descargas/$Nombre"
        if (-not (Test-Path $local)) {
            $descargas = Join-Path $script:Raiz 'descargas'
            New-Item -ItemType Directory -Path $descargas -Force | Out-Null
            $local = Join-Path $descargas $Nombre
            [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
            $ok = $false
            foreach ($u in $Urls) {
                try { Log "  Descargando $u"; Invoke-WebRequest -UseBasicParsing -Uri $u -OutFile $local; $ok = $true; break }
                catch { Log "  No se pudo ($($_.Exception.Message))" }
            }
            if (-not $ok) { throw "No se pudo descargar $Nombre. Revise la conexión a internet, o copie el archivo a $descargas y repita." }
        }
        $hash = (Get-FileHash -Algorithm SHA256 -Path $local).Hash.ToLower()
        if ($hash -ne $Sha256.ToLower()) {
            throw "El archivo $Nombre NO coincide con la huella esperada (esperada $Sha256, obtenida $hash). Se detuvo la instalación por seguridad."
        }
        Log "  $Nombre verificado (SHA-256 correcto)."
        return $local
    }
    if ($script:HerramientasDelSistema) {
        Log '  (modo de pruebas: se usan php, caddy y restic del sistema; sin cloudflared)'
    } else {
        $v = $script:Versiones
        $marca = { param($carpeta, $version) (Test-Path (Join-Path $carpeta 'version.txt')) -and ((Get-Content (Join-Path $carpeta 'version.txt')).Trim() -eq $version) }

        # Visual C++ (lo exige PHP para Windows). El instalador de Microsoft es seguro de repetir.
        $vc = Join-Path $script:Paquete 'descargas/vc_redist.x64.exe'      # incluido en el instalador .exe
        if (-not (Test-Path $vc)) { $vc = Join-Path $script:Raiz 'descargas/vc_redist.x64.exe' }
        New-Item -ItemType Directory -Path (Join-Path $script:Raiz 'descargas') -Force | Out-Null
        if (-not (Test-Path $vc)) {
            [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
            Log '  Descargando Microsoft Visual C++ (necesario para PHP)...'
            Invoke-WebRequest -UseBasicParsing -Uri $v.VcRedist.Url -OutFile $vc
        }
        $firma = Get-AuthenticodeSignature $vc
        if ($firma.Status -ne 'Valid' -or $firma.SignerCertificate.Subject -notmatch 'Microsoft Corporation') { throw 'El instalador de Visual C++ no tiene la firma de Microsoft. Se detuvo la instalación.' }
        $p = Start-Process -FilePath $vc -ArgumentList '/install', '/quiet', '/norestart' -Wait -PassThru
        if ($p.ExitCode -notin @(0, 1638, 3010)) { throw "Visual C++ no se pudo instalar (código $($p.ExitCode))." }

        # PHP
        $phpDir = Join-Path $script:Herr 'php'
        if (-not (& $marca $phpDir $v.Php.Version)) {
            $zip = Descargar-Verificado -Nombre "php-$($v.Php.Version).zip" -Urls @($v.Php.Url, $v.Php.UrlArchivo) -Sha256 $v.Php.Sha256
            if (Test-Path $phpDir) { Remove-Item $phpDir -Recurse -Force }
            Expand-Archive -Path $zip -DestinationPath $phpDir -Force
            $ini = Get-Content -Raw (Join-Path $phpDir 'php.ini-production')
            $extra = @"

; ---- UndreoCol (agregado por el instalador; lo último escrito manda) ----
extension_dir = "$((Join-Path $phpDir 'ext'))"
extension=curl
extension=fileinfo
extension=gd
extension=mbstring
extension=openssl
extension=pdo_sqlite
extension=sodium
extension=sqlite3
zend_extension=opcache
opcache.enable=1
opcache.enable_cli=0
opcache.memory_consumption=128
opcache.validate_timestamps=1
opcache.revalidate_freq=2
date.timezone = America/Bogota
memory_limit = 256M
upload_max_filesize = 12M
post_max_size = 16M
max_execution_time = 60
expose_php = Off
display_errors = Off
log_errors = On
error_log = "$((Join-Path $script:Logs 'php-errores.log'))"
cgi.force_redirect = 0
"@
            Escribir-Texto (Join-Path $phpDir 'php.ini') ($ini + $extra)
            Set-Content -Path (Join-Path $phpDir 'version.txt') -Value $v.Php.Version
        }
        # Caddy
        $caddyDir = Join-Path $script:Herr 'caddy'
        if (-not (& $marca $caddyDir $v.Caddy.Version)) {
            $zip = Descargar-Verificado -Nombre "caddy-$($v.Caddy.Version).zip" -Urls @($v.Caddy.Url) -Sha256 $v.Caddy.Sha256
            if (Test-Path $caddyDir) { Remove-Item $caddyDir -Recurse -Force }
            Expand-Archive -Path $zip -DestinationPath $caddyDir -Force
            Set-Content -Path (Join-Path $caddyDir 'version.txt') -Value $v.Caddy.Version
        }
        # restic
        $resticDir = Join-Path $script:Herr 'restic'
        if (-not (& $marca $resticDir $v.Restic.Version)) {
            $zip = Descargar-Verificado -Nombre "restic-$($v.Restic.Version).zip" -Urls @($v.Restic.Url) -Sha256 $v.Restic.Sha256
            if (Test-Path $resticDir) { Remove-Item $resticDir -Recurse -Force }
            Expand-Archive -Path $zip -DestinationPath $resticDir -Force
            Get-ChildItem -Path $resticDir -Filter 'restic_*.exe' | ForEach-Object { Move-Item $_.FullName (Join-Path $resticDir 'restic.exe') -Force }
            Set-Content -Path (Join-Path $resticDir 'version.txt') -Value $v.Restic.Version
        }
        # cloudflared (túnel de Cloudflare; Apache-2.0): un solo .exe con huella fija. Siempre queda en el
        # PC (también sin túnel) para poder activarlo después con TUNEL.bat sin internet. Si el servicio
        # ya existe, se detiene para poder reemplazar el programa y se vuelve a iniciar.
        $cfDir = Join-Path $script:Herr 'cloudflared'
        if (-not (& $marca $cfDir $v.Cloudflared.Version)) {
            $cfExe = Descargar-Verificado -Nombre "cloudflared-$($v.Cloudflared.Version).exe" -Urls @($v.Cloudflared.Url) -Sha256 $v.Cloudflared.Sha256
            $habiaServicio = Detener-ServicioTunel
            New-Item -ItemType Directory -Path $cfDir -Force | Out-Null
            Copy-Item $cfExe (Join-Path $cfDir 'cloudflared.exe') -Force
            Set-Content -Path (Join-Path $cfDir 'version.txt') -Value $v.Cloudflared.Version
            if ($habiaServicio) { Start-Service -Name $script:ServicioTunel -ErrorAction SilentlyContinue; Log '  Túnel actualizado y reiniciado.' }
        }
    }
    # Comprobar PHP y sus extensiones
    $php = Ruta-Herramienta 'php'
    $modulos = (Ejecutar -Exe $php -Argumentos @('-m') -Silencioso) -join ' '
    $faltan = @('curl', 'fileinfo', 'gd', 'mbstring', 'openssl', 'PDO', 'pdo_sqlite', 'sqlite3', 'dom', 'xml', 'tokenizer', 'ctype') | Where-Object { $modulos -notmatch "(?im)(^|\s)$_(\s|$)" }
    if ($faltan) { throw "A PHP le faltan extensiones: $($faltan -join ', ')." }
    Log ('  PHP listo: ' + ((Ejecutar -Exe $php -Argumentos @('-r', 'echo PHP_VERSION;') -Silencioso) -join ''))
    $null = Ruta-Herramienta 'caddy'; $null = Ruta-Herramienta 'restic'
    if (-not $script:HerramientasDelSistema) { $null = Ruta-Herramienta 'cloudflared' }

    if ($SoloHerramientas) { exit 0 }

    # ---------------- 2. Código y datos ----------------
    Titulo 'Paso 2 de 7 · Copiando el programa'
    if (Test-Path $script:App) {
        $viejo = Join-Path $Raiz ('app.anterior-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
        Move-Item $script:App $viejo
        Log "  Había una carpeta app: quedó en $viejo"
    }
    New-Item -ItemType Directory -Path $script:App -Force | Out-Null
    if ($script:EsWindows) { $null = & robocopy.exe $codigoPaquete $script:App /E /NFL /NDL /NJH /NJS /NP; if ($LASTEXITCODE -ge 8) { throw "No se pudo copiar el programa (robocopy $LASTEXITCODE)." } }
    else { Copy-Item -Path (Join-Path $codigoPaquete '*') -Destination $script:App -Recurse -Force }
    Copiar-Scripts
    Crear-CarpetasStorage
    Escribir-RutaDatos
    New-Item -ItemType Directory -Path $script:CaddyDatos -Force | Out-Null
    foreach ($d in @('bootstrap/cache')) { New-Item -ItemType Directory -Path (Join-Path $script:Be $d) -Force | Out-Null }
    Log ("  Programa copiado. Los datos (base, fotos, claves) viven aparte en: $($script:Datos)")

    # ---------------- 3. Red ----------------
    Titulo 'Paso 3 de 7 · Dirección de red del PC'
    $det = Detectar-Ip
    if (-not $Ip -and $reinstalar) {
        $previa = Leer-JsonConfig 'instalacion.json'
        if ($previa -and $previa.ip) { $Ip = $previa.ip; Log "  Se conserva la dirección anterior: $Ip" }
    }
    if (-not $Ip) {
        if (-not $det) { throw 'No se pudo detectar la IP de la red. Conecte el PC al router y repita (o use -Ip).' }
        Write-Host "  Este PC tiene la dirección $($det.Ip) en la red '$($det.Nombre)'."
        $Ip = Preguntar '  Dirección IP que usarán los celulares para llegar a este PC' $det.Ip
    }
    if ($script:EsWindows) {
        if ($det -and $det.Dhcp) {
            Write-Host '  IMPORTANTE: la IP es automática (DHCP). Si cambia, los celulares dejan de encontrar el sistema.' -ForegroundColor Yellow
            Write-Host '  Reserve esta IP para este PC en el router (guía, sección 2), o fíjela en Windows.' -ForegroundColor Yellow
            Write-Host '  Además, si la dirección cambia, las lecturas que un celular tenga SIN ENVIAR quedan atadas a la' -ForegroundColor Yellow
            Write-Host '  dirección vieja y no se envían hasta que el PC vuelva a tenerla.' -ForegroundColor Yellow
        }
        foreach ($puerto in @($PuertoHttp, $PuertoHttps)) {
            $uso = Get-NetTCPConnection -LocalPort $puerto -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($uso) { $proc = (Get-Process -Id $uso.OwningProcess -ErrorAction SilentlyContinue).ProcessName; throw "El puerto $puerto ya lo usa otro programa ($proc). Ciérrelo o desinstálelo y repita." }
        }
        # El firewall solo deja pasar la red PRIVADA: la red de la oficina debe estar marcada como Privada.
        if ($det -and $det.Interfaz) {
            $perfil = Get-NetConnectionProfile -InterfaceIndex $det.Interfaz -ErrorAction SilentlyContinue
            if ($perfil -and $perfil.NetworkCategory -ne 'Private') {
                if (Confirmar "  La red '$($perfil.Name)' está marcada como $($perfil.NetworkCategory). ¿Marcarla como Privada (red de la oficina)?") {
                    Set-NetConnectionProfile -InterfaceIndex $det.Interfaz -NetworkCategory Private
                }
            }
        }
        Get-NetFirewallRule -DisplayName 'UndreoCol HTTPS (red privada)' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
        New-NetFirewallRule -DisplayName 'UndreoCol HTTPS (red privada)' -Direction Inbound -Protocol TCP `
            -LocalPort $PuertoHttp, $PuertoHttps -Action Allow -Profile Private | Out-Null
        Log "  Firewall: puertos $PuertoHttp y $PuertoHttps abiertos SOLO para la red privada."
        # El PC debe estar siempre despierto (los lectores sincronizan en cualquier momento de la jornada).
        $null = & powercfg.exe /change standby-timeout-ac 0
        $null = & powercfg.exe /change hibernate-timeout-ac 0
        Log '  Suspensión automática desactivada (con el cargador conectado).'
    }
    Guardar-JsonConfig 'instalacion.json' ([pscustomobject]@{ ip = $Ip; puerto_https = $PuertoHttps; puerto_http = $PuertoHttp; modo_php = $ModoPhp; instalado = (Get-Date).ToString('s') })

    if ($reinstalar) {
        # ---------------- Reinstalar sobre los datos conservados ----------------
        Titulo 'Paso 4 de 7 · Recuperando la configuración y los datos'
        $envApp = Join-Path $script:Be '.env'
        Copy-Item $envConservado $envApp -Force
        Proteger-Archivo $envApp
        Poner-ValorEnv $envApp 'DB_DATABASE' $script:DbRuta
        Asegurar-AjustesBase -ArchivoEnv $envApp
        Actualizar-UrlEnEnv -ArchivoEnv $envApp -Ip $Ip -PuertoHttps $PuertoHttps
        $null = Artisan -Argumentos @('migrate', '--force')
        Optimizar-App
        Titulo 'Paso 5 de 7 · Servidor HTTPS y arranque automático'
        $null = Escribir-Caddyfile -Ip $Ip -PuertoHttps $PuertoHttps -PuertoHttp $PuertoHttp -ModoPhp $ModoPhp
        Registrar-TareaServidor
        $copiasCfg = Leer-JsonConfig 'copias.json'
        if ($copiasCfg) { Registrar-TareaCopia -Horas (Horas-Copia $copiasCfg) }
        Iniciar-Servidor -ModoPhp $ModoPhp
        Remove-Item $envConservado -Force
        Remove-Item (Join-Path $Raiz 'LEAME-DATOS-CONSERVADOS.txt') -Force -ErrorAction SilentlyContinue
        $claveInicial = $null
        Log '  Datos recuperados: la base, las fotos y la licencia son las de antes.'
    } elseif ($Restaurar) {
        # ---------------- Restaurar datos en vez de crear unos nuevos ----------------
        Titulo 'Paso 4 de 7 · Restaurando los datos desde la copia'
        Registrar-TareaServidor
        $params = @{ Raiz = $Raiz; Ip = $Ip; PuertoHttps = $PuertoHttps; PuertoHttp = $PuertoHttp; ModoPhp = $ModoPhp; Forzar = $true }
        if ($HerramientasDelSistema) { $params.HerramientasDelSistema = $true }
        if ($NoPreguntar) { $params.NoPreguntar = $true }
        foreach ($n in @('Origen', 'UsbRuta', 'R2Cuenta', 'R2Bucket', 'R2Endpoint', 'R2AccessKey', 'R2SecretKey', 'Clave')) {
            $valor = (Get-Variable -Name $n -ValueOnly)
            if ($valor) { $params[$n] = $valor }
        }
        & (Join-Path $PSScriptRoot 'restaurar.ps1') @params
        if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) { throw 'La restauración terminó con diferencias. Revise los mensajes de arriba.' }
        $claveInicial = $null
    } else {
        # ---------------- 4. Configuración y base de datos ----------------
        Titulo 'Paso 4 de 7 · Configuración y base de datos'
        $envApp = Join-Path $script:Be '.env'
        if (-not $ClaveAdmin) {
            do { $ClaveAdmin = Clave-Aleatoria -Largo 14 } until (($ClaveAdmin -cmatch '[A-Za-z]') -and ($ClaveAdmin -match '\d'))
        }
        $plantilla = Get-Content -Raw -Path (Join-Path $script:Paquete 'plantillas/env.produccion.plantilla') -Encoding UTF8
        $texto = Reemplazar-Plantilla $plantilla @{
            IP = $Ip; SUFIJO_PUERTO_HTTPS = (Sufijo-Puerto $PuertoHttps); CLAVE_ADMIN = $ClaveAdmin; DB_RUTA = $script:DbRuta
        }
        Escribir-Texto $envApp $texto
        Proteger-Archivo $envApp
        New-Item -ItemType File -Path $script:DbRuta -Force | Out-Null
        $null = Artisan -Argumentos @('key:generate', '--force')
        $null = Artisan -Argumentos @('migrate', '--seed', '--force')
        # La contraseña inicial ya está en la base (con hash): se borra del archivo.
        Poner-ValorEnv $envApp 'INITIAL_ADMIN_PASSWORD' ''
        Asegurar-AjustesBase -ArchivoEnv $envApp
        # Licencia (software propietario). Lo normal: activar este PC en línea con el correo y
        # la contraseña que entrega el proveedor. Opción manual: una clave UNDREOCOL1. Sin
        # ninguna de las dos, el sistema queda en solo consulta y se activa en Ajustes → Licencia.
        if (-not $Correo -and -not $ClaveLicencia) {
            $Correo = Preguntar '  Correo del acueducto que le entregó el proveedor (Enter para activarlo después)' ''
            if ($Correo -and -not $env:UNDREOCOL_CONTRASENA) {
                $segura = Read-Host '  Contraseña' -AsSecureString
                $env:UNDREOCOL_CONTRASENA = [System.Net.NetworkCredential]::new('', $segura).Password
            }
        }
        if ($Correo) {
            $null = Artisan -Argumentos @('undreocol:activar', $Correo.Trim()) -IgnorarError
            if ($script:UltimoCodigo -eq 0) { $activado = $true; Log "  PC activado en línea con la cuenta $($Correo.Trim())." }
            elseif ($ClaveLicencia) { Log '  Sin activación en línea (¿sin internet?): se instala la licencia del kit por el tiempo contratado.' }
            else { Log '  AVISO: no se pudo activar en línea (sin internet o datos equivocados). Actívelo después en Ajustes → Licencia.' }
        }
        if (-not $activado -and $ClaveLicencia) {
            $null = Artisan -Argumentos @('undreocol:licencia', $ClaveLicencia.Trim()) -IgnorarError
            if ($script:UltimoCodigo -ne 0) { Log '  AVISO: la clave de licencia no es válida. Ingrésela después en Ajustes → Licencia.' }
            else { Log '  Licencia instalada.' }
        } elseif (-not $activado) {
            Log '  Sin activar: el sistema quedará en solo consulta hasta activarlo en Ajustes → Licencia.'
        }
        $env:UNDREOCOL_CONTRASENA = $null
        Optimizar-App
        $claveInicial = $ClaveAdmin
        Log '  Base de datos creada y administrador inicial listo.'

        # ---------------- 5. Servidor HTTPS ----------------
        Titulo 'Paso 5 de 7 · Servidor HTTPS y arranque automático'
        $null = Escribir-Caddyfile -Ip $Ip -PuertoHttps $PuertoHttps -PuertoHttp $PuertoHttp -ModoPhp $ModoPhp
        Registrar-TareaServidor
        Iniciar-Servidor -ModoPhp $ModoPhp
        Log '  Servidor iniciado. Esperando que se cree el certificado propio...'
    }

    # ---------------- 6. Certificado raíz ----------------
    Titulo 'Paso 6 de 7 · Certificado de seguridad (HTTPS)'
    if (-not (Esperar-CaRaiz -Segundos 120)) { throw 'El servidor no creó el certificado. Revise datos\logs\servidor.log y datos\logs\caddy.err.log.' }
    $null = Publicar-CaRaiz
    $huella = Huella-CaRaiz
    if ($script:EsWindows) {
        # Para que el navegador de ESTE PC no muestre advertencias.
        $null = & certutil.exe -addstore -f Root (Join-Path $Raiz 'UndreoCol-CA.crt')
        Log '  Certificado instalado en este PC.'
    }
    Log "  Huella SHA-256 del certificado: $huella"

    # ---------------- 7. Comprobación ----------------
    Titulo 'Paso 7 de 7 · Comprobación'
    # (También en las pruebas de Linux: así se prueba Servidor-Probar.)
    $bien = $false
    for ($i = 0; $i -lt 20 -and -not $bien; $i++) { $bien = Servidor-Probar -Ip $Ip -PuertoHttps $PuertoHttps; if (-not $bien) { Start-Sleep -Seconds 3 } }
    if (-not $bien) { throw "El servidor no responde en https://$Ip$(Sufijo-Puerto $PuertoHttps). Revise datos\logs." }
    Log '  El servidor responde por HTTPS en la dirección de los celulares.'

    # Túnel de Cloudflare (solo si el técnico entregó el token). Si falla, la instalación NO se corta:
    # el sistema funciona en la red de la oficina y el túnel se reintenta con TUNEL.bat.
    $tunelListo = $false
    if ($TokenTunel) {
        Titulo 'Túnel de Cloudflare (acceso desde datos móviles)'
        try { Configurar-Tunel -Token $TokenTunel -UrlPublica $UrlPublica -ArchivoEnv (Join-Path $script:Be '.env'); $tunelListo = $true }
        catch { Log "  AVISO: el túnel no quedó instalado ($($_.Exception.Message)). El sistema funciona en la oficina; reintente con TUNEL.bat." }
    }
    elseif ($script:EsWindows) {
        # Lo normal: si el proveedor le dio acceso por internet a este acueducto, el servidor de licencias
        # lo entregó al activar y se instala solo (sin que el técnico pegue nada). Si falla, no corta la instalación.
        try { Sincronizar-Tunel } catch { Log "  AVISO: el túnel no quedó instalado ($($_.Exception.Message)). Se reintenta solo cada 10 minutos." }
    }
    $TokenTunel = $null; $env:UNDREOCOL_TOKEN_TUNEL = $null

    Set-Content -Path $marcaCompleta -Value (Get-Date).ToString('s')
    if ($ArchivoResumen) {
        # Hoja para el encargado (la muestra el instalador .exe al terminar). La contraseña
        # es TEMPORAL: el sistema obliga a cambiarla en el primer ingreso.
        $lineas = @(
            'UndreoCol - datos de acceso', '===========================', '',
            "Dirección (en este PC y en los celulares):  https://$Ip$(Sufijo-Puerto $PuertoHttps)", '')
        if ($claveInicial -and $activado) {
            $lineas += @("Usuario administrador:   $($Correo.Trim().ToLower())",
                'Contraseña:              la que le entregó Mateo Castro con ese correo',
                '(El sistema le pedirá cambiarla al entrar.)', '')
        } elseif ($claveInicial) {
            $lineas += @('Usuario administrador:   admin', "Contraseña temporal:     $claveInicial",
                '(El sistema le pedirá cambiarla al entrar. Después de cambiarla, BORRE este archivo.)',
                'Licencia: actívela en Ajustes > Licencia con el correo y la contraseña del acueducto.', '')
        }
        if ($tunelListo -and $UrlPublica) { $lineas += @("Dirección desde internet (datos móviles):  $(Validar-UrlPublica $UrlPublica)", '') }
        $lineas += @(
            "Certificado para los celulares:  http://$Ip$(if ($PuertoHttp -ne 80) { ":$PuertoHttp" })/ca.crt",
            "Huella del certificado:  $huella", '',
            'Siguiente paso: configure las copias de seguridad (menú Inicio > UndreoCol > Configurar copias de seguridad).',
            "Guía completa: $(Join-Path $Raiz 'docs\INSTALACION-WINDOWS.md')")
        [System.IO.File]::WriteAllText($ArchivoResumen, (($lineas -join "`r`n") + "`r`n"), (New-Object System.Text.UTF8Encoding($true)))
    }
    if (Test-Path (Join-Path $script:Paquete 'VERSION.txt')) { Copy-Item (Join-Path $script:Paquete 'VERSION.txt') (Join-Path $Raiz 'VERSION.txt') -Force }
    Titulo 'LISTO'
    Write-Host "  Dirección para los celulares y este PC:  https://$Ip$(Sufijo-Puerto $PuertoHttps)" -ForegroundColor Green
    if ($claveInicial -and $activado) {
        Write-Host ''
        Write-Host "  Entre con el correo $($Correo.Trim().ToLower()) y la contraseña que le entregó Mateo Castro." -ForegroundColor Yellow
        Write-Host '  El sistema pedirá cambiarla al ingresar.' -ForegroundColor Yellow
    } elseif ($claveInicial) {
        Write-Host ''
        Write-Host '  Usuario administrador:  admin' -ForegroundColor Yellow
        Write-Host "  Contraseña temporal:    $claveInicial" -ForegroundColor Yellow
        Write-Host '  ANÓTELA AHORA: no se vuelve a mostrar. El sistema pedirá cambiarla al ingresar.' -ForegroundColor Yellow
    }
    Write-Host ''
    Write-Host "  Para cada celular: abra  http://$Ip$(if ($PuertoHttp -ne 80) { ":$PuertoHttp" })/ca.crt  e instale el certificado (guía, sección 'Celulares')."
    Write-Host "  Huella del certificado (compárela al instalarlo): $huella"
    if (-not $SinCopias -and -not $Restaurar -and -not $reinstalar) {
        Write-Host ''
        if (Confirmar '¿Configurar ahora las copias de seguridad (USB y Cloudflare R2)?') {
            $p2 = @{ Raiz = $Raiz }
            if ($HerramientasDelSistema) { $p2.HerramientasDelSistema = $true }
            & (Join-Path $PSScriptRoot 'configurar-copias.ps1') @p2
        } else {
            Write-Host '  RECUERDE: sin copias no hay respaldo. Ejecute CONFIGURAR-COPIAS.bat pronto.' -ForegroundColor Yellow
        }
    }
    exit 0
} catch {
    Log "ERROR: $($_.Exception.Message)"
    Write-Host ''
    Write-Host 'La instalación se detuvo. Nada se perdió: puede volver a ejecutar INSTALAR.bat.' -ForegroundColor Red
    Write-Host "Registro: $($script:Logs)\instalacion.log" -ForegroundColor Red
    exit 1
}
