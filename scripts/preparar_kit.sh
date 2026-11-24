#!/usr/bin/env bash
# Prepara (o actualiza) el KIT DEL TÉCNICO de UndreoCol en una memoria USB.
#
#   scripts/preparar_kit.sh                 (busca la USB conectada)
#   scripts/preparar_kit.sh /media/oem/MI-USB
#
# Copia el instalador (comprobando su huella), el programa del kit, la guía y las
# carpetas «licencias» y «acueductos». Conserva lo que ya haya en esas dos carpetas.
# Se niega a usar la USB de la llave maestra o una USB llamada «UNDREOCOL» (ese nombre es
# el de las USB de copias de los acueductos).
set -euo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
INSTALADORES="${INSTALADORES:-$HOME/UndreoCol-instaladores}"
REPO="digita1web/Undreocol"
paso() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
falla() { printf '\n\033[31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }

paso "1. Memoria USB"
DESTINO="${1:-}"
if [ -z "$DESTINO" ]; then
  mapfile -t USBS < <(lsblk -J -o NAME,RM,TRAN,SIZE,LABEL,MOUNTPOINTS 2>/dev/null | python3 -c '
import json, sys
def recorrer(ds, usb=False):
    for d in ds:
        es = usb or d.get("rm") in (True, "1") or d.get("tran") == "usb"
        for m in d.get("mountpoints") or []:
            if es and m and m.startswith(("/media/", "/run/media/", "/mnt/")):
                print(m + "|" + (d.get("label") or "") + "|" + str(d.get("size")))
        recorrer(d.get("children") or [], es)
recorrer(json.load(sys.stdin)["blockdevices"])')
  [ ${#USBS[@]} -gt 0 ] || falla "No encuentro ninguna USB conectada y abierta. Conéctela, ábrala una vez en el explorador y repita."
  if [ ${#USBS[@]} -eq 1 ]; then DESTINO="${USBS[0]%%|*}"
  else
    for i in "${!USBS[@]}"; do IFS='|' read -r m l t <<< "${USBS[$i]}"; echo "  $((i + 1)). $m ($l, $t)"; done
    read -r -p "¿Cuál es la USB del kit? (número): " n
    [[ "$n" =~ ^[0-9]+$ ]] && [ "$n" -ge 1 ] && [ "$n" -le ${#USBS[@]} ] || falla "Opción no válida."
    DESTINO="${USBS[$((n - 1))]%%|*}"
  fi
fi
[ -d "$DESTINO" ] && [ -w "$DESTINO" ] || falla "No se puede escribir en $DESTINO."
[ -e "$DESTINO/UndreoCol-llave-maestra" ] && falla "Esa es la USB de la LLAVE MAESTRA. El kit va en OTRA USB: la de la llave no sale de su casa."
ETIQUETA="$(lsblk -no LABEL "$(findmnt -no SOURCE --target "$DESTINO" 2>/dev/null || echo /dev/null)" 2>/dev/null | head -1 || true)"
[ "${ETIQUETA^^}" = "UNDREOCOL" ] && falla "La USB se llama «UNDREOCOL»: ese nombre es el de las USB de copias de los acueductos y el sistema guardaría ahí sus copias. Cámbiele el nombre (por ejemplo UNDREO-KIT: el formato FAT admite hasta 11 letras) y repita."
echo "Kit en: $DESTINO${ETIQUETA:+ ($ETIQUETA)}"

paso "2. Instalador"
EXE="$INSTALADORES/UndreoCol-Instalador.exe"
[ -f "$EXE" ] && [ -f "$EXE.sha256" ] || falla "No está el instalador en $INSTALADORES. Ármelo con instalacion/construir_instalador.sh $INSTALADORES"
HUELLA="$(sha256sum "$EXE" | cut -d' ' -f1)"
grep -q "$HUELLA" "$EXE.sha256" || falla "El instalador de $INSTALADORES no coincide con su .sha256. Ármelo de nuevo."
VERSION="$(for f in "$INSTALADORES"/UndreoCol-Instalador-*.exe; do [ "$(sha256sum "$f" | cut -d' ' -f1)" = "$HUELLA" ] && basename "$f" .exe | sed 's/^UndreoCol-Instalador-//' && break; done)"
VERSION="${VERSION:-desconocida}"
echo "Instalador $VERSION (huella ${HUELLA:0:16}…)"
PUBLICADA="$(curl -fsSL --max-time 20 "https://github.com/$REPO/releases/download/instalador/UndreoCol-Instalador.exe.sha256" 2>/dev/null | cut -d' ' -f1 || true)"
if [ -z "$PUBLICADA" ]; then echo "(sin internet: no se pudo comparar con la versión publicada)"
elif [ "$PUBLICADA" = "$HUELLA" ]; then echo "Es la versión publicada más reciente."
else echo "(Es más nuevo que el de la página: normal si la instalación no cambió y no se volvió a subir; el kit lleva el más reciente.)"; fi

paso "3. Copiando el kit"
mkdir -p "$DESTINO/kit/instalador" "$DESTINO/licencias" "$DESTINO/acueductos"
cp "$RAIZ/instalacion/kit/UndreoCol Kit.bat" "$DESTINO/"
cp "$RAIZ/instalacion/kit/LEAME.txt" "$DESTINO/LEAME.txt"
cp "$RAIZ/instalacion/kit/kit/kit.ps1" "$RAIZ/instalacion/kit/kit/kit-revisiones.ps1" "$DESTINO/kit/"
cp "$RAIZ/instalacion/exe/undreocol.ico" "$DESTINO/kit/undreocol.ico"
cp "$RAIZ/docs/INSTALACION-WINDOWS.md" "$DESTINO/Guía de instalación.md"
cp "$EXE" "$DESTINO/kit/instalador/UndreoCol-Instalador.exe.parcial"
mv -f "$DESTINO/kit/instalador/UndreoCol-Instalador.exe.parcial" "$DESTINO/kit/instalador/UndreoCol-Instalador.exe"
printf '%s  UndreoCol-Instalador.exe\n' "$HUELLA" > "$DESTINO/kit/instalador/UndreoCol-Instalador.exe.sha256"
# Ícono y nombre que muestra Windows para la USB (no ejecuta nada: Windows no abre programas solos desde USB).
printf '[autorun]\r\nicon=kit\\undreocol.ico\r\nlabel=UndreoCol Kit\r\n' > "$DESTINO/autorun.inf"
printf 'UndreoCol · Kit del técnico\r\nVersión del kit: %s\r\nPreparado: %s\r\nInstalador SHA-256: %s\r\n' "$VERSION" "$(date '+%Y-%m-%d %H:%M')" "$HUELLA" > "$DESTINO/UNDREOCOL-KIT.txt"
sync

paso "4. Comprobando la USB"
[ "$(sha256sum "$DESTINO/kit/instalador/UndreoCol-Instalador.exe" | cut -d' ' -f1)" = "$HUELLA" ] || falla "El instalador copiado a la USB no quedó idéntico. Repita (¿USB dañada?)."
echo "Instalador en la USB: idéntico."
N="$(find "$DESTINO/licencias" -maxdepth 1 -name '*.undreocol' | wc -l)"
echo "Licencias en el kit: $N (se agregan descargándolas del panel: «Licencia para instalar sin internet»)."
printf '\n\033[32mKIT LISTO\033[0m (%s). Expulse la USB con «Expulsar» antes de sacarla.\n' "$VERSION"
