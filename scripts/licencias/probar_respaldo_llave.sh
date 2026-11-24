#!/usr/bin/env bash
# Prueba la copia cifrada de la llave maestra (respaldar_llave.sh) y su restauración
# (restaurar_llave.sh) con una llave de PRUEBA en carpetas temporales. Nunca toca la real.
#   scripts/licencias/probar_respaldo_llave.sh
set -uo pipefail
AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
S="$(mktemp -d)"; trap 'rm -rf "$S"' EXIT
fallas=0
ok() { echo "  ✔ $*"; }
bad() { echo "  ✘ $*"; fallas=$((fallas + 1)); }
F='Kp7m-Lx3q-Wr9t-Hn4c-Bv8z-Qd2e'
mkdir -p "$S/usb1" "$S/usb2"
HOME="$S/home" php "$AQUI/licencia.php" crear-llaves >/dev/null; echo "a,b" > "$S/home/.undreocol/licencias.csv"
respaldar() { UNDREOCOL_DIR="$1" RESPALDO_PRUEBA="${3:-1}" RESPALDO_FRASE="$F" RESPALDO_RESPUESTAS="$2" "$AQUI/respaldar_llave.sh" "$4" > "$S/salida.txt" 2>&1; }
restaurar() { UNDREOCOL_DIR="$1" RESPALDO_FRASE="$2" bash "$3/UndreoCol-llave-maestra/restaurar_llave.sh" > "$S/salida.txt" 2>&1; }
LLAVE="$(tr -d '\n' < "$S/home/.undreocol/licencia-privada.key")"

echo "== Copia"
respaldar "$S/home/.undreocol" "s," 1 "$S/usb1" && grep -q "IDÉNTICA" "$S/salida.txt" && grep -q "NO se abre con una frase equivocada" "$S/salida.txt" && ok "primera USB: cifrada y comprobada" || bad "primera USB"
grep -rqF "$LLAVE" "$S/usb1" && bad "la llave quedó en claro en la USB" || ok "la llave NO está en claro en la USB"
grep -rqF "$F" "$S/usb1" && bad "la frase quedó en la USB" || ok "la frase NO está en la USB"
gpg --list-packets --batch --pinentry-mode loopback --passphrase "$F" "$S/usb1/UndreoCol-llave-maestra/llave-maestra.key.gpg" 2>&1 | grep -q "cipher 9.*s2k 3, hash 10" && ok "AES-256, derivación SHA-512 iterada" || bad "cifrado distinto del esperado"
respaldar "$S/home/.undreocol" "n," 1 "$S/usb2" && ok "segunda USB con la misma frase" || bad "segunda USB"
respaldar "$S/home/.undreocol" "N," 1 "$S/usb1" && bad "reemplazó una copia sin permiso" || ok "no reemplaza una copia sin permiso"
mkdir -p "$S/ajena"; HOME="$S/ajena" php "$AQUI/licencia.php" crear-llaves >/dev/null
UNDREOCOL_DIR="$S/ajena/.undreocol" RESPALDO_FRASE="$F" RESPALDO_RESPUESTAS="s," "$AQUI/respaldar_llave.sh" "$S/usb1" > "$S/salida.txt" 2>&1 && bad "respaldó una llave que no es la de UndreoCol" || { grep -q "NO corresponde" "$S/salida.txt" && ok "una llave que no es la de UndreoCol no se respalda"; }

echo "== Restauración"
restaurar "$S/pc1" "$F" "$S/usb2" && [ "$(tr -d '\n' < "$S/pc1/licencia-privada.key")" = "$LLAVE" ] && ok "restaurada e idéntica" || bad "no restauró"
[ "$(stat -c '%a' "$S/pc1/licencia-privada.key" 2>/dev/null)" = 600 ] && ok "permisos 600" || bad "permisos"
restaurar "$S/pc2" "frase-equivocada-123456" "$S/usb1" && bad "abrió con frase equivocada" || { grep -q "no es correcta" "$S/salida.txt" && ok "frase equivocada: rechazada"; }
cp -r "$S/usb1" "$S/mala"; echo x >> "$S/mala/UndreoCol-llave-maestra/llave-maestra.key.gpg"
restaurar "$S/pc3" "$F" "$S/mala" && bad "aceptó un archivo dañado" || ok "archivo dañado: rechazado"
restaurar "$S/ajena/.undreocol" "$F" "$S/usb1" && bad "pisó otra llave" || { grep -q "OTRA llave" "$S/salida.txt" && ok "no pisa otra llave sin --reemplazar"; }

[ "$fallas" = 0 ] && echo "PRUEBA DE LA COPIA DE LA LLAVE: OK" || { echo "FALLARON $fallas"; exit 1; }
