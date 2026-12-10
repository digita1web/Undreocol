#!/usr/bin/env bash
# Rehace las capturas del README desde cero: oficina de DEMOSTRACIÓN con datos inventados, licencia de PRUEBA, servidores
# locales, capturas con un navegador real y conversión a WebP en docs/capturas/.
#
#   scripts/capturas/regenerar.sh
#
# Necesita: php 8.4, node 22, Chromium de Playwright (instalado por la suite de QA), pdftoppm y Python con Pillow.
# No toca internet ni ninguna instalación real; todo vive en una carpeta temporal.
set -euo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"; cd "$RAIZ"
export PATH="$HOME/.local/bin:$PATH"
D="$(mktemp -d /tmp/undreocol-demo.XXXXXX)"; PIDS=()
cerrar() { for p in "${PIDS[@]:-}"; do kill "$p" 2>/dev/null || true; done; fuser -k 8000/tcp 5173/tcp 2>/dev/null || true; }
trap cerrar EXIT
for puerto in 8000 5173; do ss -ltn | grep -q ":$puerto " && { echo "El puerto $puerto está ocupado: ciérrelo y repita."; exit 1; }; done
DB="$D/demo.sqlite"; touch "$DB"
echo "== 1. Oficina de demostración (base limpia, licencia de PRUEBA)"
mkdir -p "$D/hogar"
PUB="$(HOME="$D/hogar" php scripts/licencias/licencia.php crear-llaves | tail -1)"
LICENCIA="$(HOME="$D/hogar" php scripts/licencias/licencia.php emitir --acueducto 'Acueducto Comunitario Aguas Claras' --meses 12 | grep -o 'UNDREOCOL1\.[A-Za-z0-9._-]*' | head -1)"
ENTORNO=(DB_CONNECTION=sqlite DB_DATABASE="$DB" BROADCAST_CONNECTION=log LICENCIA_EXIGIR=true LICENCIA_CLAVE_PRUEBA="$PUB" LICENCIA_SERVIDOR= APP_ENV=local)
( cd be && env "${ENTORNO[@]}" INITIAL_ADMIN_PASSWORD=Demo-Temporal-2026 php artisan migrate --seed --force >/dev/null )
( cd be && env "${ENTORNO[@]}" php artisan undreocol:licencia "$LICENCIA" >/dev/null )
( cd be/public && env "${ENTORNO[@]}" php -S 127.0.0.1:8000 ../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php >"$D/php.out" 2>&1 ) & PIDS+=($!)
( cd fe && VITE_REVERB_APP_KEY= npx vite --host 127.0.0.1 --port 5173 >"$D/vite.out" 2>&1 ) & PIDS+=($!)
for i in $(seq 1 30); do curl -s --max-time 3 http://127.0.0.1:8000/api/health | grep -q ok && curl -s --max-time 3 -o /dev/null http://127.0.0.1:5173/login && break; sleep 1; done
node scripts/capturas/sembrar_demo.mjs Demo-Temporal-2026 http://127.0.0.1:8000/api "$D/semilla.json"
echo "== 2. Capturas con un navegador real"
# Para explorar pantallas nuevas: CAPTURAS_EXTRA=<script.mjs> se ejecuta con la oficina ya sembrada y los servidores vivos.
if [ -n "${CAPTURAS_EXTRA:-}" ]; then node "$CAPTURAS_EXTRA" "$D/capturas"; fi
node scripts/capturas/tomar_capturas.mjs "$D/capturas"
echo "== 2b. Panel del proveedor (servidor de licencias local con acueductos inventados)"
if [ -d servidor-licencias/node_modules ]; then
  scripts/capturas/panel_proveedor.sh "$D/capturas" || echo "  (se omite el panel del proveedor: no se pudo levantar el servidor de licencias local)"
else
  echo "  (se omite: falta «npm ci» en servidor-licencias)"
fi
echo "== 3. Optimizar a WebP en docs/capturas/"
python3 scripts/capturas/optimizar.py "$D/capturas" docs/capturas
echo "Listo. Revise las imágenes de docs/capturas/ ANTES de publicarlas: no debe verse ningún dato real."
