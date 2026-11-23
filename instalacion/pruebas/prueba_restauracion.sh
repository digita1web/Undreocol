#!/usr/bin/env bash
# PRUEBA 2 — Copia cifrada (USB + "R2") y RESTAURACIÓN REAL en un "PC nuevo".
# Usa la instancia A que dejó la prueba 1 (con lecturas, fotos y un conflicto).
#
#   instalacion/pruebas/prueba_restauracion.sh <paquete> <carpeta-de-trabajo>
#
# El "R2" es un servidor compatible con S3 local (rclone serve s3): comprueba que el
# cliente S3 de restic funciona, NO que la cuenta real de Cloudflare esté bien creada.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/comun.sh"
requerir rclone
PAQ="${1:?Uso: $0 <paquete> <trabajo>}"; TRAB="$(realpath -m "${2:?Falta la carpeta de trabajo}")"
A="$TRAB/A"; B="$TRAB/B"; USB="$TRAB/usb"; S3="$TRAB/s3"
[ -f "$A/datos/database.sqlite" ] || { echo "Primero corra prueba_https_sin_conexion.sh"; exit 2; }
IP="$(ip_local)"; PS_BASE=(pwsh -NoProfile -File)
ok() { echo "  ✔ $*"; }
bad() { echo "  ✘ $*"; exit 1; }

echo "== 0. Datos de referencia (instancia A)"
( cd "$A/app/be" && php artisan undreocol:verificar ) | tee "$TRAB/ref-verificar.txt"
( cd "$A/datos/storage/app" && find . -type f -name '*.jpg' -exec sha256sum {} + | sort -k2 ) > "$TRAB/ref-fotos.txt"
FOTOS=$(wc -l < "$TRAB/ref-fotos.txt"); [ "$FOTOS" -ge 2 ] || bad "A debería tener fotos de la prueba 1"; ok "$FOTOS fotos de referencia"
sha256sum "$(ca_dir "$A")/root.crt" | cut -d' ' -f1 > "$TRAB/ref-ca.txt"
grep '^APP_KEY=' "$A/app/be/.env" > "$TRAB/ref-appkey.txt"

echo "== 1. Servidor S3 de prueba (como R2) y configuración de las copias"
pkill -f "rclone serve s3.*$S3" 2>/dev/null || true
rm -rf "$S3" "$USB" "$TRAB/B" "$TRAB/C"; mkdir -p "$S3/undreocol-copias" "$USB"
rclone serve s3 --addr 127.0.0.1:19000 --auth-key AKPRUEBA,SKPRUEBA "$S3" >"$TRAB/s3.log" 2>&1 &
S3PID=$!; trap 'kill $S3PID 2>/dev/null || true' EXIT; sleep 2
# Con ventana (como el encargado): responde «n» a la nube → solo USB, sin error.
printf 'UNDREOCOL\nn\n\n\n\n' | pwsh -NoProfile -File "$A/scripts/configurar-copias.ps1" -Raiz "$A" -HerramientasDelSistema -UsbRuta "$USB" > "$TRAB/config-sin-nube.out" 2>&1 \
  && python3 -c 'import json,sys; c=json.load(open(sys.argv[1],encoding="utf-8-sig")); sys.exit(0 if c["usar_usb"] and not c["usar_r2"] else 1)' "$A/datos/config/copias.json" \
  && grep -q "Sin nube" "$TRAB/config-sin-nube.out" && ok "la nube es opcional: respondiendo «n», las copias quedan solo en la USB" || { tail -20 "$TRAB/config-sin-nube.out"; bad "no se pudo configurar sin nube"; }
pwsh -NoProfile -File "$A/scripts/configurar-copias.ps1" -Raiz "$A" -HerramientasDelSistema -NoPreguntar \
  -UsbRuta "$USB" -R2Cuenta prueba -R2Bucket undreocol-copias -R2Endpoint http://127.0.0.1:19000 \
  -R2AccessKey AKPRUEBA -R2SecretKey SKPRUEBA | tee "$TRAB/config-copias.out" | grep -E "Funciona|FALLÓ|No disponible|CLAVE" || true
