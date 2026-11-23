#!/usr/bin/env bash
# Publica una versión de UndreoCol en GitHub (Releases) y sube el instalador, sin usar la página.
#
#   scripts/publicar_version.sh [etiqueta] [carpeta]
#   ej.: scripts/publicar_version.sh v2026.11.22 ~/UndreoCol-instaladores
#
# Pide un token de GitHub (el mismo "ghp_..." de git push sirve si tiene permiso "repo").
# El token NO se guarda en ningún lado.
#
# Seguro ante cortes (lección del 2026-11-22: una subida fallida dejó publicada una versión
# vacía y el botón de descarga de la página dio "Not Found"):
#   1. La versión se crea (o se vuelve) BORRADOR: invisible, la página sigue bajando la anterior.
#   2. Se suben los archivos con reintentos.
#   3. Se comprueba que la huella SHA-256 en GitHub sea la del archivo local.
#   4. Solo entonces se PUBLICA. Si algo falla, basta volver a ejecutar el mismo comando.
set -euo pipefail

REPO="digita1web/Undreocol"
RAMA="acueducto-colombia"
ETIQUETA="${1:-v$(date +%Y.%m.%d)}"
CARPETA="${2:-$HOME/UndreoCol-instaladores}"
# Instalador + actualización automática (paquete y manifiesto firmado; ver UpdateService).
ARCHIVOS=("UndreoCol-Instalador.exe" "UndreoCol-Instalador.exe.sha256" "UndreoCol-Actualizacion.zip" "UndreoCol-Actualizacion.json")
API="https://api.github.com/repos/$REPO"

for f in "${ARCHIVOS[@]}"; do
  [ -f "$CARPETA/$f" ] || { echo "No encuentro $CARPETA/$f. Primero arme el instalador: instalacion/construir_instalador.sh $CARPETA"; exit 1; }
done
command -v python3 >/dev/null || { echo "Falta python3"; exit 1; }
HUELLA_LOCAL="$(sha256sum "$CARPETA/UndreoCol-Instalador.exe" | cut -d' ' -f1)"
grep -q "$HUELLA_LOCAL" "$CARPETA/UndreoCol-Instalador.exe.sha256" || { echo "El .sha256 no corresponde al .exe de $CARPETA. Vuelva a armar el instalador."; exit 1; }
# El manifiesto debe describir ESTE paquete (si no, los PC descartarían la actualización).
HUELLA_ZIP="$(sha256sum "$CARPETA/UndreoCol-Actualizacion.zip" | cut -d' ' -f1)"
python3 - "$CARPETA/UndreoCol-Actualizacion.json" "$HUELLA_ZIP" <<'PY' || { echo "El manifiesto no corresponde al paquete de $CARPETA. Vuelva a armar el instalador."; exit 1; }
import base64, json, sys
partes = open(sys.argv[1]).read().strip().split('.')
d = json.loads(base64.urlsafe_b64decode(partes[1] + '=' * (-len(partes[1]) % 4)))
assert partes[0] == 'UNDREOCOLACT1' and d['sha256'] == sys.argv[2], 'distinto'
print('== Actualización automática: versión', d['version'])
PY

read -rsp "Pegue su token de GitHub (no se verá al escribir) y presione Enter: " TOKEN; echo
[ -n "$TOKEN" ] || { echo "No escribió el token."; exit 1; }

