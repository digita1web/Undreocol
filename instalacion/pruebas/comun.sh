# Funciones comunes de las pruebas de instalación en Linux.
# Estas pruebas ejecutan los MISMOS scripts de PowerShell que se usan en Windows
# (con PowerShell 7 para Linux), con php/caddy/restic de Linux y php -S en lugar
# de php-cgi. Lo que no puede probarse aquí está en HARNESS.md y en la lista de
# verificación manual (docs/INSTALACION-WINDOWS.md, anexo A).
set -euo pipefail

export PATH="$HOME/.local/bin:$PATH"
# En este equipo hay un proxy de salida: las pruebas son contra la red local.
export NO_PROXY='*' no_proxy='*'

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$AQUI/../.." && pwd)"

requerir() { command -v "$1" >/dev/null || { echo "Falta $1 (ver HARNESS.md, sección Instalación en Windows)"; exit 2; }; }
for h in pwsh caddy restic php node; do requerir "$h"; done

# curl sin proxy y con límite de tiempo
c() { /usr/bin/curl --noproxy '*' --max-time 20 "$@"; }

# IP de la red local de este equipo (el service worker NO funciona en localhost por HTTP/HTTPS
# "casual": para probar de verdad hace falta una IP que no sea loopback).
ip_local() { hostname -I | awk '{print $1}'; }

# Parámetros de la instancia de prueba
HTTPS_PUERTO=8443
HTTP_PUERTO=8080

instalar_prueba() { # $1=paquete  $2=raiz  [extra...]
  local paq="$1" raiz="$2"; shift 2
  pwsh -NoProfile -File "$paq/scripts/instalar.ps1" -Raiz "$raiz" -HerramientasDelSistema -NoPreguntar -SinCopias \
    -Ip "$(ip_local)" -PuertoHttps $HTTPS_PUERTO -PuertoHttp $HTTP_PUERTO -ModoPhp http "$@"
}

detener_prueba() { # $1=raiz
  [ -f "$1/datos/servidor.pids" ] || return 0
  while read -r pid; do [ -n "$pid" ] && kill "$pid" 2>/dev/null || true; done < "$1/datos/servidor.pids"
  rm -f "$1/datos/servidor.pids"; sleep 2
}

ca_dir() { echo "$1/datos/caddy/caddy/pki/authorities/local"; }

esperar_https() { # $1=raiz
  local ca; ca="$(ca_dir "$1")/root.crt"
  for _ in $(seq 1 40); do
    c -sf --cacert "$ca" "https://$(ip_local):$HTTPS_PUERTO/api/health" >/dev/null 2>&1 && return 0; sleep 1
  done; return 1
}