CLAVE="$(tr -d '\n' < "$A/datos/config/restic.clave")"; [ ${#CLAVE} -eq 24 ] && ok "clave de cifrado generada (24 caracteres) y guardada solo en datos/config" || bad "clave"
stat -c '%a' "$A/datos/config/restic.clave" "$A/datos/config/r2.env" | tr '\n' ' '; echo "(permisos de los archivos con claves)"

echo "== 2. Copia (dos veces) a USB y R2"
pwsh -NoProfile -File "$A/scripts/respaldar.ps1" -Raiz "$A" -HerramientasDelSistema -Motivo prueba1 > "$TRAB/copia1.out" 2>&1 && ok "copia 1 terminó con código 0" || { tail -30 "$TRAB/copia1.out"; bad "copia 1 falló"; }
pwsh -NoProfile -File "$A/scripts/respaldar.ps1" -Raiz "$A" -HerramientasDelSistema -Motivo prueba2 > "$TRAB/copia2.out" 2>&1 && ok "copia 2 terminó con código 0" || { tail -30 "$TRAB/copia2.out"; bad "copia 2 falló"; }
grep -E "Resumen|Listo|Destino" "$TRAB/copia1.out" | cut -c1-200
[ ! -e "$A/datos/copia-temporal" ] && ok "la carpeta temporal (base sin cifrar) no queda en el disco" || bad "quedó copia-temporal"
export RESTIC_PASSWORD_FILE="$A/datos/config/restic.clave"
echo "  instantáneas en la USB:"; RESTIC_REPOSITORY="$USB/UndreoCol-copias" restic snapshots --compact 2>&1 | tail -6
echo "  instantáneas en 'R2':";  AWS_ACCESS_KEY_ID=AKPRUEBA AWS_SECRET_ACCESS_KEY=SKPRUEBA RESTIC_REPOSITORY="s3:http://127.0.0.1:19000/undreocol-copias" restic snapshots --compact 2>&1 | tail -6

echo "== 3. Cifrado: nada legible dentro de los repositorios; clave equivocada = no abre"
for repo in "$USB/UndreoCol-copias" "$S3/undreocol-copias"; do
  if grep -rqa -e "SQLite format 3" -e "Casa Uno" -e "JFIF" -e "undreocol-api" -e "APP_KEY" "$repo"; then bad "hay texto legible en $repo"; fi
done; ok "sin 'SQLite format 3', ni nombres de suscriptores, ni JPEG, ni .env legibles en ninguno de los dos repositorios"
echo "clave-equivocada-123" > "$TRAB/mala.clave"
if RESTIC_PASSWORD_FILE="$TRAB/mala.clave" RESTIC_REPOSITORY="$USB/UndreoCol-copias" restic snapshots >/dev/null 2>&1; then bad "abrió con clave equivocada"; else ok "con una clave equivocada no se abre"; fi
unset RESTIC_PASSWORD_FILE

echo "== 4. PC nuevo: se apaga A y se instala + restaura desde 'R2' en B (misma IP y puertos)"
detener_prueba "$A"
pwsh -NoProfile -File "$PAQ/scripts/instalar.ps1" -Raiz "$B" -HerramientasDelSistema -NoPreguntar -Restaurar -SinCopias \
  -Ip "$IP" -PuertoHttps $HTTPS_PUERTO -PuertoHttp $HTTP_PUERTO -ModoPhp http \
  -Origen r2 -R2Cuenta prueba -R2Bucket undreocol-copias -R2Endpoint http://127.0.0.1:19000 \
  -R2AccessKey AKPRUEBA -R2SecretKey SKPRUEBA -Clave "$CLAVE" > "$TRAB/restaurar.out" 2>&1 && ok "instalar -Restaurar terminó con código 0" || { tail -40 "$TRAB/restaurar.out"; bad "restauración falló"; }
grep -E "igual|DISTINTO|coinciden" "$TRAB/restaurar.out"

echo "== 5. Verificación en B"
esperar_https "$B" || bad "B no responde por HTTPS"
( cd "$B/app/be" && php artisan undreocol:verificar ) > "$TRAB/b-verificar.txt"
diff "$TRAB/ref-verificar.txt" "$TRAB/b-verificar.txt" && ok "cifras idénticas (usuarios, suscriptores, lecturas, facturas, pagos, fotos, migraciones)"
( cd "$B/datos/storage/app" && find . -type f -name '*.jpg' -exec sha256sum {} + | sort -k2 ) > "$TRAB/b-fotos.txt"
diff "$TRAB/ref-fotos.txt" "$TRAB/b-fotos.txt" && ok "las $FOTOS fotos son idénticas byte a byte (SHA-256)"
[ "$(sha256sum "$(ca_dir "$B")/root.crt" | cut -d' ' -f1)" = "$(cat "$TRAB/ref-ca.txt")" ] && ok "la CA raíz es la misma: los celulares NO necesitan reinstalar el certificado" || bad "la CA cambió"
grep -qxF "$(cat "$TRAB/ref-appkey.txt")" "$B/app/be/.env" && ok "APP_KEY restaurada" || bad "APP_KEY distinta"
! grep -q "^INITIAL_ADMIN_PASSWORD=.\+" "$B/app/be/.env" && ok "sin contraseña inicial en el .env"
# La API de B, con la CA de A (la que ya tienen los celulares), y el login del administrador con la contraseña CAMBIADA en la prueba 1
RAIZCA="$(ca_dir "$A")/root.crt"
c -s --cacert "$RAIZCA" "https://$IP:$HTTPS_PUERTO/api/health" | grep -q '"status":"ok"' && ok "B responde por HTTPS con el certificado que ya tenían los celulares"
TOKEN=$(c -s --cacert "$RAIZCA" -H 'Content-Type: application/json' -H 'Accept: application/json' -d '{"login":"admin","password":"Admin-Offline-1"}' "https://$IP:$HTTPS_PUERTO/api/auth/login" | python3 -c 'import sys,json; print(json.load(sys.stdin).get("token",""))')
[ -n "$TOKEN" ] && ok "el administrador inicia sesión en B con SU contraseña (la base es la misma)" || bad "login en B"
CID=$(c -s --cacert "$RAIZCA" -H "Authorization: Bearer $TOKEN" -H 'Accept: application/json' "https://$IP:$HTTPS_PUERTO/api/admin/meter-reading-conflicts" | python3 -c 'import sys,json; d=json.load(sys.stdin); d=d.get("data",d); print(d[0]["id"])')
TIPO=$(c -s -o "$TRAB/foto-b.jpg" -w '%{content_type} %{size_download}' --cacert "$RAIZCA" -H "Authorization: Bearer $TOKEN" "https://$IP:$HTTPS_PUERTO/api/admin/meter-reading-conflicts/$CID/photo")
echo "  foto del conflicto desde B: $TIPO"; case "$TIPO" in image/*) ok "el administrador abre la foto restaurada";; *) bad "no abrió la foto";; esac
cmp "$TRAB/foto-b.jpg" "$(find "$A/datos/storage/app" -name '*.jpg' | while read f; do cmp -s "$f" "$TRAB/foto-b.jpg" && echo "$f" && break; done)" && ok "y es idéntica a la original de A"

echo "PRUEBA 2: OK"
