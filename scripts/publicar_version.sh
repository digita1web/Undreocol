#!/usr/bin/env bash
# Publica una versión de UndreoCol en GitHub (Releases) y sube el instalador, sin usar la página.
#
#   scripts/publicar_version.sh [etiqueta] [carpeta]
#   ej.: scripts/publicar_version.sh v2026.11.21 ~/UndreoCol-instaladores
#
# Pide un token de GitHub (el mismo "ghp_..." que usa para git push sirve si tiene permiso
# "repo"). El token NO se guarda en ningún lado. Si la versión ya existe, reemplaza los archivos.
set -euo pipefail

REPO="digita1web/Undreocol"
RAMA="acueducto-colombia"
ETIQUETA="${1:-v$(date +%Y.%m.%d)}"
CARPETA="${2:-$HOME/UndreoCol-instaladores}"
ARCHIVOS=("UndreoCol-Instalador.exe" "UndreoCol-Instalador.exe.sha256")

for f in "${ARCHIVOS[@]}"; do
  [ -f "$CARPETA/$f" ] || { echo "No encuentro $CARPETA/$f. Primero arme el instalador: instalacion/construir_instalador.sh $CARPETA"; exit 1; }
done
command -v python3 >/dev/null || { echo "Falta python3"; exit 1; }

read -rsp "Pegue su token de GitHub (no se verá al escribir) y presione Enter: " TOKEN; echo
[ -n "$TOKEN" ] || { echo "No escribió el token."; exit 1; }

api() { curl -fsS -H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.github+json" -H "X-GitHub-Api-Version: 2022-11-28" "$@"; }
campo() { python3 -c "import sys,json; print(json.load(sys.stdin).get('$1',''))"; }

echo "== Comprobando el acceso a $REPO..."
api "https://api.github.com/repos/$REPO" >/dev/null || { echo "El token no tiene acceso al repositorio (necesita permiso «repo» o «Contents: Read and write»)."; exit 1; }

NOTAS="$(cat <<EOF
Instalador de UndreoCol para Windows 10 y 11 (64 bits).

Cómo instalar:
1. Descargue UndreoCol-Instalador.exe.
2. Haga doble clic y siga el asistente.
3. Necesita la clave de licencia de su acueducto. Para obtenerla, comuníquese con Mateo Castro.

Si Windows muestra «Windows protegió su PC», haga clic en «Más información» y luego en «Ejecutar de todas formas».

Huella SHA-256 del instalador: $(cut -d' ' -f1 "$CARPETA/UndreoCol-Instalador.exe.sha256")
EOF
)"
CUERPO="$(ETIQUETA="$ETIQUETA" RAMA="$RAMA" NOTAS="$NOTAS" python3 -c 'import json,os; print(json.dumps({"tag_name": os.environ["ETIQUETA"], "target_commitish": os.environ["RAMA"], "name": "UndreoCol " + os.environ["ETIQUETA"].lstrip("v"), "body": os.environ["NOTAS"], "make_latest": "true"}))')"

echo "== Creando la versión $ETIQUETA..."
if RESP="$(api -X POST "https://api.github.com/repos/$REPO/releases" -d "$CUERPO" 2>/dev/null)"; then
  echo "   Versión creada."
else
  RESP="$(api "https://api.github.com/repos/$REPO/releases/tags/$ETIQUETA")" || { echo "No se pudo crear ni encontrar la versión $ETIQUETA."; exit 1; }
  echo "   La versión ya existía: se reemplazan sus archivos."
fi
ID="$(printf '%s' "$RESP" | campo id)"
URL_PAGINA="$(printf '%s' "$RESP" | campo html_url)"

for f in "${ARCHIVOS[@]}"; do
  # Si ya hay un archivo con ese nombre en la versión, se borra antes de subir el nuevo.
  VIEJO="$(api "https://api.github.com/repos/$REPO/releases/$ID/assets" | NOMBRE="$f" python3 -c 'import sys,json,os; print(next((str(a["id"]) for a in json.load(sys.stdin) if a["name"]==os.environ["NOMBRE"]), ""))')"
  [ -n "$VIEJO" ] && api -X DELETE "https://api.github.com/repos/$REPO/releases/assets/$VIEJO" >/dev/null
  echo "== Subiendo $f ($(du -h "$CARPETA/$f" | cut -f1))..."
  curl -f --progress-bar -o /dev/null \
    -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/octet-stream" \
    --data-binary @"$CARPETA/$f" \
    "https://uploads.github.com/repos/$REPO/releases/$ID/assets?name=$f" \
    || { echo "Falló la subida de $f. Vuelva a ejecutar el comando: reemplaza lo que haya."; exit 1; }
done

echo
echo "LISTO. Versión publicada: $URL_PAGINA"
echo "Descarga directa: https://github.com/$REPO/releases/latest/download/UndreoCol-Instalador.exe"
