#!/usr/bin/env bash
# Captura del PANEL DEL PROVEEDOR (servidor de licencias) con acueductos INVENTADOS, en local: Wrangler en modo local (base D1 de
# prueba), llave de PRUEBA y el Cloudflare simulado de las pruebas. Nada de esto toca Cloudflare ni los datos reales.
#
#   scripts/capturas/panel_proveedor.sh <carpeta-de-salida-PNG>
set -uo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"; cd "$RAIZ/servidor-licencias"
export PATH="$HOME/.local/bin:$PATH" NO_PROXY='*' no_proxy='*'
SALIDA="$(realpath -m "${1:?Falta la carpeta de salida}")"; mkdir -p "$SALIDA"
PUERTO=8797; PUERTO_CF=8796; B="http://127.0.0.1:$PUERTO"; TMP="$(mktemp -d)"; SERVIDOR=""; FALSO=""
[ -f .dev.vars ] && cp .dev.vars "$TMP/dev.vars.guardado"
descendientes() { local h; for h in $(pgrep -P "$1"); do descendientes "$h"; echo "$h"; done; }
cerrar() {
  [ -n "$FALSO" ] && kill "$FALSO" 2>/dev/null
  [ -n "$SERVIDOR" ] && { kill $(descendientes "$SERVIDOR") "$SERVIDOR" 2>/dev/null; sleep 1; kill -9 $(descendientes "$SERVIDOR") 2>/dev/null; }
  if [ -f "$TMP/dev.vars.guardado" ]; then cp "$TMP/dev.vars.guardado" .dev.vars; else rm -f .dev.vars; fi
  rm -rf "$TMP"
}
trap cerrar EXIT
c() { curl -s --max-time 20 "$@"; }
for p in $PUERTO $PUERTO_CF; do ss -ltn | grep -q ":$p " && { echo "El puerto $p está ocupado."; exit 1; }; done

echo "== Servidor de licencias local (llave de PRUEBA, base limpia)"
HOME="$TMP" php ../scripts/licencias/licencia.php crear-llaves >/dev/null
{ echo "LLAVE_PRIVADA=$(cat "$TMP/.undreocol/licencia-privada.key")"; echo "CF_API_TOKEN=token-de-prueba"; echo "CF_API_BASE=http://127.0.0.1:$PUERTO_CF"; } > .dev.vars
rm -rf .wrangler/state
npx wrangler d1 migrations apply undreocol-licencias --local >/dev/null 2>&1 || { echo "migraciones"; exit 1; }
UNDREOCOL_ADMIN_CLAVE='Demo-Panel-2026-xx' node crear-admin.mjs --local proveedor >/dev/null 2>&1 || { echo "crear admin"; exit 1; }
node pruebas/cloudflare-falso.mjs $PUERTO_CF >/dev/null 2>&1 & FALSO=$!
CLOUDFLARE_CF_FETCH_ENABLED=false WRANGLER_SEND_METRICS=false npx wrangler dev --local --port $PUERTO > "$TMP/dev.log" 2>&1 & SERVIDOR=$!
for i in $(seq 1 30); do c "$B/api/salud" | grep -q ok && break; sleep 2; done
c "$B/api/salud" | grep -q ok || { tail -15 "$TMP/dev.log"; exit 1; }

echo "== Acueductos inventados"
c -c "$TMP/g" -o /dev/null -X POST -d 'usuario=proveedor&contrasena=Demo-Panel-2026-xx' "$B/panel/entrar"
crear() { # nombre correo meses → imprime la contraseña temporal
  c -b "$TMP/g" -X POST --data-urlencode "nombre=$1" -d "correo=$2&meses=$3" "$B/panel/nuevo" | grep -o 'Contraseña temporal:<br><span class="credencial">[^<]*' | sed 's/.*">//'
}
id_de() { c -b "$TMP/g" "$B/panel/estado.json" | python3 -c 'import sys,json; print([a["id"] for a in json.load(sys.stdin)["acueductos"] if a["correo"]==sys.argv[1]][0])' "$1"; }
activar() { # correo clave inst equipo → imprime el secreto
  c -X POST -H 'content-type: application/json' -d "{\"correo\":\"$1\",\"contrasena\":\"$2\",\"instalacion\":\"$3\",\"equipo\":\"$4\"}" "$B/api/activar" | python3 -c 'import sys,json; print(json.load(sys.stdin)["secreto"])'
}
latido() { # inst secreto versión disco suscriptores lectores lecturas copia(ISO)
  c -o /dev/null -X POST -H 'content-type: application/json' -d "{\"instalacion\":\"$1\",\"secreto\":\"$2\",\"salud\":{\"version\":\"$3\",\"disco_gb\":$4,\"copias\":{\"usb\":{\"ok\":true,\"ultimo_ok\":\"$8\"},\"r2\":{\"ok\":true,\"ultimo_ok\":\"$8\"}}},\"uso\":{\"suscriptores\":$5,\"lectores\":$6,\"lecturas_mes\":$7}}" "$B/api/latido"
}
AHORA="$(date -u +%Y-%m-%dT%H:%M:%S)"; AYER="$(date -u -d '-6 hours' +%Y-%m-%dT%H:%M:%S)"
declare -A CLAVE
for fila in "Acueducto Comunitario Aguas Claras|aguasclaras@ejemplo.co|12" "Asociación Agua Viva|aguaviva@ejemplo.co|12" "Acueducto Vereda El Rosal|elrosal@ejemplo.co|24" "Junta del Acueducto La Esperanza|laesperanza@ejemplo.co|1" "Acueducto Los Cerezos|loscerezos@ejemplo.co|6"; do
  IFS='|' read -r n co m <<<"$fila"; CLAVE[$co]="$(crear "$n" "$co" "$m")"
