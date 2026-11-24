# Kit del técnico de UndreoCol: revisiones y reparaciones.
# Se carga con «.» desde kit.ps1, DESPUÉS de cargar comun.ps1 y copias.ps1 del sistema
# instalado (C:\UndreoCol\scripts), así reutiliza las funciones ya probadas del instalador.
# Compatible con Windows PowerShell 5.1 (sin ??, sin operador ternario).

$script:LicenciaServidor = 'https://undreocol-licencias.undreocol-servidor-licencias.workers.dev'

function Nueva-Revision {
    param([string]$Nombre, [ValidateSet('OK', 'AVISO', 'MAL', 'NA')][string]$Estado, [string]$Detalle,
          [scriptblock]$Reparar = $null, [string]$ComoRepara = '')
    [pscustomobject]@{ Nombre = $Nombre; Estado = $Estado; Detalle = $Detalle; Reparar = $Reparar; ComoRepara = $ComoRepara }
}

function Mostrar-Revisiones {
    param($Revisiones)
    foreach ($r in $Revisiones) {
        $color = @{ OK = 'Green'; AVISO = 'Yellow'; MAL = 'Red'; NA = 'DarkGray' }[$r.Estado]
        $marca = @{ OK = ' OK  '; AVISO = 'AVISO'; MAL = ' MAL '; NA = ' --  ' }[$r.Estado]
        Write-Host ("  [{0}] " -f $marca) -ForegroundColor $color -NoNewline
        Write-Host ("{0}: {1}" -f $r.Nombre, $r.Detalle)
        if ($r.Estado -in @('MAL', 'AVISO') -and $r.ComoRepara) { Write-Host ("          → {0}" -f $r.ComoRepara) -ForegroundColor DarkCyan }
    }
}

function Leer-Salida-Artisan {
    # Ejecuta un comando artisan y devuelve sus líneas (sin lanzar error).
    param([string[]]$Argumentos)
    try { return @(Artisan -Argumentos $Argumentos -Silencioso -IgnorarError -Archivo 'kit.log') } catch { return @() }
}

function Valor-De {
    # «estado      vigente» → «vigente»
    param($Lineas, [string]$Clave)
    $l = $Lineas | Where-Object { $_ -match ('^\s*' + [regex]::Escape($Clave) + '\s+') } | Select-Object -First 1
    if ($l) { return ($l -replace ('^\s*' + [regex]::Escape($Clave) + '\s+'), '').Trim() }
    return ''
}

function Hora-De-Internet {
    # Hora real según un servidor de internet (cabecera Date). $null si no hay internet.
    try {
        if ($PSVersionTable.PSVersion.Major -ge 6) { $r = Invoke-WebRequest -UseBasicParsing -Method Head -Uri "$script:LicenciaServidor/api/salud" -TimeoutSec 8 }
        else { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; $r = Invoke-WebRequest -UseBasicParsing -Method Head -Uri "$script:LicenciaServidor/api/salud" -TimeoutSec 8 }
        $d = $r.Headers['Date']; if ($d -is [array]) { $d = $d[0] }
        if ($d) { return [datetime]::Parse($d).ToUniversalTime() }
    } catch { }
    return $null
}

function Esperar-Servidor {
    param($Inst, [int]$Segundos = 90)
    for ($i = 0; $i -lt $Segundos; $i += 3) {
        if (Servidor-Probar -Ip $Inst.ip -PuertoHttps ([int]$Inst.puerto_https)) { return $true }
        Start-Sleep -Seconds 3
    }
    return $false
}

function Ejecutar-Script-Sistema {
    # Ejecuta un script del sistema instalado en un proceso aparte (como lo hacen los .bat).
    param([string]$Nombre, [string[]]$Argumentos = @())
    $ps = (Get-Process -Id $PID).Path
    $todo = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $script:Raiz "scripts/$Nombre"), '-Raiz', $script:Raiz) + $Argumentos
    if ($script:HerramientasDelSistema) { $todo += '-HerramientasDelSistema' }
    $p = Start-Process -FilePath $ps -ArgumentList ($todo | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } }) -Wait -PassThru -NoNewWindow
    return $p.ExitCode
}

