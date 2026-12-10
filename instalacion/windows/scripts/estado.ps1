# Revisión rápida de salud: ¿funciona el servidor? ¿están al día las copias?
[CmdletBinding()]
param([string]$Raiz = 'C:\UndreoCol', [switch]$HerramientasDelSistema)
. (Join-Path $PSScriptRoot 'comun.ps1')
. (Join-Path $PSScriptRoot 'copias.ps1')
Iniciar-Entorno -Raiz $Raiz -HerramientasDelSistema:$HerramientasDelSistema
function Linea([string]$estado, [string]$texto) {
    $color = switch ($estado) { 'OK' { 'Green' } 'AVISO' { 'Yellow' } default { 'Red' } }
    Write-Host ('  [{0,-5}] {1}' -f $estado, $texto) -ForegroundColor $color
}
Titulo 'Estado de UndreoCol'
$inst = Leer-JsonConfig 'instalacion.json'
if (-not $inst) { Linea 'MAL' 'UndreoCol no está instalado en este PC.'; exit 1 }
$ver = if (Test-Path (Join-Path $Raiz 'VERSION.txt')) { Get-Content (Join-Path $Raiz 'VERSION.txt') | Select-Object -First 1 } else { 'desconocida' }
Linea 'OK' "Versión $ver · dirección https://$($inst.ip)$(Sufijo-Puerto ([int]$inst.puerto_https))"

# Servidor
if ($script:EsWindows) {
    $t = Get-ScheduledTask -TaskName $script:TareaServidor -ErrorAction SilentlyContinue
    if ($t -and $t.State -eq 'Running') { Linea 'OK' 'El servidor está corriendo.' } else { Linea 'MAL' 'El servidor NO está corriendo (tarea "UndreoCol - Servidor"). Pruebe reiniciar el PC.' }
    if (Servidor-Probar -Ip $inst.ip -PuertoHttps ([int]$inst.puerto_https)) { Linea 'OK' 'Responde por HTTPS.' } else { Linea 'MAL' 'No responde por HTTPS.' }
    $det = Detectar-Ip
    if ($det -and $det.Ip -ne $inst.ip) { Linea 'MAL' "La IP de este PC es $($det.Ip) pero el sistema usa $($inst.ip). Lo mejor: reserve $($inst.ip) en el router y reinicie (guía, sección 9). CAMBIAR-IP.bat solo si eso no es posible." }
    else { Linea 'OK' 'La IP del PC coincide con la configurada.' }
    $unidad = (Split-Path -Qualifier $Raiz).TrimEnd(':')
    $libre = [math]::Round((Get-PSDrive $unidad).Free / 1GB, 1)
    if ($libre -lt 2) { Linea 'MAL' "Quedan solo $libre GB libres." } else { Linea 'OK' "$libre GB libres en el disco." }
}
# Aviso al panel del proveedor («sigo vivo»): lo manda la tarea cada 10 minutos y el propio sistema mientras se usa.
if ($script:EsWindows -and (Test-Path (Join-Path $script:Be 'artisan'))) {
    $lat = @(Artisan -Argumentos @('undreocol:latido', '-v') -Silencioso -IgnorarError)
    $textoLat = ($lat | Where-Object { $_.Trim() }) -join ' '
    if ($textoLat -like 'Latido enviado*') { Linea 'OK' 'El panel del proveedor recibe el aviso de que este PC está en línea.' }
    elseif ($textoLat) { Linea 'AVISO' "No se pudo avisar al panel del proveedor: $textoLat" }
}
# Túnel de Cloudflare (solo si este acueducto lo tiene)
if ($script:EsWindows) {
    $svcT = Servicio-Tunel
    if ($svcT) {
        if ($svcT.Status -eq 'Running') { Linea 'OK' 'Túnel de Cloudflare en marcha (acceso desde datos móviles).' } else { Linea 'MAL' "El túnel de Cloudflare NO está corriendo (servicio $($script:ServicioTunel)). Reinicie el PC o ejecute TUNEL.bat." }
    }
}
# Certificado
$ca = Ruta-CaRaiz
if (Test-Path $ca) {
    $c = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2 $ca
    $dias = [int]($c.NotAfter - (Get-Date)).TotalDays
    if ($dias -lt 90) { Linea 'AVISO' "El certificado raíz vence en $dias días." } else { Linea 'OK' "Certificado raíz válido ($dias días)." }
} else { Linea 'MAL' 'Todavía no existe el certificado raíz.' }
# Datos
if (Test-Path $script:DbRuta) { Linea 'OK' ('Base de datos: {0:N1} MB.' -f ((Get-Item $script:DbRuta).Length / 1MB)) } else { Linea 'MAL' 'No existe la base de datos.' }
# Copias
$cfg = Leer-JsonConfig 'copias.json'
if (-not $cfg) { Linea 'MAL' 'Las copias NO están configuradas (CONFIGURAR-COPIAS.bat).' }
else {
    $estado = Leer-EstadoCopias
    foreach ($d in (Obtener-Destinos $cfg)) {
        $e = $null; if ($estado.PSObject.Properties[$d.Nombre]) { $e = $estado.($d.Nombre) }
        if (-not $e -or -not $e.ultimo_ok) { Linea 'MAL' "Copia a $($d.Nombre): nunca se ha hecho."; continue }
        $h = [int]((Get-Date) - [datetime]$e.ultimo_ok).TotalHours
        $txt = "Copia a $($d.Nombre): hace $h horas ($(([datetime]$e.ultimo_ok).ToString('yyyy-MM-dd HH:mm')))"
        if ($h -gt 36) { Linea 'MAL' "$txt. $($e.mensaje)" } elseif (-not $e.ok) { Linea 'AVISO' "$txt; el último intento falló: $($e.mensaje)" } else { Linea 'OK' $txt }
        if ($d.Nombre -eq 'usb' -and -not $d.Disponible) { Linea 'AVISO' $d.Motivo }
    }
}
Write-Host ''
