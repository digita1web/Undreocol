#!/usr/bin/env bash
# PRUEBA 1 — Instalación real (scripts de PowerShell) + HTTPS con CA propia +
# app sin conexión tras recargar, en Chromium real. Deja la instancia armada en
# <trabajo>/A con datos reales (lecturas, fotos) para la prueba de restauración.
#
#   instalacion/pruebas/prueba_https_sin_conexion.sh <paquete> <carpeta-de-trabajo>
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/comun.sh"
PAQ="${1:?Uso: $0 <carpeta del paquete> <carpeta de trabajo>}"; TRAB="$(realpath -m "${2:?Falta la carpeta de trabajo}")"
A="$TRAB/A"
detener_prueba "$A"; rm -rf "$A" "$TRAB/e2e"; mkdir -p "$TRAB"

echo "== Instalando (scripts reales de PowerShell)…"
# Túnel de Cloudflare: token FALSO con la forma real (Base64 de {"a","t","s"}); en Linux no se instala el
# servicio, pero sí se valida y se escribe la dirección pública en el .env.
TOKEN_FALSO="$(python3 -c 'import base64,json;print(base64.b64encode(json.dumps({"a":"0123456789abcdef0123456789abcdef","t":"11111111-2222-3333-4444-555555555555","s":"c2VjcmV0by1kZS1wcnVlYmEtbXV5LWxhcmdvLXBhcmEtbm8tc2VyLWNvcnRv"}).encode()).decode())')"
export UNDREOCOL_TOKEN_TUNEL="$TOKEN_FALSO"
instalar_prueba "$PAQ" "$A" -UrlPublica https://prueba.undreocol.com -ArchivoResumen "$TRAB/resumen.txt" | tee "$TRAB/instalacion.out" | grep -E "Paso|LISTO|ERROR|Contraseña|Dirección|Huella" || true
CLAVE="$(grep -oP 'Contraseña temporal:\s+\K\S+' "$TRAB/instalacion.out")"
echo "$CLAVE" > "$TRAB/clave-admin.txt"
esperar_https "$A" || { echo "El servidor HTTPS no responde"; exit 1; }
IP="$(ip_local)"; D="$(ca_dir "$A")"

grep -q "Contraseña temporal:     $CLAVE" "$TRAB/resumen.txt" && grep -q "https://$IP:$HTTPS_PUERTO" "$TRAB/resumen.txt" \
  && echo "El resumen para el instalador .exe trae la dirección y la contraseña temporal" || { echo "Resumen incorrecto"; cat "$TRAB/resumen.txt"; exit 1; }
unset UNDREOCOL_TOKEN_TUNEL
echo "== Túnel de Cloudflare (parte que se puede probar en Linux)"
grep -q '^UNDREOCOL_URL_PUBLICA=https://prueba.undreocol.com$' "$A/app/be/.env" && echo "la dirección pública quedó en el .env" || { echo "Falta UNDREOCOL_URL_PUBLICA en el .env"; exit 1; }
grep -q "Dirección desde internet (datos móviles):  https://prueba.undreocol.com" "$TRAB/resumen.txt" && echo "el resumen trae la dirección de internet" || { echo "Falta la dirección de internet en el resumen"; exit 1; }
if grep -rqF "$TOKEN_FALSO" "$A/datos/logs" "$TRAB/resumen.txt" "$TRAB/instalacion.out" 2>/dev/null; then echo "¡El token del túnel apareció en un registro!"; exit 1; fi
echo "el token del túnel no aparece en los registros ni en el resumen"
# Caddy: el sitio del túnel solo escucha en 127.0.0.1 y atiende cualquier nombre (así llega <acueducto>.undreocol.com).
test "$(c -s -o /dev/null -w '%{http_code}' -H 'Host: prueba.undreocol.com' http://127.0.0.1:8081/api/health)" = 200 && echo "el túnel (127.0.0.1:8081) entrega la API con el nombre del acueducto" || { echo "El sitio del túnel no responde"; exit 1; }
T=http://127.0.0.1:8081; HT=(-H 'Host: prueba.undreocol.com')
cod() { c -s -o /dev/null -w '%{http_code}' "${HT[@]}" "$@"; }
# Por internet SOLO pasa lo que usa el celular del lector (la app va empaquetada en el APK).
for ruta in /api/petugas/account /api/auth/me; do
  [ "$(cod "$T$ruta")" = 401 ] && echo "por el túnel llega a la API del lector: $ruta → 401 (pide ingresar)" || { echo "El túnel no deja pasar $ruta"; exit 1; }
done
[ "$(cod -X POST -H 'content-type: application/json' -d '{"email":"x","password":"y"}' $T/api/auth/login)" != 404 ] && echo "por el túnel se puede ingresar (POST /api/auth/login)" || { echo "El túnel no deja ingresar"; exit 1; }
for ruta in /admin/inicio / /sitio /api/admin/license /api/admin/account /api/publik/profile /api/auth/recuperar /storage/officer-photos/prueba.txt /ca.crt /app.apk /conectar /sw.js /api/otra-cosa; do
  [ "$(cod "$T$ruta")" = 404 ] && echo "el túnel NO entrega $ruta (404)" || { echo "¡El túnel entrega $ruta! ($(cod "$T$ruta"))"; exit 1; }
done
for metodo in PUT DELETE PATCH; do
  [ "$(cod -X $metodo $T/api/petugas/account)" = 404 ] && echo "el túnel rechaza el método $metodo (404)" || { echo "¡El túnel acepta $metodo!"; exit 1; }
