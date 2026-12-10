# Pruebas Pester (Apache-2.0) del túnel de Cloudflare: formato del token y de la dirección, y la lógica de
# Instalar-ServicioTunel con un «cloudflared» falso y las funciones de Windows simuladas (Get-Service,
# Set-ItemProperty, sc.exe…). NO prueba Windows de verdad: eso está en el Anexo A de docs/INSTALACION-WINDOWS.md.
#   pwsh -NoProfile -Command "Invoke-Pester instalacion/pruebas/tunel.Tests.ps1 -Output Detailed"
BeforeAll {
    $script:Scripts = Join-Path $PSScriptRoot '../windows/scripts'
    . (Join-Path $script:Scripts 'comun.ps1')
    $script:Token = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes('{"a":"0123456789abcdef0123456789abcdef","t":"11111111-2222-3333-4444-555555555555","s":"c2VjcmV0by1kZS1wcnVlYmEtbXV5LWxhcmdv"}'))
    # sc.exe no existe en Linux: se define para poder simularlo.
    function global:sc.exe { $global:LlamadasSc += ,($args -join ' ') }
    # Lo mismo con los comandos que solo existen en Windows.
    foreach ($n in 'Get-Service', 'Get-CimInstance', 'Start-Service', 'Stop-Service') { Set-Item "function:global:$n" -Value { } }
}

Describe 'Validar-TokenTunel' {
    It 'acepta un token con la forma real' { Validar-TokenTunel $script:Token | Should -Be $script:Token }
    It 'quita espacios y saltos de línea pegados' { Validar-TokenTunel ("  " + $script:Token.Substring(0, 40) + "`r`n" + $script:Token.Substring(40) + " ") | Should -Be $script:Token }
    It 'rechaza <caso>' -ForEach @(
        @{ caso = 'vacío'; valor = '' }, @{ caso = 'texto corto'; valor = 'abc' },
        @{ caso = 'texto largo que no es Base64 de JSON'; valor = ('A' * 80) },
        @{ caso = 'JSON sin túnel'; valor = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes('{"a":"1234567890123456789012345678901234567890","s":"123456789012345678901234567890"}')) },
        @{ caso = 'con comillas o caracteres raros'; valor = ('"' + $script:Token + '"') }
    ) { Validar-TokenTunel $valor | Should -BeNullOrEmpty }
}

Describe 'Validar-UrlPublica' {
    It 'normaliza mayúsculas y la barra final' { Validar-UrlPublica 'https://Limonar.undreocol.com/' | Should -Be 'https://limonar.undreocol.com' }
    It 'rechaza <u>' -ForEach @(
        @{ u = 'http://a.undreocol.com' }, @{ u = 'https://undreocol.com' }, @{ u = 'https://a.b.undreocol.com' },
        @{ u = 'https://a.undreocol.com:8443' }, @{ u = 'https://a.undreocol.com/x' }, @{ u = 'https://a.undreocol.com.malo.com' },
        @{ u = 'https://evil.com' }, @{ u = 'https://user@a.undreocol.com' }, @{ u = '' }
    ) { Validar-UrlPublica $u | Should -BeNullOrEmpty }
}

