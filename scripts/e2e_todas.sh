#!/usr/bin/env bash
# Corre las pruebas de punta a punta en navegador (scripts/e2e_*.mjs), cada una sobre una base
# limpia, contra la versión compilada que sirve «vite preview».
#   scripts/e2e_todas.sh                      todas
#   scripts/e2e_todas.sh e2e_recibo e2e_camara   solo esas
#   DETALLE=1 scripts/e2e_todas.sh e2e_recibo    con la salida completa
# Requiere la versión compilada en PREVIEW_BASE (por defecto http://127.0.0.1:4173):
#   cd fe && VITE_API_BASE_URL=/api VITE_USE_MOCK_API=false VITE_REVERB_APP_KEY= npm run build && npx vite preview --port 4173
# El backend lo levanta este script en :8000 (con una llave de licencia de PRUEBA, nunca la maestra).
R="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
T="${E2E_TRABAJO:-/tmp/undreocol-e2e}"; mkdir -p "$T"
WEB="${PREVIEW_BASE:-http://127.0.0.1:4173}"
PRUEBAS=("$@")
[ ${#PRUEBAS[@]} -eq 0 ] && PRUEBAS=(e2e_sin_conexion e2e_recibo e2e_autorizacion e2e_zonas_lector e2e_pago_oficina e2e_actualizacion e2e_escanear e2e_camara e2e_reimprimir)
FALLAS=0
for prueba in "${PRUEBAS[@]}"; do
  pkill -f "php -[S] 127.0.0.1:8000" 2>/dev/null; sleep 1
  rm -f "$T"/e2e.sqlite*; touch "$T/e2e.sqlite"
  (cd "$R/be" && DB_CONNECTION=sqlite DB_DATABASE="$T/e2e.sqlite" INITIAL_ADMIN_PASSWORD=Prueba-2026 php artisan migrate --seed --force >/dev/null 2>&1 && php artisan cache:clear >/dev/null 2>&1)
  (cd "$R/be/public" && DB_CONNECTION=sqlite DB_DATABASE="$T/e2e.sqlite" BROADCAST_CONNECTION=log LICENCIA_EXIGIR=false LICENCIA_SERVIDOR= UNDREOCOL_ACTUALIZACIONES=http://127.0.0.1:8765 LICENCIA_CLAVE_PRUEBA=6kpsY-KcUgq-9VB7Ey7F-ZVHdq6-vnuSQh7qaRRG0iw nohup php -S 127.0.0.1:8000 ../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php >"$T/php.log" 2>&1 &)
  for _ in $(seq 1 20); do curl -s -o /dev/null http://127.0.0.1:8000/api/health && break; sleep 0.5; done
  salida=$(cd "$R" && E2E_DB="$T/e2e.sqlite" ADMIN_PASS=Prueba-2026 PREVIEW_BASE="$WEB" SMOKE_BASE="$WEB" timeout 500 node "scripts/$prueba.mjs" "$T/capturas-$prueba" 2>&1)
  ok=$(printf '%s' "$salida" | grep -m1 -o '"ok": *[a-z]*')
  echo "== $prueba: ${ok:-SIN RESULTADO}"
  [ "$ok" = '"ok": true' ] || FALLAS=$((FALLAS + 1))
  if [ -n "${DETALLE:-}" ]; then printf '%s\n' "$salida" | head -c 3000; else printf '%s\n' "$salida" | grep -E '"error"|consoleErrors|Timeout' | head -5; fi
done
pkill -f "php -[S] 127.0.0.1:8000" 2>/dev/null
echo "== Fallidas: $FALLAS de ${#PRUEBAS[@]}"
exit $(( FALLAS > 0 ))
