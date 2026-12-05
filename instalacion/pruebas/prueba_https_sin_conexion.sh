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
instalar_prueba "$PAQ" "$A" -ArchivoResumen "$TRAB/resumen.txt" | tee "$TRAB/instalacion.out" | grep -E "Paso|LISTO|ERROR|Contraseña|Dirección|Huella" || true
CLAVE="$(grep -oP 'Contraseña temporal:\s+\K\S+' "$TRAB/instalacion.out")"
echo "$CLAVE" > "$TRAB/clave-admin.txt"
esperar_https "$A" || { echo "El servidor HTTPS no responde"; exit 1; }
IP="$(ip_local)"; D="$(ca_dir "$A")"

grep -q "Contraseña temporal:     $CLAVE" "$TRAB/resumen.txt" && grep -q "https://$IP:$HTTPS_PUERTO" "$TRAB/resumen.txt" \
  && echo "El resumen para el instalador .exe trae la dirección y la contraseña temporal" || { echo "Resumen incorrecto"; cat "$TRAB/resumen.txt"; exit 1; }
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