# ----------------------------------------------------------------- sistema instalado

function Revisar-Sistema {
    $res = @()
    $inst = Leer-JsonConfig 'instalacion.json'
    $completa = (Test-Path (Join-Path $script:Config 'instalacion-completa.txt')) -and (Test-Path (Join-Path $script:Be 'artisan'))
    if (-not $completa -or -not $inst) {
        return @(Nueva-Revision 'Instalación' 'MAL' "UndreoCol no está instalado (o la instalación no terminó) en $($script:Raiz)." -ComoRepara 'Use «Instalar UndreoCol» del kit.')
    }
    $version = if (Test-Path (Join-Path $script:Raiz 'VERSION.txt')) { (Get-Content (Join-Path $script:Raiz 'VERSION.txt') | Select-Object -First 1) } else { 'desconocida' }
    $res += Nueva-Revision 'Instalación' 'OK' "versión $version en $($script:Raiz)"
    $modo = if ($inst.modo_php) { $inst.modo_php } else { 'fastcgi' }

    # Servidor
    if (Servidor-Probar -Ip $inst.ip -PuertoHttps ([int]$inst.puerto_https)) {
        $res += Nueva-Revision 'Servidor' 'OK' "responde en https://$($inst.ip)$(Sufijo-Puerto ([int]$inst.puerto_https))"
    } else {
        $res += Nueva-Revision 'Servidor' 'MAL' 'no responde (los celulares y el navegador no pueden entrar).' -ComoRepara 'Reiniciar el servidor.' -Reparar {
            Registrar-TareaServidor
            Detener-Servidor
            Iniciar-Servidor -ModoPhp $modo
            if (-not (Esperar-Servidor $inst)) { throw 'El servidor sigue sin responder. Revise datos\logs\servidor.log y caddy.err.log (use «Recoger diagnóstico»).' }
        }.GetNewClosure()
    }

    # Dirección de red
    $det = Detectar-Ip
    if (-not $det) { $res += Nueva-Revision 'Red' 'MAL' 'el PC no está conectado a la red de la oficina.' -ComoRepara 'Conecte el cable o el Wi-Fi del router de la oficina.' }
    elseif ($det.Ip -ne $inst.ip) {
        $nueva = $det.Ip
        $res += Nueva-Revision 'Dirección del PC' 'MAL' "cambió: el sistema usa $($inst.ip) y el PC ahora tiene $nueva. Los celulares no encuentran el sistema." -ComoRepara "Pasar el sistema a $nueva (y reservar esa IP en el router)." -Reparar {
            $c = Ejecutar-Script-Sistema 'cambiar-ip.ps1' @('-Ip', $nueva, '-NoPreguntar')
            if ($c -ne 0) { throw 'No se pudo cambiar la dirección. Revise datos\logs.' }
        }.GetNewClosure()
    } else {
        $txt = "$($det.Ip)"
        if ($det.Dhcp -and $script:EsWindows) { $res += Nueva-Revision 'Dirección del PC' 'AVISO' "$txt es automática (DHCP): si el router la cambia, los celulares dejan de encontrar el sistema." -ComoRepara 'Reserve esta IP para el PC en el router (guía, sección 2).' }
        else { $res += Nueva-Revision 'Dirección del PC' 'OK' $txt }
    }

    if ($script:EsWindows) {
        # Tareas programadas
        $faltan = @($script:TareaServidor, $script:TareaActualizacion) | Where-Object { -not (Get-ScheduledTask -TaskName $_ -ErrorAction SilentlyContinue) }
        $copiasCfg = Leer-JsonConfig 'copias.json'
        if ($copiasCfg -and -not (Get-ScheduledTask -TaskName $script:TareaCopia -ErrorAction SilentlyContinue)) { $faltan += $script:TareaCopia }
        if ($faltan) {
            $res += Nueva-Revision 'Tareas programadas' 'MAL' ('faltan: ' + ($faltan -join ', ')) -ComoRepara 'Volver a registrarlas.' -Reparar {
                Registrar-TareaServidor
                $c = Leer-JsonConfig 'copias.json'
                if ($c) { Registrar-TareaCopia -Horas (Horas-Copia $c) }
            }
        } else { $res += Nueva-Revision 'Tareas programadas' 'OK' 'servidor, copias y actualizaciones' }

        # Firewall
        $puertos = @([int]$inst.puerto_http, [int]$inst.puerto_https)
        if (-not (Get-NetFirewallRule -DisplayName 'UndreoCol HTTPS (red privada)' -ErrorAction SilentlyContinue)) {
            $res += Nueva-Revision 'Firewall' 'MAL' 'falta la regla que deja entrar a los celulares.' -ComoRepara 'Crear la regla (solo red privada).' -Reparar {
                New-NetFirewallRule -DisplayName 'UndreoCol HTTPS (red privada)' -Direction Inbound -Protocol TCP -LocalPort $puertos -Action Allow -Profile Private | Out-Null
            }.GetNewClosure()
        } else { $res += Nueva-Revision 'Firewall' 'OK' "puertos $($puertos -join ' y ') abiertos solo en la red privada" }

        # Red privada
        if ($det -and $det.Interfaz) {
            $perfil = Get-NetConnectionProfile -InterfaceIndex $det.Interfaz -ErrorAction SilentlyContinue
            if ($perfil -and $perfil.NetworkCategory -ne 'Private') {
                $idx = $det.Interfaz
                $res += Nueva-Revision 'Tipo de red' 'MAL' "la red «$($perfil.Name)» está como $($perfil.NetworkCategory): el firewall bloquea a los celulares." -ComoRepara 'Marcarla como Privada (red de la oficina).' -Reparar {
                    Set-NetConnectionProfile -InterfaceIndex $idx -NetworkCategory Private
                }.GetNewClosure()
            } elseif ($perfil) { $res += Nueva-Revision 'Tipo de red' 'OK' "«$($perfil.Name)» es Privada" }
        }

        # Suspensión
        $res += Nueva-Revision 'Suspensión' 'OK' 'se vuelve a desactivar por si Windows la reactivó' -Reparar {
            $null = & powercfg.exe /change standby-timeout-ac 0
            $null = & powercfg.exe /change hibernate-timeout-ac 0
        } -ComoRepara 'Desactivar la suspensión con el cargador conectado.'
    } else {
        $res += Nueva-Revision 'Tareas, firewall y red' 'NA' 'solo se revisan en Windows'
    }

    # Fecha y hora
    $real = Hora-De-Internet
    if ($null -eq $real) { $res += Nueva-Revision 'Fecha y hora' 'NA' 'sin internet para compararla' }
    else {
        $dif = [math]::Abs(((Get-Date).ToUniversalTime() - $real).TotalMinutes)
        if ($dif -gt 5) {
            $res += Nueva-Revision 'Fecha y hora' 'MAL' ("el reloj del PC está desfasado {0:N0} minutos: falla la licencia y las conexiones seguras." -f $dif) -ComoRepara 'Sincronizar el reloj con internet.' -Reparar {
                if (-not $script:EsWindows) { throw 'Solo en Windows.' }
                Set-Service -Name w32time -StartupType Automatic -ErrorAction SilentlyContinue
                Start-Service -Name w32time -ErrorAction SilentlyContinue
                $null = & w32tm.exe /resync /force
            }
        } else { $res += Nueva-Revision 'Fecha y hora' 'OK' 'correctas' }
    }

    # Espacio en disco
    try {
        $unidad = (Get-Item $script:Raiz).PSDrive
        $libreGb = [math]::Round($unidad.Free / 1GB, 1)
        if ($libreGb -lt 2) { $res += Nueva-Revision 'Espacio en disco' 'MAL' "solo quedan $libreGb GB libres." -ComoRepara 'Libere espacio (descargas, papelera) o cambie de disco.' }
        elseif ($libreGb -lt 5) { $res += Nueva-Revision 'Espacio en disco' 'AVISO' "quedan $libreGb GB libres." -ComoRepara 'Conviene liberar espacio pronto.' }
        else { $res += Nueva-Revision 'Espacio en disco' 'OK' "$libreGb GB libres" }
    } catch { $res += Nueva-Revision 'Espacio en disco' 'NA' 'no se pudo medir' }

    # Licencia
    $lic = Leer-Salida-Artisan @('undreocol:licencia')
    $estadoLic = Valor-De $lic 'estado'
    $vence = Valor-De $lic 'vence'
    switch ($estadoLic) {
        'vigente' { $res += Nueva-Revision 'Licencia' 'OK' "vigente hasta $vence ($(Valor-De $lic 'acueducto'))" }
        { $_ -in @('por_vencer', 'gracia') } { $res += Nueva-Revision 'Licencia' 'AVISO' "$estadoLic (vence $vence)" -ComoRepara 'Renovar en línea o instalar la licencia del kit.' -Reparar { $null = Leer-Salida-Artisan @('undreocol:licencia', '--renovar') } }
        default {
            $txt = if ($estadoLic) { $estadoLic } else { 'desconocido' }
            $res += Nueva-Revision 'Licencia' 'MAL' "${txt}: el sistema está en solo consulta." -ComoRepara 'Use «Activar o cambiar la licencia» del kit.' -Reparar { $null = Leer-Salida-Artisan @('undreocol:licencia', '--renovar') }
        }
    }

    # Copias de seguridad
    $cfg = Leer-JsonConfig 'copias.json'
    if (-not $cfg) { $res += Nueva-Revision 'Copias de seguridad' 'MAL' 'no están configuradas: si el PC se daña, se pierde todo.' -ComoRepara 'Ejecute CONFIGURAR-COPIAS (menú Inicio → UndreoCol).' }
    else {
        $estado = Leer-EstadoCopias
        foreach ($d in (Obtener-Destinos $cfg)) {
            $e = $null; if ($estado.PSObject.Properties[$d.Nombre]) { $e = $estado.($d.Nombre) }
            $nombre = "Copia ($($d.Nombre))"
            if (-not $e -or -not $e.ultimo_ok) {
                $res += Nueva-Revision $nombre 'MAL' 'nunca se ha hecho.' -ComoRepara 'Hacer una copia ahora.' -Reparar { $null = Ejecutar-Script-Sistema 'respaldar.ps1' @('-Motivo', 'kit') }
                continue
            }
            $h = [int]((Get-Date) - [datetime]$e.ultimo_ok).TotalHours
            if ($h -gt 36) { $res += Nueva-Revision $nombre 'MAL' "la última buena fue hace $h horas. $($e.mensaje)" -ComoRepara 'Hacer una copia ahora (revise que la USB esté conectada).' -Reparar { $null = Ejecutar-Script-Sistema 'respaldar.ps1' @('-Motivo', 'kit') } }
            elseif ($d.Nombre -eq 'usb' -and -not $d.Disponible) { $res += Nueva-Revision $nombre 'AVISO' $d.Motivo -ComoRepara 'Conecte la USB de copias (nombre UNDREOCOL).' }
            else { $res += Nueva-Revision $nombre 'OK' "hace $h horas" }
        }
    }

    # Base de datos
    $integridad = ''
    try {
        $php = Ruta-Herramienta 'php'
        $integridad = (& $php -r '$p = new PDO("sqlite:" . $argv[1]); echo $p->query("PRAGMA quick_check")->fetchColumn();' $script:DbRuta 2>&1 | Out-String).Trim()
    } catch { $integridad = $_.Exception.Message }
    if ($integridad -eq 'ok') {
        $ver = Leer-Salida-Artisan @('undreocol:verificar')
        $res += Nueva-Revision 'Base de datos' 'OK' ('íntegra · ' + (($ver | Where-Object { $_ -match '^(suscriptores|lecturas)\s' } | ForEach-Object { ($_ -replace '\s+', ' ').Trim() }) -join ' · '))
    } else {
        $res += Nueva-Revision 'Base de datos' 'MAL' "la revisión encontró problemas: $integridad" -ComoRepara 'NO siga usando el sistema: restaure la última copia (guía, sección 10) y recoja el diagnóstico.'
    }

    # Actualizaciones
    $act = Leer-Salida-Artisan @('undreocol:actualizacion')
    $disp = Valor-De $act 'disponible'
    if ($disp -and $disp -ne '-') {
        $res += Nueva-Revision 'Actualizaciones' 'AVISO' "hay una versión nueva: $disp" -ComoRepara 'Pedir la actualización (se instala en unos minutos, con copia previa).' -Reparar { $null = Leer-Salida-Artisan @('undreocol:actualizacion', '--pedir') }
    } else { $res += Nueva-Revision 'Actualizaciones' 'OK' ('al día (' + (Valor-De $act 'instalada') + ')') }

    # Errores recientes de PHP
    $log = Join-Path $script:Logs 'php-errores.log'
    if ((Test-Path $log) -and (Get-Item $log).LastWriteTime -gt (Get-Date).AddHours(-24)) {
        $n = @(Get-Content $log -Tail 200 | Where-Object { $_ -match 'PHP (Fatal|Parse) error' }).Count
        if ($n -gt 0) { $res += Nueva-Revision 'Errores del programa' 'AVISO' "$n errores graves en las últimas 24 horas" -ComoRepara 'Use «Recoger diagnóstico» y envíelo a soporte.' }
    }
    return $res
}

