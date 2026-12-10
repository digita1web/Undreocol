#!/usr/bin/env bash
# Suite de auditoría Playwright (fe/tests-e2e). Monta TODO desde cero y corre las pruebas:
#   scripts/qa_playwright.sh              suites A–L (base limpia, licencia no exigida)
#   scripts/qa_playwright.sh --licencia   suite H (licencia vencida → solo consulta → clave vigente)
#   scripts/qa_playwright.sh -- <args>    argumentos extra para «playwright test» (ej.: -g B3)
# La versión se compila IGUAL que el instalador (sin clave de Reverb) y el backend no toca el
# servidor de licencias real. La suite H usa una llave de PRUEBA (semilla fija, la misma de
# e2e_actualizacion.mjs), nunca la llave maestra. Informe: fe/tests-e2e/reportes/html/index.html
set -uo pipefail
R="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
T="${QA_TRABAJO:-/tmp/undreocol-qa}"; mkdir -p "$T"
MODO=general; EXTRA=()
while [ $# -gt 0 ]; do case "$1" in --licencia) MODO=licencia ;; --) shift; EXTRA=("$@"); break ;; *) EXTRA+=("$1") ;; esac; shift; done
PUB=6kpsY-KcUgq-9VB7Ey7F-ZVHdq6-vnuSQh7qaRRG0iw
detener() { pkill -f "php -[S] 127.0.0.1:8000" 2>/dev/null; sleep 1; }
arrancar() { (cd "$R/be/public" && DB_CONNECTION=sqlite DB_DATABASE="$T/qa.sqlite" BROADCAST_CONNECTION=log LICENCIA_SERVIDOR= LICENCIA_CLAVE_PRUEBA=$PUB UNDREOCOL_CA_ARCHIVO="$T/UndreoCol-CA.crt" "$@" nohup php -S 127.0.0.1:8000 ../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php >"$T/php.log" 2>&1 &)
  for _ in $(seq 1 30); do curl -s -o /dev/null http://127.0.0.1:8000/api/health && return 0; sleep 0.5; done; echo "El backend no arrancó (ver $T/php.log)"; exit 1; }

echo "== Compilando como el instalador"
(cd "$R/fe" && VITE_API_BASE_URL=/api VITE_USE_MOCK_API=false VITE_REVERB_APP_KEY= npm run build >"$T/build.log" 2>&1) || { echo "Falló la compilación (ver $T/build.log)"; exit 1; }
pkill -f "vite preview --host 127.0.0.1 --port 417[4]" 2>/dev/null
(cd "$R/fe" && nohup npx vite preview --host 127.0.0.1 --port 4174 --strictPort >"$T/preview.log" 2>&1 &); sleep 3

echo "== Base limpia"
detener; rm -f "$T"/qa.sqlite*; touch "$T/qa.sqlite"
(cd "$R/be" && DB_CONNECTION=sqlite DB_DATABASE="$T/qa.sqlite" INITIAL_ADMIN_PASSWORD=Prueba-2026 php artisan migrate --seed --force >/dev/null && php artisan cache:clear >/dev/null)

if [ "$MODO" = licencia ]; then
  echo "== Licencia de prueba vencida y vigente (llave de PRUEBA)"
  node -e 'const {createPrivateKey,createPublicKey}=require("node:crypto");const s=Buffer.alloc(32,7);const k=createPrivateKey({key:Buffer.concat([Buffer.from("302e020100300506032b657004220420","hex"),s]),format:"der",type:"pkcs8"});const p=Buffer.from(createPublicKey(k).export({format:"jwk"}).x,"base64url");require("node:fs").writeFileSync(process.argv[1],Buffer.concat([s,p]).toString("base64url")+"\n",{mode:0o600})' "$T/llave-prueba.key"
  VENCIDA=$(UNDREOCOL_LLAVE_PRIVADA="$T/llave-prueba.key" php "$R/scripts/licencias/licencia.php" emitir --acueducto "Acueducto Auditoria" --desde 2025-01-01 --meses 1 | tail -1)
  VIGENTE=$(UNDREOCOL_LLAVE_PRIVADA="$T/llave-prueba.key" php "$R/scripts/licencias/licencia.php" emitir --acueducto "Acueducto Auditoria" --meses 12 | tail -1)
  arrancar env LICENCIA_EXIGIR=false
  node "$R/fe/tests-e2e/montaje/preparar-licencia.mjs" || exit 1
  (cd "$R/be" && DB_CONNECTION=sqlite DB_DATABASE="$T/qa.sqlite" LICENCIA_CLAVE_PRUEBA=$PUB php artisan undreocol:licencia "$VENCIDA" | tail -1)
  detener; arrancar env LICENCIA_EXIGIR=true
  rm -rf "$R/fe/tests-e2e/.state"
  cd "$R/fe" && QA_BASE_URL=http://127.0.0.1:4174 QA_API_URL=http://127.0.0.1:8000/api QA_LICENCIA_VIGENTE="$VIGENTE" npx playwright test suites/08-licencia.spec.ts "${EXTRA[@]}"
else
  arrancar env LICENCIA_EXIGIR=false
  rm -rf "$R/fe/tests-e2e/.state" "$R/fe/tests-e2e/artefactos"
  cd "$R/fe" && QA_RAIZ="$R" QA_DB="$T/qa.sqlite" QA_CA_ARCHIVO="$T/UndreoCol-CA.crt" QA_BASE_URL=http://127.0.0.1:4174 QA_API_URL=http://127.0.0.1:8000/api npx playwright test --grep-invert "H[0-9]\." "${EXTRA[@]}"
fi
CODIGO=$?
detener
exit $CODIGO