Describe 'Instalar-ServicioTunel (simulado)' {
    BeforeEach {
        $script:EsWindows = $true
        $global:LlamadasSc = @()
        $script:Estado = @{ Instalado = $false; Corriendo = $false; Ruta = '' }
        $script:RegistroLog = [System.Collections.Generic.List[string]]::new()
        $script:Cf = Join-Path ([IO.Path]::GetTempPath()) ("cloudflared-falso-" + [guid]::NewGuid().ToString('N') + '.sh')
        Mock Ruta-Herramienta { $script:Cf }
        Mock Log { param($Mensaje) $script:RegistroLog.Add([string]$Mensaje) }
        $script:CuentaGet = 0
        # La primera consulta (antes de instalar) no encuentra el servicio; las siguientes sí.
        Mock Get-Service { $script:CuentaGet++; if ($script:CuentaGet -gt 1) { [pscustomobject]@{ Name = 'Cloudflared'; Status = $(if ($script:Estado.Corriendo) { 'Running' } else { 'Stopped' }) } } }
        Mock Get-CimInstance { [pscustomobject]@{ PathName = $script:Estado.Ruta } }
        Mock Set-ItemProperty { $script:Estado.Ruta = $Value }
        Mock Start-Service { $script:Estado.Corriendo = $true }
        Mock Stop-Service { $script:Estado.Corriendo = $false }
    }
    AfterEach { Remove-Item $script:Cf -Force -ErrorAction SilentlyContinue }

    It 'instala el servicio, fija http2 y sin autoactualización, y no deja el token en el registro' {
        # «cloudflared» falso: el servicio queda con la línea que dejaría el instalador oficial (sin las banderas) y repite el token en su salida.
        Set-Content $script:Cf -Value @"
#!/bin/sh
if [ "`$1" = "service" ] && [ "`$2" = "install" ]; then echo "service installed with token `$3"; exit 0; fi
echo "cloudflared version 2026.12.0"
"@
        chmod +x $script:Cf
        $script:Estado.Ruta = '"X" tunnel run --token ' + $script:Token
        Instalar-ServicioTunel -Token $script:Token
        $script:Estado.Ruta | Should -Match '--no-autoupdate --protocol http2 run --token '
        $script:Estado.Ruta | Should -Match 'tunnel --no-autoupdate'
        $script:Estado.Ruta | Should -BeLike '"*" tunnel *'
        Should -Invoke Set-ItemProperty -Times 1 -Exactly
        $global:LlamadasSc | Should -Contain 'config Cloudflared start= delayed-auto'
        ($global:LlamadasSc -join '|') | Should -Match 'failure Cloudflared reset= 86400 actions= restart/5000/restart/5000/restart/30000'
        Should -Invoke Start-Service -Times 1 -Exactly
        ($script:RegistroLog -join "`n") | Should -Not -Match ([regex]::Escape($script:Token))
        ($script:RegistroLog -join "`n") | Should -Match 'service installed with token \*\*\*'
        ($script:RegistroLog -join "`n") | Should -Match 'http2'
    }

    It 'no toca el servicio si ya trae http2 y sin autoactualización' {
        Set-Content $script:Cf -Value "#!/bin/sh`nexit 0`n"; chmod +x $script:Cf
        $script:Estado.Ruta = '"X" tunnel --no-autoupdate --protocol http2 run --token ' + $script:Token
        Instalar-ServicioTunel -Token $script:Token
        Should -Invoke Set-ItemProperty -Times 0 -Exactly
        Should -Invoke Start-Service -Times 1 -Exactly
    }

    It 'si cloudflared falla, el error NO incluye el token' {
        Set-Content $script:Cf -Value "#!/bin/sh`necho `"fallo con `$3`"; exit 1`n"; chmod +x $script:Cf
        $msg = ''
        try { Instalar-ServicioTunel -Token $script:Token } catch { $msg = $_.Exception.Message }
        $msg | Should -Match 'No se pudo instalar el servicio del túnel'
        $msg | Should -Not -Match ([regex]::Escape($script:Token))
        ($script:RegistroLog -join "`n") | Should -Not -Match ([regex]::Escape($script:Token))
    }

    It 'si el servicio no arranca, avisa con un mensaje claro' {
        Set-Content $script:Cf -Value "#!/bin/sh`nexit 0`n"; chmod +x $script:Cf
        Mock Start-Service { }   # nunca pasa a Running
        Mock Start-Sleep { }
        $script:Estado.Ruta = '"X" tunnel --no-autoupdate --protocol http2 run --token ' + $script:Token
        { Instalar-ServicioTunel -Token $script:Token } | Should -Throw '*no arrancó*'
    }
}