function Reparar-Revisiones {
    # Aplica las reparaciones de lo que está MAL o en AVISO. Devuelve cuántas fallaron.
    param($Revisiones, [switch]$Todo)
    $fallas = 0
    foreach ($r in $Revisiones) {
        if (-not $r.Reparar) { continue }
        if ($r.Estado -eq 'OK' -and -not $Todo) { continue }
        if ($r.Estado -eq 'NA') { continue }
        Write-Host ("  Reparando: {0} → {1}" -f $r.Nombre, $r.ComoRepara) -ForegroundColor Cyan
        try { & $r.Reparar; Write-Host '    listo' -ForegroundColor Green }
        catch { $fallas++; Write-Host ("    no se pudo: {0}" -f $_.Exception.Message) -ForegroundColor Red }
    }
    return $fallas
}

# ----------------------------------------------------------------- antes de instalar

function Revisar-AntesDeInstalar {
    # No usa nada del sistema (todavía no existe). Solo lee: no crea carpetas ni toca nada.
    param([string]$Raiz)
    $res = @()
    $esWin = ($env:OS -eq 'Windows_NT')
    if ($esWin) {
        if (-not [Environment]::Is64BitOperatingSystem) { $res += Nueva-Revision 'Windows' 'MAL' 'es de 32 bits: UndreoCol necesita Windows de 64 bits.' }
        else {
            $os = Get-CimInstance Win32_OperatingSystem
            if ([int]$os.BuildNumber -lt 17763) { $res += Nueva-Revision 'Windows' 'MAL' "$($os.Caption) (compilación $($os.BuildNumber)) es muy viejo: se necesita Windows 10 versión 1809 o más nuevo." }
            else { $res += Nueva-Revision 'Windows' 'OK' "$($os.Caption), 64 bits" }
            $ram = [math]::Round($os.TotalVisibleMemorySize / 1MB, 1)
            if ($ram -lt 3.5) { $res += Nueva-Revision 'Memoria' 'AVISO' "$ram GB: funciona, pero lento. Se recomiendan 4 GB o más." } else { $res += Nueva-Revision 'Memoria' 'OK' "$ram GB" }
        }
        $disco = Get-PSDrive -Name ($Raiz.Substring(0, 1)) -ErrorAction SilentlyContinue
        if ($disco) {
            $libre = [math]::Round($disco.Free / 1GB, 1)
            if ($libre -lt 5) { $res += Nueva-Revision 'Espacio en disco' 'MAL' "$libre GB libres: se necesitan al menos 5 GB." } else { $res += Nueva-Revision 'Espacio en disco' 'OK' "$libre GB libres" }
        }
        foreach ($p in 80, 443) {
            $uso = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($uso) {
                $proc = (Get-Process -Id $uso.OwningProcess -ErrorAction SilentlyContinue).ProcessName
                if ($proc -in @('caddy', 'php-cgi')) { $res += Nueva-Revision "Puerto $p" 'OK' 'lo usa UndreoCol' }
                else { $res += Nueva-Revision "Puerto $p" 'MAL' "lo ocupa otro programa ($proc): UndreoCol no podría arrancar." -ComoRepara "Cierre o desinstale $proc (por ejemplo Skype viejo, XAMPP o IIS)." }
            } else { $res += Nueva-Revision "Puerto $p" 'OK' 'libre' }
        }
        $ruta = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object RouteMetric | Select-Object -First 1
        if (-not $ruta) { $res += Nueva-Revision 'Red' 'MAL' 'el PC no está conectado a ninguna red.' -ComoRepara 'Conéctelo al router de la oficina (cable o Wi-Fi).' }
        else {
            $dir = Get-NetIPAddress -InterfaceIndex $ruta.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1
            if ($dir.PrefixOrigin -eq 'Dhcp') { $res += Nueva-Revision 'Red' 'AVISO' "dirección $($dir.IPAddress), automática (DHCP)." -ComoRepara 'Después de instalar, reserve esa IP para el PC en el router (guía, sección 2).' }
            else { $res += Nueva-Revision 'Red' 'OK' "dirección fija $($dir.IPAddress)" }
        }
        # Control inteligente de aplicaciones (Windows 11): bloquea programas sin firma.
        $sac = (Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy' -Name VerifiedAndReputablePolicyState -ErrorAction SilentlyContinue).VerifiedAndReputablePolicyState
        if ($sac -eq 1) { $res += Nueva-Revision 'Control inteligente de aplicaciones' 'AVISO' 'está ACTIVO: puede bloquear el instalador (no tiene firma de código).' -ComoRepara 'Configuración → Privacidad y seguridad → Seguridad de Windows → Control de aplicaciones y navegador → Control inteligente de aplicaciones → Desactivado.' }
        $av = @(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct -ErrorAction SilentlyContinue | ForEach-Object { $_.displayName })
        if ($av.Count) { $res += Nueva-Revision 'Antivirus' 'OK' (($av | Select-Object -Unique) -join ', ') }
        if (Test-Path (Join-Path $Raiz 'datos\config\instalacion-completa.txt')) { $res += Nueva-Revision 'UndreoCol' 'AVISO' "ya está instalado en ${Raiz}: «Instalar» lo ACTUALIZA sin perder datos." }
    } else {
        $res += Nueva-Revision 'Windows, puertos y red' 'NA' 'solo se revisan en Windows'
    }
    $real = Hora-De-Internet
    if ($null -eq $real) { $res += Nueva-Revision 'Internet' 'AVISO' 'no hay internet: se puede instalar igual; la licencia se instala desde el kit (carpeta licencias).' }
    else {
        $res += Nueva-Revision 'Internet' 'OK' 'el servidor de licencias responde'
        $dif = [math]::Abs(((Get-Date).ToUniversalTime() - $real).TotalMinutes)
        if ($dif -gt 5) { $res += Nueva-Revision 'Fecha y hora' 'MAL' ("el reloj está desfasado {0:N0} minutos." -f $dif) -ComoRepara 'Corrija la fecha y hora de Windows (Configuración → Hora e idioma → Sincronizar ahora).' }
        else { $res += Nueva-Revision 'Fecha y hora' 'OK' 'correctas' }
    }
    return $res
}

# ----------------------------------------------------------------- licencias del kit

function Leer-LicenciasKit {
    # Archivos *.undreocol de la carpeta licencias del kit, con sus datos (sin verificar
    # la firma: la verifica el sistema al instalarla).
    param([string]$Carpeta)
    $out = @()
    foreach ($f in (Get-ChildItem -Path $Carpeta -Filter '*.undreocol' -File -ErrorAction SilentlyContinue | Sort-Object Name)) {
        $clave = (Get-Content -Raw $f.FullName).Trim()
        $partes = $clave.Split('.')
        if ($partes.Count -ne 3 -or $partes[0] -ne 'UNDREOCOL1') { continue }
        try {
            $b = $partes[1].Replace('-', '+').Replace('_', '/')
            while ($b.Length % 4) { $b += '=' }
            $d = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b)) | ConvertFrom-Json
            $out += [pscustomobject]@{ Archivo = $f.FullName; Clave = $clave; Acueducto = $d.acueducto; Correo = $d.correo; Vence = $d.vence }
        } catch { }
    }
    return $out
}

