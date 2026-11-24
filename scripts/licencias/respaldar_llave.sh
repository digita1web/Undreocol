#!/usr/bin/env bash
# Copia de seguridad PROFESIONAL de la llave maestra de UndreoCol en una memoria USB.
#
# La llave maestra firma las licencias Y las actualizaciones automáticas. Si se pierde, los
# PC de los acueductos no vuelven a aceptar ninguna actualización. Si alguien la roba, puede
# firmar licencias y actualizaciones falsas. Por eso:
#   - va CIFRADA (OpenPGP, AES-256, derivación de clave reforzada) con una frase de
#     seguridad que se escribe en PAPEL y se guarda SEPARADA de la USB;
#   - se comprueba sola: descifra la copia de la USB y verifica que sea idéntica a la llave
#     de este PC y que corresponda a la llave pública que traen los sistemas instalados;
#   - la USB lleva instrucciones (LEAME.txt) y el script para restaurar.
# Recomendado: DOS USB con la misma frase, guardadas en dos lugares distintos.
#
#   scripts/licencias/respaldar_llave.sh               (busca la USB conectada)
#   scripts/licencias/respaldar_llave.sh /media/usuario/MI-USB
set -euo pipefail
AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RAIZ="$(cd "$AQUI/../.." && pwd)"
DIR="${UNDREOCOL_DIR:-$HOME/.undreocol}"
LLAVE="$DIR/licencia-privada.key"
REGISTRO="$DIR/licencias.csv"
BITACORA="$DIR/respaldos-llave.log"
CONFIG="$RAIZ/be/config/licencia.php"
paso() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
falla() { printf '\n\033[31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }
preguntar() { if [ -n "${RESPALDO_RESPUESTAS:-}" ]; then local r="${RESPALDO_RESPUESTAS%%,*}"; RESPALDO_RESPUESTAS="${RESPALDO_RESPUESTAS#*,}"; printf '%s' "$r"; else local r; read -r -p "$1" r; printf '%s' "$r"; fi; }

command -v gpg >/dev/null || falla "Falta gpg (sudo apt install gnupg)."
[ -f "$LLAVE" ] || falla "No hay llave maestra en $LLAVE."

paso "1. Revisando la llave de este PC"
CONTENIDO="$(tr -d '\n\r ' < "$LLAVE")"
PUBLICA="$(printf '%s' "$CONTENIDO" | python3 -c '
import base64, sys
s = sys.stdin.read().strip()
b = base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))
assert len(b) == 64, "no es una llave Ed25519 de libsodium"
print(base64.urlsafe_b64encode(b[32:]).decode().rstrip("="))
')" || falla "El archivo de la llave está dañado (no es una llave Ed25519 de 64 bytes)."
HUELLA="$(printf '%s' "$CONTENIDO" | sha256sum | cut -d' ' -f1)"
if grep -q "'$PUBLICA'" "$CONFIG"; then
  echo "Llave correcta: corresponde a la llave pública de UndreoCol ($PUBLICA)."
elif [ -n "${RESPALDO_PRUEBA:-}" ]; then
  echo "(prueba: llave de prueba, no se compara con be/config/licencia.php)"
else
  falla "Esta llave NO corresponde a la llave pública de be/config/licencia.php. No se respalda una llave equivocada."
fi

