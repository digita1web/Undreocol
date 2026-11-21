# Cambia la IP con la que se sirve UndreoCol (por ejemplo, si cambió el router).
# El certificado raíz NO cambia: los celulares no necesitan reinstalarlo, solo
# abrir la dirección nueva.
[CmdletBinding()]
param([string]$Raiz = 'C:\UndreoCol', [switch]$HerramientasDelSistema, [string]$Ip, [switch]$NoPreguntar,
      [ValidateSet('fastcgi', 'http')][string]$ModoPhp = 'fastcgi')
. (Join-Path $PSScriptRoot 'comun.ps1')
Iniciar-Entorno -Raiz $Raiz -HerramientasDelSistema:$HerramientasDelSistema
if (-not (Es-Administrador)) { throw 'Ejecute este programa como administrador.' }
$inst = Leer-JsonConfig 'instalacion.json'
if (-not $inst) { throw 'UndreoCol no está instalado.' }
if (-not $Ip) {
    $det = Detectar-Ip
    $sug = if ($det) { $det.Ip } else { $inst.ip }
    Write-Host "IP configurada: $($inst.ip) · IP actual del PC: $sug"
    if ($NoPreguntar) { $Ip = $sug } else { $r = Read-Host "IP nueva [$sug]"; $Ip = if ($r.Trim()) { $r.Trim() } else { $sug } }
}
if ($Ip -ne $inst.ip) {
    # Cada dirección es un "sitio" distinto para el celular: lo que tenga sin enviar se
    # queda guardado bajo la dirección vieja (trampa T33).
    Write-Host ''
    Write-Host "  ATENCIÓN: al pasar de $($inst.ip) a $Ip, las lecturas que algún celular tenga" -ForegroundColor Yellow
    Write-Host '  SIN ENVIAR no se podrán enviar a la dirección nueva (quedan guardadas en el celular).' -ForegroundColor Yellow
    Write-Host "  Lo mejor es que el PC VUELVA a tener $($inst.ip): reserve esa dirección en el router" -ForegroundColor Yellow
    Write-Host '  (guía, sección 2) y reinicie el PC; así no hay que cambiar nada aquí.' -ForegroundColor Yellow
    Write-Host '  Si de todos modos cambia: antes, que cada lector abra la app y vea "Al día" en Sincronización.' -ForegroundColor Yellow
    if (-not $NoPreguntar) {
        $r = Read-Host '  ¿Todos los celulares están "Al día" y quiere cambiar la dirección? (s/N)'
        if ($r.Trim().ToLower() -notin @('s', 'si', 'sí')) { Write-Host 'No se cambió nada.'; exit 0 }
    }
}
Detener-Servidor
Guardar-JsonConfig 'instalacion.json' ([pscustomobject]@{ ip = $Ip; puerto_https = $inst.puerto_https; puerto_http = $inst.puerto_http; modo_php = $inst.modo_php; instalado = $inst.instalado; ip_cambiada = (Get-Date).ToString('s') })
Actualizar-UrlEnEnv -ArchivoEnv (Join-Path $script:Be '.env') -Ip $Ip -PuertoHttps ([int]$inst.puerto_https)
$modo = if ($inst.modo_php) { $inst.modo_php } else { $ModoPhp }
$null = Escribir-Caddyfile -Ip $Ip -PuertoHttps ([int]$inst.puerto_https) -PuertoHttp ([int]$inst.puerto_http) -ModoPhp $modo
Optimizar-App
Iniciar-Servidor -ModoPhp $modo
Write-Host "Listo. Nueva dirección: https://$Ip$(Sufijo-Puerto ([int]$inst.puerto_https))" -ForegroundColor Green
Write-Host 'En los celulares: abrir esa dirección y volver a "Agregar a la pantalla de inicio" si ya estaba instalada la app.'