done
head -c 20000000 /dev/zero > "$TRAB/grande.bin"
[ "$(cod -X POST --data-binary @"$TRAB/grande.bin" -H 'content-type: application/octet-stream' $T/api/petugas/meter-readings/photo)" = 413 ] && echo "el túnel rechaza cuerpos de más de 16 MB (413)" || { echo "El túnel aceptó un cuerpo de 20 MB"; exit 1; }
rm -f "$TRAB/grande.bin"
if c -s -o /dev/null "http://$(ip_local):8081/api/health" 2>/dev/null; then echo "¡El sitio del túnel responde desde la red!"; exit 1; else echo "el sitio del túnel NO escucha en la red de la oficina (correcto)"; fi
pwsh -NoProfile -Command ". '$A/scripts/comun.ps1'; Iniciar-Entorno -Raiz '$A' -HerramientasDelSistema
\$ok = Validar-TokenTunel '$TOKEN_FALSO'
if (-not \$ok) { exit 1 }
foreach (\$malo in @('', 'abc', ('A' * 80), 'eyJhIjoiMSJ9' + ('A' * 70))) { if (Validar-TokenTunel \$malo) { Write-Host \"token malo aceptado: \$malo\"; exit 1 } }
if ((Validar-UrlPublica 'https://Limonar.undreocol.com/') -ne 'https://limonar.undreocol.com') { exit 1 }
foreach (\$malo in @('http://a.undreocol.com', 'https://undreocol.com', 'https://a.b.undreocol.com', 'https://a.undreocol.com:8443', 'https://a.undreocol.com/x', 'https://a.undreocol.com.malo.com', 'https://evil.com')) { if (Validar-UrlPublica \$malo) { Write-Host \"url mala aceptada: \$malo\"; exit 1 } }" && echo "token y dirección pública: formatos buenos aceptados y 11 malos rechazados" || { echo "Falló la validación del token o de la dirección"; exit 1; }
echo "== Comprobaciones HTTPS"
c -s --cacert "$D/root.crt" "https://$IP:$HTTPS_PUERTO/api/health"; echo
test "$(c -s -o /dev/null -w '%{http_code}' --cacert "$D/root.crt" "https://$IP:$HTTPS_PUERTO/admin/inicio")" = 200 && echo "SPA /admin/inicio: 200"
c -sI --cacert "$D/root.crt" "https://$IP:$HTTPS_PUERTO/sw.js" | grep -i "^cache-control"
# Fotos y archivos subidos (Laravel los publica en /storage/...): deben llegar tal cual, no la app.
mkdir -p "$A/datos/storage/app/public/officer-photos" && echo "foto-de-prueba" > "$A/datos/storage/app/public/officer-photos/prueba.txt"
test "$(c -s --cacert "$D/root.crt" "https://$IP:$HTTPS_PUERTO/storage/officer-photos/prueba.txt")" = "foto-de-prueba" \
  && echo "/storage/... entrega los archivos subidos (fotos de lectores, mapa, soportes)" || { echo "/storage/ no entrega los archivos subidos"; exit 1; }
test "$(c -s -o /dev/null -w '%{http_code}' --cacert "$D/root.crt" "https://$IP:$HTTPS_PUERTO/storage/")" != 200 && echo "/storage/ no lista la carpeta (correcto)"
test "$(c -s -o /dev/null -w '%{http_code}' "https://$IP:$HTTPS_PUERTO/api/health" || true)" != 200 && echo "Sin la CA, el navegador/curl NO confía (correcto)"
c -s -o "$TRAB/ca.crt" "http://$IP:$HTTP_PUERTO/ca.crt"; cmp "$TRAB/ca.crt" "$D/root.crt" && echo "http://IP/ca.crt entrega el certificado raíz exacto"
c -s "http://$IP:$HTTP_PUERTO/conectar" | grep -q "Conectar este celular" && echo "http://IP/conectar entrega la guía del código QR" || { echo "Falta la guía /conectar"; exit 1; }
c -s "http://$IP:$HTTP_PUERTO/conectar/datos.js" | grep -q "https://$IP:$HTTPS_PUERTO" && echo "la guía conoce la dirección segura de la oficina" || { echo "datos.js incorrecto"; exit 1; }
echo | openssl s_client -connect "$IP:$HTTPS_PUERTO" -servername "$IP" -CAfile "$D/root.crt" 2>/dev/null | grep -E "Verification"
echo | openssl s_client -connect "$IP:$HTTPS_PUERTO" -servername "$IP" 2>/dev/null | openssl x509 -noout -ext subjectAltName | tail -1

echo "== Prueba sin conexión en Chromium (https://$IP:$HTTPS_PUERTO)"
( cd "$A/app/be" && php artisan cache:clear >/dev/null )
cd "$REPO"
ADMIN_PASS="$CLAVE" API_BASE="https://$IP:$HTTPS_PUERTO/api" PREVIEW_BASE="https://$IP:$HTTPS_PUERTO" \
  CA_CERT="$D/root.crt,$D/intermediate.crt" NODE_EXTRA_CA_CERTS="$D/root.crt" \
  node scripts/e2e_sin_conexion.mjs "$TRAB/e2e" | tee "$TRAB/e2e.out" | tail -30
grep -q '"ok": true' "$TRAB/e2e.out" && echo "PRUEBA 1: OK" || { echo "PRUEBA 1: FALLÓ"; exit 1; }