done
S1="$(activar aguasclaras@ejemplo.co "${CLAVE[aguasclaras@ejemplo.co]}" pc-aguasclaras-0000000000001 PC-OFICINA-AC)"
S2="$(activar aguaviva@ejemplo.co "${CLAVE[aguaviva@ejemplo.co]}" pc-aguaviva-000000000000002 DESKTOP-AV02)"
S3="$(activar elrosal@ejemplo.co "${CLAVE[elrosal@ejemplo.co]}" pc-elrosal-0000000000000003 PC-TESORERIA)"
S4="$(activar laesperanza@ejemplo.co "${CLAVE[laesperanza@ejemplo.co]}" pc-laesperanza-00000000004 DESKTOP-LE04)"
latido pc-aguasclaras-0000000000001 "$S1" 2026.12.10-c99d359 86.4 312 4 1840 "$AHORA"
latido pc-elrosal-0000000000000003 "$S3" 2026.12.10-c99d359 41.0 148 2 690 "$AHORA"
# Agua Viva solo reportó al renovar (no manda «sigo vivo»): el panel usa la hora guardada, que se envejece abajo.
c -o /dev/null -X POST -H 'content-type: application/json' -d "{\"instalacion\":\"pc-aguaviva-000000000000002\",\"secreto\":\"$S2\",\"salud\":{\"version\":\"2026.12.05-4561dc6\",\"disco_gb\":3.2,\"copias\":{\"usb\":{\"ok\":true,\"ultimo_ok\":\"$AYER\"}}},\"uso\":{\"suscriptores\":96,\"lectores\":2,\"lecturas_mes\":410}}" "$B/api/renovar"
latido pc-laesperanza-00000000004 "$S4" 2026.12.09-11e7ed4 120.5 64 1 230 "$AHORA"
# Para que se vea variedad: uno sin conexión desde hace 3 días y otro con la licencia por vencer.
npx wrangler d1 execute undreocol-licencias --local --command "UPDATE instalaciones SET ultima_conexion = datetime('now','-3 days'), reportado = datetime('now','-3 days') WHERE equipo = 'DESKTOP-AV02'; UPDATE acueductos SET vence = date('now','+9 days') WHERE correo = 'laesperanza@ejemplo.co'" >/dev/null 2>&1
# Acceso por internet para el primero (contra el Cloudflare simulado)
ID1="$(id_de aguasclaras@ejemplo.co)"
c -b "$TMP/g" -o /dev/null -X POST -d 'accion=activar&sub=aguasclaras' "$B/panel/acueducto/$ID1/tunel"
# El PC más nuevo vuelve a reportar para que el panel lo vea EN LÍNEA ahora mismo.
latido pc-aguasclaras-0000000000001 "$S1" 2026.12.10-c99d359 86.4 312 4 1846 "$(date -u +%Y-%m-%dT%H:%M:%S)"
latido pc-elrosal-0000000000000003 "$S3" 2026.12.10-c99d359 41.0 148 2 693 "$(date -u +%Y-%m-%dT%H:%M:%S)"

echo "== Capturas"
EJECUTABLE="${CHROME_BIN:-$HOME/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell}"
node --input-type=module - "$B" "$SALIDA" "$ID1" "$EJECUTABLE" <<'JS'
import { createRequire } from 'node:module'
const require = createRequire(new URL('../fe/package.json', 'file://' + process.cwd() + '/'))
const { chromium } = require('playwright-core')
const [B, SAL, ID1, EXE] = process.argv.slice(2)
const nav = await chromium.launch({ executablePath: EXE })
const ctx = await nav.newContext({ viewport: { width: 1360, height: 900 }, locale: 'es-CO', timezoneId: 'America/Bogota', reducedMotion: 'reduce' })
const p = await ctx.newPage()
await p.goto(B + '/panel')
await p.fill('input[name=usuario]', 'proveedor'); await p.fill('input[name=contrasena]', 'Demo-Panel-2026-xx'); await p.click('button[type=submit]')
await p.waitForURL(/\/panel(\?|$)/); await new Promise((r) => setTimeout(r, 3500))
await p.screenshot({ path: SAL + '/panel-proveedor.png' }); console.log('  ✔ panel-proveedor')
await p.goto(`${B}/panel/acueducto/${ID1}`); await new Promise((r) => setTimeout(r, 1500))
await p.screenshot({ path: SAL + '/panel-proveedor-ficha.png', fullPage: true }); console.log('  ✔ panel-proveedor-ficha')
await nav.close()
JS
echo "Listo."