# ----------------------------------------------------------------- acta y diagnóstico

function Carpeta-Acueducto {
    param([string]$Kit, [string]$Nombre)
    $slug = ($Nombre.Normalize([Text.NormalizationForm]::FormD) -replace '\p{Mn}', '' -replace '[^A-Za-z0-9]+', '-').Trim('-').ToLower()
    if (-not $slug) { $slug = 'acueducto' }
    $c = Join-Path $Kit "acueductos/$slug"
    New-Item -ItemType Directory -Path $c -Force | Out-Null
    return $c
}

function Escribir-Acta {
    # Acta de instalación y entrega (HTML para imprimir). Devuelve la ruta.
    param([string]$Kit, $Revisiones, [string]$Tecnico = 'Mateo Castro')
    $inst = Leer-JsonConfig 'instalacion.json'
    $lic = Leer-Salida-Artisan @('undreocol:licencia')
    $acueducto = Valor-De $lic 'acueducto'; if (-not $acueducto -or $acueducto -eq '-') { $acueducto = 'Acueducto (sin licencia)' }
    $version = if (Test-Path (Join-Path $script:Raiz 'VERSION.txt')) { (Get-Content (Join-Path $script:Raiz 'VERSION.txt') | Select-Object -First 1) } else { '-' }
    $huella = try { Huella-CaRaiz } catch { '-' }
    $dir = if ($inst) { "https://$($inst.ip)$(Sufijo-Puerto ([int]$inst.puerto_https))" } else { '-' }
    $e = { param($t) [System.Net.WebUtility]::HtmlEncode([string]$t) }
    $filas = ($Revisiones | ForEach-Object {
        $clase = @{ OK = 'ok'; AVISO = 'aviso'; MAL = 'mal'; NA = 'na' }[$_.Estado]
        "<tr><td>$(& $e $_.Nombre)</td><td class='$clase'>$($_.Estado)</td><td>$(& $e $_.Detalle)</td></tr>"
    }) -join "`n"
    $malos = @($Revisiones | Where-Object { $_.Estado -eq 'MAL' }).Count
    $conclusion = if ($malos -eq 0) { 'El sistema quedó instalado y funcionando.' } else { "Quedaron $malos puntos por resolver (marcados MAL)." }
    $fecha = Get-Date
    $html = @"
<!doctype html><html lang="es-CO"><head><meta charset="utf-8"><title>Acta de instalación · $(& $e $acueducto)</title>
<style>body{font:14px/1.45 Segoe UI,Arial,sans-serif;color:#17212f;max-width:820px;margin:24px auto;padding:0 16px}
h1{color:#007a55;margin:0}h2{font-size:16px;margin:22px 0 8px}.sub{color:#526173;margin:2px 0 18px}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #cbd5e1;padding:6px 8px;text-align:left;vertical-align:top}
th{background:#f1f5f9}.ok{color:#15803d;font-weight:700}.aviso{color:#b45309;font-weight:700}.mal{color:#b91c1c;font-weight:700}.na{color:#64748b}
.firmas{display:flex;gap:40px;margin-top:60px}.firmas div{flex:1;border-top:1px solid #17212f;padding-top:6px}
@media print{button{display:none}body{margin:0}}</style></head><body>
<button onclick="print()" style="float:right;padding:8px 14px">Imprimir</button>
<h1>UndreoCol</h1><p class="sub">Acta de instalación y entrega del sistema</p>
<table><tr><th>Acueducto</th><td>$(& $e $acueducto)</td></tr>
<tr><th>Fecha</th><td>$($fecha.ToString('dd/MM/yyyy HH:mm'))</td></tr>
<tr><th>Versión instalada</th><td>$(& $e $version)</td></tr>
<tr><th>Licencia</th><td>$(& $e (Valor-De $lic 'estado')) · vence $(& $e (Valor-De $lic 'vence'))</td></tr>
<tr><th>Dirección (PC y celulares)</th><td>$(& $e $dir)</td></tr>
<tr><th>Huella del certificado</th><td style="font-family:monospace;font-size:12px">$(& $e $huella)</td></tr>
<tr><th>Equipo</th><td>$(& $e ([Environment]::MachineName))</td></tr></table>
<h2>Comprobaciones</h2><table><tr><th>Punto</th><th>Estado</th><th>Detalle</th></tr>
$filas</table>
<p><b>Conclusión:</b> $(& $e $conclusion)</p>
<p>Se entrega al acueducto: acceso del administrador, guía de uso, hoja de claves de las copias de seguridad (a completar y guardar bajo llave) y la guía para conectar los celulares.</p>
<div class="firmas"><div>Instaló: $(& $e $Tecnico)<br><small>Proveedor de UndreoCol</small></div><div>Recibe: ______________________<br><small>Representante del acueducto · C.C.</small></div></div>
</body></html>
"@
    $carpeta = Carpeta-Acueducto $Kit $acueducto
    $ruta = Join-Path $carpeta ('acta-' + $fecha.ToString('yyyyMMdd-HHmm') + '.html')
    [IO.File]::WriteAllText($ruta, $html, (New-Object Text.UTF8Encoding($true)))
    return $ruta
}

function Recoger-Diagnostico {
    # Copia a la USB, SIN secretos (.env, claves de copias), lo necesario para soporte. Devuelve el .zip.
    param([string]$Kit)
    $lic = Leer-Salida-Artisan @('undreocol:licencia')
    $nombre = Valor-De $lic 'acueducto'; if (-not $nombre -or $nombre -eq '-') { $nombre = "pc-" + [Environment]::MachineName }
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ('undreocol-diag-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path "$tmp/logs" -Force | Out-Null
    foreach ($f in (Get-ChildItem $script:Logs -File -ErrorAction SilentlyContinue)) {
        # Solo el final de cada registro (los más recientes), máximo 2 MB.
        $dest = Join-Path "$tmp/logs" $f.Name
        if ($f.Length -gt 2MB) { Get-Content $f.FullName -Tail 20000 | Set-Content $dest } else { Copy-Item $f.FullName $dest }
    }
    $info = @()
    $info += "Fecha: $(Get-Date -Format s) · Equipo: $([Environment]::MachineName)"
    $info += "Versión: $(Get-Content (Join-Path $script:Raiz 'VERSION.txt') -ErrorAction SilentlyContinue)"
    $info += '--- licencia'; $info += $lic
    $info += '--- actualizaciones'; $info += Leer-Salida-Artisan @('undreocol:actualizacion')
    $info += '--- datos'; $info += Leer-Salida-Artisan @('undreocol:verificar')
    $info += '--- revisiones'
    foreach ($r in (Revisar-Sistema)) { $info += ("[{0}] {1}: {2}" -f $r.Estado, $r.Nombre, $r.Detalle) }
    foreach ($c in 'instalacion.json', 'copias.json', 'estado-copias.json') {
        $p = Join-Path $script:Config $c
        if (Test-Path $p) { $info += "--- $c"; $info += Get-Content $p }   # sin llaves: estas viven en r2.env y restic.clave
    }
    if ($script:EsWindows) {
        $info += '--- tareas'
        $info += (Get-ScheduledTask -TaskName 'UndreoCol*' -ErrorAction SilentlyContinue | ForEach-Object { "$($_.TaskName): $($_.State)" })
        $info += '--- red'; $info += (& ipconfig.exe /all)
        $info += '--- puertos'; $info += (Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -in 80, 443 } | ForEach-Object { "$($_.LocalPort) → $((Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).ProcessName)" })
    }
    [IO.File]::WriteAllLines((Join-Path $tmp 'diagnostico.txt'), [string[]]$info, (New-Object Text.UTF8Encoding($true)))
    $destino = Join-Path (Carpeta-Acueducto $Kit $nombre) ('diagnostico-' + (Get-Date -Format 'yyyyMMdd-HHmm') + '.zip')
    Compress-Archive -Path (Join-Path $tmp '*') -DestinationPath $destino -Force
    Remove-Item $tmp -Recurse -Force
    return $destino
}