Describe 'Sincronizar-Tunel (automático, desde lo que asigna el servidor de licencias)' {
    BeforeEach {
        $script:EsWindows = $true
        $script:Carpeta = Join-Path ([IO.Path]::GetTempPath()) ('sync-' + [guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Path (Join-Path $script:Carpeta 'be') -Force | Out-Null
        New-Item -ItemType File -Path (Join-Path $script:Carpeta 'be/artisan') | Out-Null
        Set-Content (Join-Path $script:Carpeta 'be/.env') 'APP_ENV=production'
        $script:Be = Join-Path $script:Carpeta 'be'
        $script:Config = Join-Path $script:Carpeta 'config'
        New-Item -ItemType Directory -Path $script:Config -Force | Out-Null
        $script:Id = '11111111-2222-3333-4444-555555555555'
        $script:UltimoCodigo = 0
        $script:Artisans = [System.Collections.Generic.List[string]]::new()
        $script:RegistroLog = [System.Collections.Generic.List[string]]::new()
        $script:Plan = @()
        Mock Servicio-Tunel { $null }
        Mock Log { param($Mensaje) $script:RegistroLog.Add([string]$Mensaje) }
        Mock Leer-JsonConfig { $null }
        Mock Configurar-Tunel { }
        Mock Quitar-ServicioTunel { }
        Mock Poner-ValorEnv { }
        Mock Optimizar-App { }
        Mock Artisan { param($Argumentos) $script:Artisans.Add(($Argumentos -join ' ')); if ($Argumentos[0] -eq 'undreocol:tunel' -and $Argumentos[1] -like '--servicio=*') { $script:Plan } }
    }
    AfterEach { Remove-Item $script:Carpeta -Recurse -Force -ErrorAction SilentlyContinue }

    It 'instala con la dirección y el token que mandó el servidor, y anota el túnel aplicado' {
        $script:Plan = @('ACCION=instalar', 'URL=https://limonar.undreocol.com', "ID=$($script:Id)", "TOKEN=$($script:Token)")
        Sincronizar-Tunel
        Should -Invoke Configurar-Tunel -Times 1 -Exactly -ParameterFilter { $Token -eq $script:Token -and $UrlPublica -eq 'https://limonar.undreocol.com' }
        $script:Artisans | Should -Contain "undreocol:tunel --aplicado=$($script:Id)"
        ($script:RegistroLog -join "`n") | Should -Not -Match ([regex]::Escape($script:Token))
    }
    It 'ignora datos con formato incorrecto (un servidor roto o hostil)' -ForEach @(
        @{ plan = @('ACCION=instalar', 'URL=https://evil.com', 'ID=11111111-2222-3333-4444-555555555555', 'TOKEN=XX') },
        @{ plan = @('ACCION=instalar', 'URL=https://limonar.undreocol.com', 'ID=no-es-un-id', 'TOKEN=XX') },
        @{ plan = @('ACCION=instalar', 'URL=https://limonar.undreocol.com', 'ID=11111111-2222-3333-4444-555555555555', 'TOKEN=corto') }
    ) {
        $script:Plan = $plan
        Sincronizar-Tunel
        Should -Invoke Configurar-Tunel -Times 0 -Exactly
        $script:Artisans | Should -Not -Contain "undreocol:tunel --aplicado=11111111-2222-3333-4444-555555555555"
    }
    It 'no hace nada cuando no hay nada que hacer' {
        $script:Plan = @('ACCION=nada')
        Sincronizar-Tunel
        Should -Invoke Configurar-Tunel -Times 0 -Exactly
        Should -Invoke Quitar-ServicioTunel -Times 0 -Exactly
    }
    It 'quita el servicio y la dirección pública cuando el proveedor lo apagó' {
        $script:Plan = @('ACCION=quitar')
        Sincronizar-Tunel
        Should -Invoke Quitar-ServicioTunel -Times 1 -Exactly
        Should -Invoke Poner-ValorEnv -Times 1 -Exactly   # UNDREOCOL_URL_PUBLICA vuelve a quedar vacía (el QR vuelve al modo oficina)
        $script:Artisans | Should -Contain 'undreocol:tunel --aplicado='
    }
    It 'si el sistema no responde bien (código distinto de 0), no toca nada' {
        $script:Plan = @('ACCION=instalar', 'URL=https://limonar.undreocol.com', "ID=$($script:Id)", "TOKEN=$($script:Token)")
        Mock Artisan { $script:UltimoCodigo = 1; $script:Plan }
        Sincronizar-Tunel
        Should -Invoke Configurar-Tunel -Times 0 -Exactly
    }
    It 'si el Caddyfile no tiene el sitio del túnel, lo regenera antes de instalar' {
        Set-Content (Join-Path $script:Config 'Caddyfile') 'sitio viejo sin túnel'
        Mock Leer-JsonConfig { [pscustomobject]@{ ip = '192.168.1.10'; puerto_https = 443; puerto_http = 80; modo_php = 'fastcgi' } }
        Mock Detener-Servidor { }; Mock Iniciar-Servidor { }
        Mock Escribir-Caddyfile { Join-Path $script:Config 'Caddyfile' }
        $script:Plan = @('ACCION=instalar', 'URL=https://limonar.undreocol.com', "ID=$($script:Id)", "TOKEN=$($script:Token)")
        Sincronizar-Tunel
        Should -Invoke Escribir-Caddyfile -Times 1 -Exactly
        Should -Invoke Iniciar-Servidor -Times 1 -Exactly
        Should -Invoke Configurar-Tunel -Times 1 -Exactly
    }
}

Describe 'Plantilla de Caddy' {
    BeforeAll {
        $t = Get-Content -Raw (Join-Path $script:Scripts '../plantillas/Caddyfile.plantilla')
        # Solo las instrucciones, sin los comentarios (que explican lo que NO se sirve).
        $script:Bloque = ($t.Substring($t.IndexOf('http://:{{PUERTO_TUNEL}}')) -split "`n" | Where-Object { $_.Trim() -notlike '#*' }) -join "`n"
    }
    It 'el sitio del túnel escucha solo en 127.0.0.1' { $script:Bloque | Should -Match 'bind 127\.0\.0\.1' }
    It 'solo deja pasar GET y POST de la API del lector, y todo lo demás da 404' {
        $script:Bloque | Should -Match 'method GET POST'
        $script:Bloque | Should -Match 'path /api/health /api/auth/login /api/auth/emparejar /api/auth/me /api/auth/logout /api/auth/change-password /api/petugas/\*'
        $script:Bloque | Should -Match '(?s)handle \{\s*respond 404'
    }
    It 'no sirve el certificado, el APK, los archivos ni la web ni la administración' {
        foreach ($prohibido in 'ca\.crt', 'app\.apk', '/storage', 'FE_DIST', '/api/admin', 'file_server') { $script:Bloque | Should -Not -Match $prohibido }
    }
    It 'limita el tamaño de lo que se sube' { $script:Bloque | Should -Match 'max_size 16MB' }
    It 'trae las cabeceras de seguridad y oculta las que revelan versiones' {
        foreach ($h in 'X-Frame-Options DENY', 'Content-Security-Policy', 'Permissions-Policy', 'Strict-Transport-Security', 'X-Content-Type-Options nosniff', '-Server', '-X-Powered-By') { $script:Bloque | Should -Match ([regex]::Escape($h)) }
    }
}