api() { curl -fsS --retry 3 --retry-delay 3 -H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.github+json" -H "X-GitHub-Api-Version: 2022-11-28" "$@"; }
json() { python3 -c "import sys,json; d=json.load(sys.stdin); print($1)"; }
# Consultas a GitHub con paciencia: con un proxy o una conexión inestable GitHub responde a
# veces 502/408. Se reintenta 6 veces (10 s entre cada una) antes de rendirse.
consultar() {
  local i out
  for i in 1 2 3 4 5 6; do
    if out="$(api "$1" 2>/dev/null)" && [ -n "$out" ]; then printf '%s' "$out"; return 0; fi
    sleep 10
  done
  return 1
}
sin_conexion() {
  echo; echo "GitHub no responde (conexión inestable). La versión quedó como BORRADOR y la página sigue descargando la anterior. Espere unos minutos y vuelva a ejecutar el MISMO comando: retoma donde quedó."; exit 1
}

echo "== Comprobando el acceso a $REPO..."
api "$API" >/dev/null || { echo "El token no tiene acceso al repositorio (necesita permiso «repo» o «Contents: Read and write»)."; exit 1; }

NOTAS="$(cat <<EOF
Instalador de UndreoCol para Windows 10 y 11 (64 bits).

Cómo instalar:
1. Descargue UndreoCol-Instalador.exe.
2. Haga doble clic y siga el asistente.
3. Necesita la clave de licencia de su acueducto. Para obtenerla, comuníquese con Mateo Castro.

Si Windows muestra «Windows protegió su PC», haga clic en «Más información» y luego en «Ejecutar de todas formas».

Huella SHA-256 del instalador: $HUELLA_LOCAL
EOF
)"

# 1. Buscar la versión (incluye borradores) o crearla como borrador.
# También por nombre: al pasar una versión publicada a borrador, GitHub puede cambiarle la
# etiqueta por «untagged-…» (T38); se reconoce por su nombre «UndreoCol AAAA.MM.DD».
LISTA="$(consultar "$API/releases?per_page=100")" || sin_conexion
ID="$(printf '%s' "$LISTA" | ETIQUETA="$ETIQUETA" python3 -c 'import sys,json,os; e=os.environ["ETIQUETA"]; print(next((str(r["id"]) for r in json.load(sys.stdin) if r["tag_name"]==e or r["name"]=="UndreoCol "+e.lstrip("v")), ""))')"
ETIQUETA_VIEJA="$(printf '%s' "$LISTA" | ID="$ID" python3 -c 'import sys,json,os; print(next((r["tag_name"] for r in json.load(sys.stdin) if str(r["id"])==os.environ["ID"]), ""))')"
if [ -n "$ID" ]; then
  echo "== La versión $ETIQUETA ya existe: se pasa a borrador mientras se suben los archivos."
  api -X PATCH "$API/releases/$ID" -d '{"draft": true}' >/dev/null
else
  echo "== Creando la versión $ETIQUETA (borrador)..."
  CUERPO="$(ETIQUETA="$ETIQUETA" RAMA="$RAMA" NOTAS="$NOTAS" python3 -c 'import json,os; print(json.dumps({"tag_name": os.environ["ETIQUETA"], "target_commitish": os.environ["RAMA"], "name": "UndreoCol " + os.environ["ETIQUETA"].lstrip("v"), "body": os.environ["NOTAS"], "draft": True}))')"
  ID="$(api -X POST "$API/releases" -d "$CUERPO" | json 'd["id"]')"
fi

