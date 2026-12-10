# Versiones exactas de las herramientas que descarga el instalador y su huella
# SHA-256. Si la huella no coincide, el instalador se detiene (no instala nada
# que no sea exactamente lo que se revisó aquí).
# Para actualizar una herramienta: cambiar Version, Url y Sha256 y volver a
# probar (ver HARNESS.md, sección "Instalación en Windows").
@{
    Php = @{
        Version     = '8.4.28'
        Url         = 'https://windows.php.net/downloads/releases/php-8.4.28-nts-Win32-vs17-x64.zip'
        # windows.php.net mueve las versiones viejas a /archives cuando sale una nueva.
        UrlArchivo  = 'https://windows.php.net/downloads/releases/archives/php-8.4.28-nts-Win32-vs17-x64.zip'
        Sha256      = 'c1f9280588b7b6ad7b518969022f0b0175f106fab9d0639ad0e4ce7cd47ac1ed'
        Licencia    = 'PHP License 3.01'
    }
    Caddy = @{
        Version     = '2.11.9'
        Url         = 'https://github.com/caddyserver/caddy/releases/download/v2.11.9/caddy_2.11.9_windows_amd64.zip'
        Sha256      = 'ad93112d335ee687100c4c9f11bced16ca590377976b7fe7883882b9e797e472'
        Licencia    = 'Apache-2.0'
    }
    Restic = @{
        Version     = '0.20.0'
        Url         = 'https://github.com/restic/restic/releases/download/v0.20.0/restic_0.20.0_windows_amd64.zip'
        Sha256      = 'bba9061c3dce081701ab353ec8cb73a78be73b71a538aad560f2d1067602b7fe'
        Licencia    = 'BSD-2-Clause'
    }
    # Túnel de Cloudflare (acceso desde datos móviles). Es un solo .exe, no un zip. Se instala como
    # servicio de Windows solo en los acueductos que tienen túnel (ver TUNEL.bat).
    Cloudflared = @{
        Version     = '2026.12.0'
        Url         = 'https://github.com/cloudflare/cloudflared/releases/download/2026.12.0/cloudflared-windows-amd64.exe'
        Sha256      = 'd0e5ea55d46d0d28e5b55029f5a960b08751594634eb75e43652aeeb0082bcba'
        Licencia    = 'Apache-2.0'
    }
    # PHP para Windows necesita el "Visual C++ Redistributable 2015-2022 (x64)" de Microsoft.
    VcRedist = @{
        Url = 'https://aka.ms/vs/17/release/vc_redist.x64.exe'
    }
}
