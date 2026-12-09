#!/usr/bin/env bash
# Prueba la lógica de confianza del APK (ConfianzaNucleo.java) en la JVM contra DOS Caddy reales,
# cada uno con su CA interna sobre la IP privada de este equipo. Sale con 1 si algo falla.
#   movil/pruebas/probar_confianza.sh
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
FUENTE="$AQUI/../android/app/src/main/java"
CADDY="${QA_CADDY_BIN:-$HOME/.local/bin/caddy}"
[ -x "$CADDY" ] || { echo "Falta caddy ($CADDY)"; exit 1; }
IP="$(hostname -I | tr ' ' '\n' | grep -E '^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)' | head -1)"
[ -n "$IP" ] || { echo "Este equipo no tiene IP privada: la prueba necesita una (el APK solo acepta redes locales)."; exit 1; }
for J in "${JAVA_HOME:-/nada}" "$HOME/.local/jdk-21" /usr/lib/jvm/*; do [ -x "$J/bin/javac" ] && { JAVA_HOME="$J"; break; }; done
[ -x "${JAVA_HOME:-/x}/bin/javac" ] || { echo "Falta un JDK con javac"; exit 1; }
T="$(mktemp -d)"; PIDS=()
limpiar() { for p in "${PIDS[@]:-}"; do kill "$p" 2>/dev/null || true; done; rm -rf "$T"; }
trap limpiar EXIT

servidor() {  # <nombre> <puerto>
  local n="$1" p="$2"; mkdir -p "$T/$n/ca"
  cat > "$T/$n/Caddyfile" <<C
{
	admin off
	local_certs
	skip_install_trust
	https_port $p
	http_port $((p + 1000))
	auto_https disable_redirects
}
https://$IP:$p {
	tls internal
	handle /ca.crt {
		root * $T/$n/ca
		rewrite * /UndreoCol-CA.crt
		file_server
	}
	respond "ok"
}
C
  XDG_DATA_HOME="$T/$n/xdg" XDG_CONFIG_HOME="$T/$n/xdgc" "$CADDY" run --config "$T/$n/Caddyfile" --adapter caddyfile >/dev/null 2>&1 &
  PIDS+=($!)
  local raiz="$T/$n/xdg/caddy/pki/authorities/local/root.crt"
  for _ in $(seq 1 60); do [ -f "$raiz" ] && break; sleep 0.5; done
  [ -f "$raiz" ] || { echo "Caddy $n no creó su CA"; exit 1; }
  cp "$raiz" "$T/$n/ca/UndreoCol-CA.crt"
  for _ in $(seq 1 40); do curl -sk -m 2 "https://$IP:$p/" >/dev/null 2>&1 && break; sleep 0.5; done
}
NO_PROXY="*" servidor a 9443
NO_PROXY="*" servidor b 9444

mkdir -p "$T/clases"
"$JAVA_HOME/bin/javac" -d "$T/clases" -sourcepath "$FUENTE" "$AQUI/co/undreocol/lector/ConfianzaPrueba.java"
# Sin proxy: la prueba habla con la red local directamente.
env -u https_proxy -u HTTPS_PROXY -u http_proxy -u HTTP_PROXY "$JAVA_HOME/bin/java" -cp "$T/clases" co.undreocol.lector.ConfianzaPrueba "$IP" 9443 9444
