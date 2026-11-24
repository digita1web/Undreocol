#!/usr/bin/env bash
# Restaura la llave maestra de UndreoCol desde una copia cifrada (USB) hecha con
# respaldar_llave.sh. Pide la frase de seguridad escrita en papel, descifra, comprueba la
# huella y la deja en ~/.undreocol/licencia-privada.key (permisos 600).
#
#   bash restaurar_llave.sh                 (desde la carpeta UndreoCol-llave-maestra de la USB)
#   bash restaurar_llave.sh /media/.../UndreoCol-llave-maestra
#
# Necesita gpg (en Ubuntu viene instalado; en Windows: Gpg4win, ver LEAME.txt).
set -euo pipefail
CARPETA="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
DESTINO_DIR="${UNDREOCOL_DIR:-$HOME/.undreocol}"
DESTINO="$DESTINO_DIR/licencia-privada.key"
CIFRADA="$CARPETA/llave-maestra.key.gpg"
falla() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

[ -f "$CIFRADA" ] || falla "No encuentro $CIFRADA. Indique la carpeta UndreoCol-llave-maestra de la USB."
command -v gpg >/dev/null || falla "Falta gpg (en Ubuntu: sudo apt install gnupg)."
HUELLA_ESPERADA="$(grep -oE '[0-9a-f]{64}' "$CARPETA/huella.txt" | head -1 || true)"
[ -n "$HUELLA_ESPERADA" ] || falla "Falta huella.txt en la copia: no se puede comprobar la llave."

if [ -n "${RESPALDO_FRASE:-}" ]; then FRASE="$RESPALDO_FRASE"   # solo pruebas automáticas
else read -rsp "Frase de seguridad (la del papel; no se ve al escribir): " FRASE; echo; fi

TMP="$(mktemp -d)"; chmod 700 "$TMP"
cerrar() { gpgconf --homedir "$TMP/gpg" --kill gpg-agent >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cerrar EXIT
mkdir -m 700 "$TMP/gpg"
printf '%s' "$FRASE" | gpg --homedir "$TMP/gpg" --batch --quiet --pinentry-mode loopback --passphrase-fd 0 \
  --decrypt --output "$TMP/llave" "$CIFRADA" 2>/dev/null || falla "La frase no es correcta (o el archivo está dañado). Revise el papel: mayúsculas, minúsculas y guiones cuentan."
HUELLA="$(tr -d '\n\r ' < "$TMP/llave" | sha256sum | cut -d' ' -f1)"
[ "$HUELLA" = "$HUELLA_ESPERADA" ] || falla "La llave descifrada no coincide con la huella guardada. No se restauró nada."

mkdir -p "$DESTINO_DIR"; chmod 700 "$DESTINO_DIR"
if [ -f "$DESTINO" ]; then
  if [ "$(tr -d '\n\r ' < "$DESTINO" | sha256sum | cut -d' ' -f1)" = "$HUELLA" ]; then
    echo "La llave de este PC ya es exactamente esa. No hay nada que restaurar."; exit 0
  fi
  [ "${2:-}" = "--reemplazar" ] || falla "Ya hay OTRA llave en $DESTINO. No se reemplaza sin --reemplazar (las licencias y actualizaciones dependen de cuál sea)."
  cp "$DESTINO" "$DESTINO.anterior-$(date +%Y%m%d-%H%M%S)"
fi
install -m 600 "$TMP/llave" "$DESTINO"
echo "Llave maestra restaurada en $DESTINO (huella ${HUELLA:0:16}…, comprobada)."