# 2. Subir (reemplazando lo que hubiera con el mismo nombre).
for f in "${ARCHIVOS[@]}"; do
  HUELLA_F="$(sha256sum "$CARPETA/$f" | cut -d' ' -f1)"
  ACTUALES="$(consultar "$API/releases/$ID/assets")" || sin_conexion
  read -r VIEJO DIGEST_VIEJO <<< "$(printf '%s' "$ACTUALES" | NOMBRE="$f" python3 -c 'import sys,json,os; a=next((a for a in json.load(sys.stdin) if a["name"]==os.environ["NOMBRE"]), None); print((str(a["id"])+" "+(a.get("digest") or "-")) if a else "")')"
  if [ -n "${VIEJO:-}" ] && [ "${DIGEST_VIEJO:-}" = "sha256:$HUELLA_F" ]; then
    echo "== $f ya está subido y es idéntico: no se vuelve a subir."
    continue
  fi
  [ -n "${VIEJO:-}" ] && api -X DELETE "$API/releases/assets/$VIEJO" >/dev/null
  subido=""
  for intento in 1 2 3 4 5; do
    echo "== Subiendo $f ($(du -h "$CARPETA/$f" | cut -f1)), intento $intento de 5..."
    if curl -f --progress-bar -o /dev/null --connect-timeout 30 \
        -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/octet-stream" \
        --data-binary @"$CARPETA/$f" \
        "https://uploads.github.com/repos/$REPO/releases/$ID/assets?name=$f"; then
      subido=1; break
    fi
    # Un intento cortado puede dejar un archivo a medias con ese nombre: se borra antes de reintentar.
    # Si GitHub no responde ahora, no importa: en el próximo intento se revisa de nuevo.
    sleep 10
    MEDIO="$(consultar "$API/releases/$ID/assets" | NOMBRE="$f" python3 -c 'import sys,json,os; print(next((str(a["id"]) for a in json.load(sys.stdin) if a["name"]==os.environ["NOMBRE"]), ""))' 2>/dev/null || true)"
    if [ -n "$MEDIO" ]; then api -X DELETE "$API/releases/assets/$MEDIO" >/dev/null 2>&1 || true; fi
  done
  [ -n "$subido" ] || { echo; echo "No se pudo subir $f después de 5 intentos. La versión quedó como BORRADOR (la página sigue descargando la anterior). Revise la conexión y vuelva a ejecutar el mismo comando."; exit 1; }
done

# 3. Comprobar la huella en GitHub.
FINALES="$(consultar "$API/releases/$ID/assets")" || sin_conexion
HUELLA_GITHUB="$(printf '%s' "$FINALES" | python3 -c 'import sys,json; print(next((a.get("digest","") for a in json.load(sys.stdin) if a["name"]=="UndreoCol-Instalador.exe"), "").replace("sha256:",""))')"
if [ -n "$HUELLA_GITHUB" ] && [ "$HUELLA_GITHUB" != "$HUELLA_LOCAL" ]; then
  echo "La huella en GitHub ($HUELLA_GITHUB) no coincide con la local ($HUELLA_LOCAL). La versión quedó como BORRADOR. Vuelva a ejecutar el comando."; exit 1
fi
HUELLA_ZIP_GITHUB="$(printf '%s' "$FINALES" | python3 -c 'import sys,json; print(next((a.get("digest","") for a in json.load(sys.stdin) if a["name"]=="UndreoCol-Actualizacion.zip"), "").replace("sha256:",""))')"
if [ -n "$HUELLA_ZIP_GITHUB" ] && [ "$HUELLA_ZIP_GITHUB" != "$HUELLA_ZIP" ]; then
  echo "El paquete de actualización en GitHub no coincide con el local. La versión quedó como BORRADOR. Vuelva a ejecutar el comando."; exit 1
fi

# 4. Publicar.
PUBLICAR="$(ETIQUETA="$ETIQUETA" RAMA="$RAMA" python3 -c 'import json,os; print(json.dumps({"draft": False, "make_latest": "true", "tag_name": os.environ["ETIQUETA"], "target_commitish": os.environ["RAMA"], "name": "UndreoCol " + os.environ["ETIQUETA"].lstrip("v")}))')"
URL_PAGINA="$(api -X PATCH "$API/releases/$ID" -d "$PUBLICAR" | json 'd["html_url"]')"
# Etiqueta «untagged-…» que dejó GitHub: ya no la usa nadie.
if [[ "${ETIQUETA_VIEJA:-}" == untagged-* ]]; then
  api -X DELETE "$API/git/refs/tags/$ETIQUETA_VIEJA" >/dev/null 2>&1 && echo "== Se borró la etiqueta sobrante $ETIQUETA_VIEJA." || true
fi
echo
echo "LISTO. Versión publicada: $URL_PAGINA"
echo "Huella SHA-256 comprobada: $HUELLA_LOCAL"
echo "Descarga directa: https://github.com/$REPO/releases/latest/download/UndreoCol-Instalador.exe"