paso "2. Memoria USB"
DESTINO="${1:-}"
if [ -z "$DESTINO" ]; then
  # JSON: los nombres con espacios («U MATEO») y los campos vacíos no se confunden.
  mapfile -t USBS < <(lsblk -J -o NAME,RM,TRAN,SIZE,LABEL,MOUNTPOINTS 2>/dev/null | python3 -c '
import json, sys
def recorrer(dispositivos, usb=False):
    for d in dispositivos:
        es_usb = usb or d.get("rm") in (True, "1") or d.get("tran") == "usb"
        for m in d.get("mountpoints") or []:
            if es_usb and m and m.startswith(("/media/", "/run/media/", "/mnt/")):
                print(m + " (" + (d.get("label") or "sin nombre") + ", " + str(d.get("size")) + ")")
        recorrer(d.get("children") or [], es_usb)
recorrer(json.load(sys.stdin)["blockdevices"])')
  [ ${#USBS[@]} -gt 0 ] || falla "No encuentro ninguna memoria USB conectada y abierta. Conéctela, ábrala una vez en el explorador de archivos y repita."
  if [ ${#USBS[@]} -eq 1 ]; then DESTINO="${USBS[0]%% (*}"
  else
    for i in "${!USBS[@]}"; do echo "  $((i + 1)). ${USBS[$i]}"; done
    n="$(preguntar "¿En cuál guardar la copia? (número): ")"
    [[ "$n" =~ ^[0-9]+$ ]] && [ "$n" -ge 1 ] && [ "$n" -le ${#USBS[@]} ] || falla "Opción no válida."
    DESTINO="${USBS[$((n - 1))]%% (*}"
  fi
fi
[ -d "$DESTINO" ] && [ -w "$DESTINO" ] || falla "No se puede escribir en $DESTINO."
COPIA="$DESTINO/UndreoCol-llave-maestra"
echo "Destino: $COPIA"
if [ -e "$COPIA" ]; then
  r="$(preguntar "Ya hay una copia en esa USB. ¿Reemplazarla? (s/N): ")"
  [[ "$r" =~ ^[sS] ]] || falla "No se tocó la copia que ya había."
fi

paso "3. Frase de seguridad"
r="$(preguntar "¿Es la PRIMERA USB (se crea una frase nueva)? (S/n): ")"
if [[ ! "$r" =~ ^[nN] ]]; then
  FRASE="${RESPALDO_FRASE:-$(python3 -c '
import secrets
a = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
print("-".join("".join(secrets.choice(a) for _ in range(4)) for _ in range(6)))')}"
  cat <<EOF

  ┌──────────────────────────────────────────────────────────┐
  │  FRASE DE SEGURIDAD DE LA LLAVE MAESTRA                  │
  │                                                          │
$(printf '  │%*s%s%*s│' 14 '' "$FRASE" $((44 - ${#FRASE})) '')
  │                                                          │
  │  Escríbala AHORA en papel, letra por letra (mayúsculas,  │
  │  minúsculas y guiones cuentan). Guarde el papel en un    │
  │  lugar DISTINTO al de la USB. No la guarde en el PC, ni  │
  │  en el celular, ni la mande por WhatsApp o correo.       │
  │  Sin esta frase la copia NO se puede abrir.              │
  └──────────────────────────────────────────────────────────┘

EOF
  # Se comprueba que quedó bien escrita en el papel: se pide copiarla de vuelta.
  for intento in 1 2 3; do
    if [ -n "${RESPALDO_FRASE:-}" ]; then COPIA_FRASE="$FRASE"; else read -rsp "Escriba la frase TAL COMO LA ANOTÓ en el papel (no se ve): " COPIA_FRASE; echo; fi
    [ "$COPIA_FRASE" = "$FRASE" ] && break
    echo "No coincide con la frase. Revise el papel ($intento de 3)."
    [ "$intento" = 3 ] && falla "No se hizo la copia: la frase del papel no coincide. Repita el proceso."
  done
  [ -z "${RESPALDO_FRASE:-}" ] && clear
  echo "Frase comprobada. La pantalla se limpió para que no quede a la vista."
else
  if [ -n "${RESPALDO_FRASE:-}" ]; then FRASE="$RESPALDO_FRASE"
  else
    read -rsp "Escriba la frase que anotó para la primera USB (no se ve): " FRASE; echo
    read -rsp "Repítala: " OTRA; echo
    [ "$FRASE" = "$OTRA" ] || falla "No coinciden."
  fi
  [ ${#FRASE} -ge 20 ] || falla "Esa no parece la frase (es muy corta)."
fi

paso "4. Cifrando y copiando"
TMP="$(mktemp -d)"; chmod 700 "$TMP"
cerrar() { gpgconf --homedir "$TMP/gpg" --kill gpg-agent >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cerrar EXIT
mkdir -m 700 "$TMP/gpg" "$TMP/copia"
cifrar() { # $1=origen $2=destino — llavero aparte (no deja rastro en el del usuario)
  printf '%s' "$FRASE" | gpg --homedir "$TMP/gpg" --batch --quiet --yes --pinentry-mode loopback --passphrase-fd 0 \
    --symmetric --cipher-algo AES256 --s2k-mode 3 --s2k-digest-algo SHA512 --s2k-count 65011712 \
    --output "$2" "$1"
}
cifrar "$LLAVE" "$TMP/copia/llave-maestra.key.gpg"
[ -f "$REGISTRO" ] && cifrar "$REGISTRO" "$TMP/copia/registro-licencias.csv.gpg"
cp "$AQUI/restaurar_llave.sh" "$TMP/copia/restaurar_llave.sh"
FECHA="$(date '+%Y-%m-%d %H:%M')"
printf 'Huella SHA-256 de la llave maestra (para comprobarla al restaurar; no revela la llave):\n%s\n' "$HUELLA" > "$TMP/copia/huella.txt"
printf 'Llave PÚBLICA de UndreoCol (no es secreta; la traen todos los sistemas instalados):\n%s\n' "$PUBLICA" > "$TMP/copia/llave-publica.txt"
cat > "$TMP/copia/LEAME.txt" <<EOF
UNDREOCOL — COPIA DE SEGURIDAD DE LA LLAVE MAESTRA
==================================================
Propietario: Mateo Castro. Copia hecha el $FECHA.

QUÉ ES
La llave maestra firma las licencias de los acueductos y las actualizaciones
automáticas de UndreoCol. Va CIFRADA: sin la frase de seguridad (escrita en
papel y guardada en OTRO lugar) este archivo no sirve para nada.

NUNCA
- Guarde la frase en esta misma USB, en el PC o en el celular.
- Envíe estos archivos ni la frase por WhatsApp, correo o la nube.
- Preste esta USB.

CÓMO RESTAURAR (PC nuevo, PC dañado, Ubuntu)
1. Conecte esta USB y abra una terminal en esta carpeta.
2. Ejecute:  bash restaurar_llave.sh
3. Escriba la frase del papel. El script comprueba la huella y deja la
   llave en ~/.undreocol/licencia-privada.key.
4. Si también se perdió el registro de licencias manuales:
   gpg --decrypt registro-licencias.csv.gpg > ~/.undreocol/licencias.csv

EN WINDOWS
Instale Gpg4win (gpg4win.org), abra «llave-maestra.key.gpg» con Kleopatra
→ «Decrypt», escriba la frase y compare la huella con huella.txt.

ARCHIVOS
llave-maestra.key.gpg      la llave, cifrada (AES-256, OpenPGP)
registro-licencias.csv.gpg registro de claves manuales emitidas, cifrado
huella.txt                 huella SHA-256 para comprobar la restauración
llave-publica.txt          llave pública (no es secreta)
restaurar_llave.sh         restaura y comprueba la llave
EOF
mkdir -p "$COPIA"
cp "$TMP/copia/"* "$COPIA/"
sync

paso "5. Comprobando la copia de la USB"
mkdir -m 700 "$TMP/verif"
printf '%s' "$FRASE" | gpg --homedir "$TMP/gpg" --batch --quiet --pinentry-mode loopback --passphrase-fd 0 \
  --decrypt --output "$TMP/verif/llave" "$COPIA/llave-maestra.key.gpg" 2>/dev/null || falla "La copia de la USB no se pudo abrir. NO confíe en esta USB: repita el proceso."
[ "$(tr -d '\n\r ' < "$TMP/verif/llave" | sha256sum | cut -d' ' -f1)" = "$HUELLA" ] || falla "La copia de la USB NO es idéntica a la llave. NO confíe en esta USB."
echo "La copia de la USB se abrió con la frase y es IDÉNTICA a la llave de este PC."
if printf 'x' | gpg --homedir "$TMP/gpg" --batch --quiet --pinentry-mode loopback --passphrase-fd 0 --decrypt "$COPIA/llave-maestra.key.gpg" >/dev/null 2>&1; then
  falla "La copia se abre con una frase equivocada: algo anda mal. NO confíe en esta USB."
fi
echo "Y NO se abre con una frase equivocada."
printf '%s  %s  huella %s…\n' "$FECHA" "$COPIA" "${HUELLA:0:16}" >> "$BITACORA"

paso "6. Listo"
cat <<EOF
Copia guardada y comprobada en:
  $COPIA

Ahora:
  1. Expulse la USB con seguridad (clic derecho en la USB → «Expulsar») antes de sacarla.
  2. Guarde la USB bajo llave, y el papel con la frase en OTRO lugar.
  3. Haga la segunda USB: conéctela y ejecute de nuevo este comando
     (responda «n» a «¿Es la PRIMERA USB?» y escriba la misma frase).
Registro de copias hechas: $BITACORA
EOF
