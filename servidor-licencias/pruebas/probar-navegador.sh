#!/usr/bin/env bash
# Prueba el Centro de control EN VIVO en un navegador real (Chromium headless): carga el panel con
# acueductos en distintos estados, manda un latido y comprueba que la pantalla cambia SOLA.
#   servidor-licencias/pruebas/probar-navegador.sh [carpeta-de-capturas]
set -uo pipefail
AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"; cd "$AQUI"
export PATH="$HOME/.local/bin:$PATH" NO_PROXY='*' no_proxy='*'
PUERTO=8798; B="http://127.0.0.1:$PUERTO"; OUT="${1:-/tmp/captura-panel}"; mkdir -p "$OUT"
TMP="$(mktemp -d)"; SERVIDOR=""
descendientes() { local h; for h in $(pgrep -P "$1"); do descendientes "$h"; echo "$h"; done; }
cerrar() { [ -n "$SERVIDOR" ] && { kill $(descendientes "$SERVIDOR") "$SERVIDOR" 2>/dev/null; sleep 1; kill -9 $(descendientes "$SERVIDOR") 2>/dev/null; }; rm -rf "$TMP"; }
trap cerrar EXIT
ok() { echo "  ✔ $*"; }; bad() { echo "  ✘ $*"; exit 1; }
c() { curl -s --max-time 20 "$@"; }
PUB="$(HOME="$TMP" php ../scripts/licencias/licencia.php crear-llaves | tail -1)"
echo "LLAVE_PRIVADA=$(cat "$TMP/.undreocol/licencia-privada.key")" > .dev.vars
rm -rf .wrangler/state
npx wrangler d1 migrations apply undreocol-licencias --local >/dev/null 2>&1 || bad "migraciones"
UNDREOCOL_ADMIN_CLAVE='Prueba-Panel-2026' node crear-admin.mjs --local mateo >/dev/null 2>&1 || bad "crear admin"
ss -ltn | grep -q ":$PUERTO " && bad "el puerto $PUERTO está ocupado"
CLOUDFLARE_CF_FETCH_ENABLED=false WRANGLER_SEND_METRICS=false NO_PROXY='localhost,127.0.0.1' no_proxy='localhost,127.0.0.1' npx wrangler dev --local --port $PUERTO > "$TMP/dev.log" 2>&1 & SERVIDOR=$!
for i in $(seq 1 15); do curl -s --max-time 60 "$B/api/salud" | grep -q ok && break; sleep 2; done
c "$B/api/salud" | grep -q ok || { tail -20 "$TMP/dev.log"; bad "no arrancó"; }
c -c "$TMP/g" -o /dev/null -X POST -d 'usuario=mateo&contrasena=Prueba-Panel-2026' "$B/panel/entrar"

# Cuatro acueductos: en línea, con poco disco y copias viejas, sin instalar, y uno que se conectará durante la prueba.
nuevo() { c -b "$TMP/g" -X POST --data-urlencode "nombre=$1" -d "correo=$2&meses=$3" "$B/panel/nuevo" | grep -o 'Contraseña temporal:<br><span class="credencial">[^<]*' | sed 's/.*">//'; }
activar() { c -X POST -H 'content-type: application/json' -d "{\"correo\":\"$1\",\"contrasena\":\"$2\",\"instalacion\":\"$3\",\"equipo\":\"$4\"}" "$B/api/activar" | python3 -c 'import sys,json; print(json.load(sys.stdin)["secreto"])'; }
AHORA="$(date -u +%Y-%m-%dT%H:%M:%S)"; VIEJA="$(date -u -d '5 days ago' +%Y-%m-%dT%H:%M:%S)"
lat() { c -o /dev/null -X POST -H 'content-type: application/json' -d "{\"instalacion\":\"$1\",\"secreto\":\"$2\",\"salud\":{\"version\":\"$3\",\"disco_gb\":$4,\"copias\":{\"usb\":{\"ok\":true,\"ultimo_ok\":\"$5\"}}},\"uso\":{\"suscriptores\":$6,\"lectores\":$7,\"lecturas_mes\":$8}}" "$B/api/latido"; }
K1="$(nuevo 'Acueducto Limonar' limonar@ej.co 12)"; I1="pcA-$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"; S1="$(activar limonar@ej.co "$K1" "$I1" PC-OFICINA)"
K2="$(nuevo 'Acueducto El Roble' roble@ej.co 1)"; I2="pcB-$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"; S2="$(activar roble@ej.co "$K2" "$I2" PC-ROBLE)"
K3="$(nuevo 'Acueducto Nuevo Horizonte' horizonte@ej.co 12)"; I3="pcC-$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"; S3="$(activar horizonte@ej.co "$K3" "$I3" PC-HORIZONTE)"
nuevo 'Acueducto La Esperanza' esperanza@ej.co 6 >/dev/null
lat "$I1" "$S1" 2026.11.30-9e61e96 220 "$AHORA" 412 4 380
lat "$I2" "$S2" 2026.11.24-bd9f2fa 1.4 "$VIEJA" 96 2 70
echo "{\"i1\":\"$I1\",\"s1\":\"$S1\",\"i3\":\"$I3\",\"s3\":\"$S3\",\"ahora\":\"$AHORA\"}" > "$TMP/datos.json"

node pruebas/vivo-navegador.mjs "$B" "$TMP/datos.json" "$OUT" || bad "la prueba en el navegador falló"
ok "capturas en $OUT"
echo "PRUEBA DEL PANEL EN VIVO (navegador): OK"
