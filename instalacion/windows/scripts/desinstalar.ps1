# Desinstala UndreoCol (lo llama el desinstalador del .exe, o a mano).
# Por defecto CONSERVA los datos (base, fotos, configuración, claves de copias) en datos\:
# así se puede reinstalar sin perder nada. Con -BorrarDatos los borra también.
[CmdletBinding()]
param(
    [string]$Raiz = 'C:\UndreoCol',
    [switch]$BorrarDatos,
    [switch]$HerramientasDelSistema
)
. (Join-Path $PSScriptRoot 'comun.ps1')
Iniciar-Entorno -Raiz $Raiz -HerramientasDelSistema:$HerramientasDelSistema
if (-not (Es-Administrador)) { throw 'Ejecute la desinstalación como administrador.' }
Titulo 'Desinstalando UndreoCol'

Detener-Servidor
if ($script:EsWindows) {
    foreach ($t in @($script:TareaServidor, $script:TareaCopia, $script:TareaActualizacion)) {
        Unregister-ScheduledTask -TaskName $t -Confirm:$false -ErrorAction SilentlyContinue
    }
    Quitar-ServicioTunel   # el túnel de Cloudflare, si lo había
    Get-NetFirewallRule -DisplayName 'UndreoCol HTTPS (red privada)' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    # El certificado propio que se agregó a este PC.
    $ca = Join-Path $Raiz 'UndreoCol-CA.crt'
    if (Test-Path $ca) {
        $huella = (New-Object System.Security.Cryptography.X509Certificates.X509Certificate2 $ca).Thumbprint
        $null = & certutil.exe -delstore Root $huella 2>&1
    }
    Remove-Item (Join-Path $env:PUBLIC 'Desktop\ALERTA-COPIAS-UNDREOCOL.txt') -Force -ErrorAction SilentlyContinue
}

# La configuración (.env, con la llave de cifrado de la app) vive en app\: se guarda
# dentro de datos\ para que una reinstalación recupere todo (ver instalar.ps1).
$envApp = Join-Path $script:Be '.env'
if ((Test-Path $envApp) -and -not $BorrarDatos) {
    $guardado = Join-Path $script:Config 'env.conservado'
    Copy-Item $envApp $guardado -Force
    Proteger-Archivo $guardado
}

# Programa: todo lo que NO es datos\.
foreach ($n in (Get-ChildItem -Path $Raiz -Force | Where-Object { $_.Name -ne 'datos' })) {
    # El propio script se está ejecutando desde scripts\: el desinstalador lo copia antes a otra carpeta.
    Remove-Item $n.FullName -Recurse -Force -ErrorAction SilentlyContinue
}
if ($BorrarDatos) {
    Remove-Item $script:Datos -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item $Raiz -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host 'UndreoCol y sus datos fueron borrados de este PC.'
} else {
    $nota = Join-Path $Raiz 'LEAME-DATOS-CONSERVADOS.txt'
    [System.IO.File]::WriteAllText($nota, ("Aquí quedaron los datos de UndreoCol (base, fotos y configuración).`r`n" +
        "Si vuelve a instalar UndreoCol en esta misma carpeta, los recupera.`r`n" +
        "No borre esta carpeta si no tiene una copia de seguridad.`r`n"), (New-Object System.Text.UTF8Encoding($true)))
    Write-Host "UndreoCol fue desinstalado. Los datos quedaron en $($script:Datos)."
}
exit 0
