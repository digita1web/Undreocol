#!/usr/bin/env bash
# Publica una versión de UndreoCol en GitHub (Releases), sin usar la página.
#
#   scripts/publicar_version.sh vAAAA.MM.DD [carpeta] [--instalador | --sin-instalador]
#   ej.: scripts/publicar_version.sh v2026.11.24-2
#
# Dos publicaciones distintas (así cada versión sube ~26 MB y no ~130 MB):
#   1. La VERSIÓN (v...): solo la actualización automática (UndreoCol-Actualizacion.zip y su
#      manifiesto firmado). Es la «más reciente»: de ahí se actualizan los PC instalados.
#   2. El INSTALADOR (etiqueta fija «instalador»): UndreoCol-Instalador.exe (~100 MB: casi
#      todo son PHP, Caddy, restic y Visual C++, que casi nunca cambian). La página lo descarga
#      de ahí. Se vuelve a subir SOLO si cambió algo de la instalación desde el último
#      publicado (scripts de instalación, programas incluidos, licencia) o con --instalador.
#      Un PC instalado con un instalador algo viejo se pone al día solo (Ajustes → Actualizaciones).
#
# Pide un token de GitHub (permiso «repo» o «Contents: Read and write»). NO se guarda.
# Seguro ante cortes (T37, T38, T40): la versión se crea como BORRADOR, los archivos suben con
# reintentos, se comprueba la huella SHA-256 en GitHub y solo entonces se publica. El
# instalador se reemplaza sin dejar la descarga rota: se sube con otro nombre, se comprueba y
# recién ahí se cambia por el anterior. Si algo falla, basta volver a ejecutar el mismo comando.
set -euo pipefail

REPO="digita1web/Undreocol"
RAMA="acueducto-colombia"
ETIQUETA_INSTALADOR="instalador"
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ETIQUETA=""; CARPETA="$HOME/UndreoCol-instaladores"; MODO_INSTALADOR="auto"
for a in "$@"; do
  case "$a" in
    --instalador) MODO_INSTALADOR="si" ;;
    --sin-instalador) MODO_INSTALADOR="no" ;;
    v*) ETIQUETA="$a" ;;
    *) CARPETA="$a" ;;
  esac
done
ETIQUETA="${ETIQUETA:-v$(date +%Y.%m.%d)}"
API="https://api.github.com/repos/$REPO"
# Lo que usa una instalación NUEVA (si cambia, hay que volver a subir el instalador).
RUTAS_INSTALADOR=(instalacion/exe instalacion/windows/versiones.psd1 instalacion/windows/plantillas
  instalacion/windows/scripts/instalar.ps1 instalacion/windows/scripts/comun.ps1 instalacion/windows/scripts/servidor.ps1
  instalacion/windows/scripts/restaurar.ps1 instalacion/windows/scripts/copias.ps1 instalacion/windows/scripts/configurar-copias.ps1
  instalacion/construir_instalador.sh LICENSE)

for f in UndreoCol-Actualizacion.zip UndreoCol-Actualizacion.json UndreoCol-Instalador.exe UndreoCol-Instalador.exe.sha256; do
  [ -f "$CARPETA/$f" ] || { echo "No encuentro $CARPETA/$f. Primero arme el instalador: instalacion/construir_instalador.sh $CARPETA"; exit 1; }
done
command -v python3 >/dev/null || { echo "Falta python3"; exit 1; }
HUELLA_EXE="$(sha256sum "$CARPETA/UndreoCol-Instalador.exe" | cut -d' ' -f1)"
grep -q "$HUELLA_EXE" "$CARPETA/UndreoCol-Instalador.exe.sha256" || { echo "El .sha256 no corresponde al .exe de $CARPETA. Vuelva a armar el instalador."; exit 1; }
# El manifiesto debe describir ESTE paquete (si no, los PC descartarían la actualización).
HUELLA_ZIP="$(sha256sum "$CARPETA/UndreoCol-Actualizacion.zip" | cut -d' ' -f1)"
VERSION="$(python3 - "$CARPETA/UndreoCol-Actualizacion.json" "$HUELLA_ZIP" <<'PY'
import base64, json, sys
partes = open(sys.argv[1]).read().strip().split('.')
d = json.loads(base64.urlsafe_b64decode(partes[1] + '=' * (-len(partes[1]) % 4)))
assert partes[0] == 'UNDREOCOLACT1' and d['sha256'] == sys.argv[2], 'distinto'
print(d['version'])
PY
)" || { echo "El manifiesto no corresponde al paquete de $CARPETA. Vuelva a armar el instalador."; exit 1; }
COMMIT="${VERSION##*-}"   # «2026.11.24-635ad57» → 635ad57 (con «-sin-commit» no hay commit fiable)
echo "== Versión $VERSION"

read -rsp "Pegue su token de GitHub (no se verá al escribir) y presione Enter: " TOKEN; echo
[ -n "$TOKEN" ] || { echo "No escribió el token."; exit 1; }

api() { curl -fsS --retry 3 --retry-delay 3 -H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.github+json" -H "X-GitHub-Api-Version: 2022-11-28" "$@"; }
json() { python3 -c "import sys,json; d=json.load(sys.stdin); print($1)"; }
# Consultas con paciencia: con un proxy o una conexión inestable GitHub responde a veces
# 502/408 (T40). Se reintenta 6 veces (10 s entre cada una) antes de rendirse.
consultar() {
  local i out
  for i in 1 2 3 4 5 6; do
    if out="$(api "$1" 2>/dev/null)" && [ -n "$out" ]; then printf '%s' "$out"; return 0; fi
    sleep 10
  done
  return 1
}
sin_conexion() {
  echo; echo "GitHub no responde (conexión inestable). Lo que no terminó quedó sin publicar y la página sigue igual. Espere unos minutos y vuelva a ejecutar el MISMO comando: retoma donde quedó."; exit 1
}
activo() { # $1=id de la versión  $2=nombre → «id digest» del archivo, o vacío
  local lista; lista="$(consultar "$API/releases/$1/assets")" || sin_conexion
  printf '%s' "$lista" | NOMBRE="$2" python3 -c 'import sys,json,os; a=next((a for a in json.load(sys.stdin) if a["name"]==os.environ["NOMBRE"]), None); print((str(a["id"])+" "+(a.get("digest") or "-")) if a else "")'
}
# Sube un archivo a una versión con 5 intentos. $1=id  $2=ruta local  $3=nombre en GitHub.
# Si ya está idéntico, no lo vuelve a subir. Al final comprueba la huella en GitHub.
subir() {
  local id="$1" ruta="$2" nombre="$3" huella viejo digest intento subido="" medio
  huella="$(sha256sum "$ruta" | cut -d' ' -f1)"
  local info; info="$(activo "$id" "$nombre")" || sin_conexion
  read -r viejo digest <<< "$info"
  if [ -n "${viejo:-}" ] && [ "${digest:-}" = "sha256:$huella" ]; then echo "== $nombre ya está subido y es idéntico."; return 0; fi
  [ -n "${viejo:-}" ] && api -X DELETE "$API/releases/assets/$viejo" >/dev/null
  for intento in 1 2 3 4 5; do
    echo "== Subiendo $nombre ($(du -h "$ruta" | cut -f1)), intento $intento de 5..."
    if curl -f --progress-bar -o /dev/null --connect-timeout 30 \
        -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/octet-stream" \
        --data-binary @"$ruta" "https://uploads.github.com/repos/$REPO/releases/$id/assets?name=$nombre"; then
      subido=1; break
    fi
    # Un intento cortado puede dejar un archivo a medias con ese nombre: se borra antes de reintentar.
    sleep 10
    medio="$(activo "$id" "$nombre" 2>/dev/null | cut -d' ' -f1 || true)"
    if [ -n "$medio" ]; then api -X DELETE "$API/releases/assets/$medio" >/dev/null 2>&1 || true; fi
  done
  [ -n "$subido" ] || { echo; echo "No se pudo subir $nombre después de 5 intentos. Revise la conexión y vuelva a ejecutar el mismo comando."; exit 1; }
  info="$(activo "$id" "$nombre")" || sin_conexion
  read -r viejo digest <<< "$info"
  [ "${digest:-}" = "sha256:$huella" ] || { echo "La huella de $nombre en GitHub no coincide con la local. Vuelva a ejecutar el comando."; exit 1; }
}

echo "== Comprobando el acceso a $REPO..."
api "$API" >/dev/null || { echo "El token no tiene acceso al repositorio (necesita permiso «repo» o «Contents: Read and write»)."; exit 1; }
LISTA="$(consultar "$API/releases?per_page=100")" || sin_conexion

# ================================================================ 1. versión (actualización automática)
# También por nombre: al pasar una versión publicada a borrador, GitHub puede cambiarle la
# etiqueta por «untagged-…» (T38); se reconoce por su nombre «UndreoCol AAAA.MM.DD».
ID="$(printf '%s' "$LISTA" | ETIQUETA="$ETIQUETA" python3 -c 'import sys,json,os; e=os.environ["ETIQUETA"]; print(next((str(r["id"]) for r in json.load(sys.stdin) if r["tag_name"]==e or r["name"]=="UndreoCol "+e.lstrip("v")), ""))')"
ETIQUETA_VIEJA="$(printf '%s' "$LISTA" | ID="$ID" python3 -c 'import sys,json,os; print(next((r["tag_name"] for r in json.load(sys.stdin) if str(r["id"])==os.environ["ID"]), ""))')"
NOTAS="Actualización de UndreoCol $VERSION.

Los PC con UndreoCol la reciben solos: Ajustes → Actualizaciones → «Actualizar ahora» (o de noche, si está activado).
Para instalar en un PC nuevo, descargue el instalador desde https://digita1web.github.io/Undreocol/"
if [ -n "$ID" ]; then
  echo "== La versión $ETIQUETA ya existe: se pasa a borrador mientras se suben los archivos."
  api -X PATCH "$API/releases/$ID" -d '{"draft": true}' >/dev/null
else
  echo "== Creando la versión $ETIQUETA (borrador)..."
  CUERPO="$(ETIQUETA="$ETIQUETA" RAMA="$RAMA" NOTAS="$NOTAS" python3 -c 'import json,os; print(json.dumps({"tag_name": os.environ["ETIQUETA"], "target_commitish": os.environ["RAMA"], "name": "UndreoCol " + os.environ["ETIQUETA"].lstrip("v"), "body": os.environ["NOTAS"], "draft": True}))')"
  ID="$(api -X POST "$API/releases" -d "$CUERPO" | json 'd["id"]')"
fi
subir "$ID" "$CARPETA/UndreoCol-Actualizacion.zip" "UndreoCol-Actualizacion.zip"
subir "$ID" "$CARPETA/UndreoCol-Actualizacion.json" "UndreoCol-Actualizacion.json"
PUBLICAR="$(ETIQUETA="$ETIQUETA" RAMA="$RAMA" python3 -c 'import json,os; print(json.dumps({"draft": False, "make_latest": "true", "tag_name": os.environ["ETIQUETA"], "target_commitish": os.environ["RAMA"], "name": "UndreoCol " + os.environ["ETIQUETA"].lstrip("v")}))')"
URL_VERSION="$(api -X PATCH "$API/releases/$ID" -d "$PUBLICAR" | json 'd["html_url"]')"
if [[ "${ETIQUETA_VIEJA:-}" == untagged-* ]]; then
  api -X DELETE "$API/git/refs/tags/$ETIQUETA_VIEJA" >/dev/null 2>&1 && echo "== Se borró la etiqueta sobrante $ETIQUETA_VIEJA." || true
fi
echo "== Versión publicada: los PC ya pueden actualizarse ($URL_VERSION)."

# ================================================================ 2. instalador (solo si hace falta)
IDI="$(printf '%s' "$LISTA" | python3 -c 'import sys,json; print(next((str(r["id"]) for r in json.load(sys.stdin) if r["tag_name"]=="'"$ETIQUETA_INSTALADOR"'"), ""))')"
ANTERIOR=""; [ -n "$IDI" ] && ANTERIOR="$(printf '%s' "$LISTA" | python3 -c 'import sys,json,re; r=next((r for r in json.load(sys.stdin) if r["tag_name"]=="'"$ETIQUETA_INSTALADOR"'"), {}); m=re.search(r"Commit: ([0-9a-f]{7,40})", r.get("body") or ""); print(m.group(1) if m else "")')"
HACE_FALTA="no"; MOTIVO=""
if [ "$MODO_INSTALADOR" = "si" ]; then HACE_FALTA="si"; MOTIVO="se pidió con --instalador"
elif [ "$MODO_INSTALADOR" = "no" ]; then MOTIVO="se pidió no subirlo"
elif [ -z "$IDI" ]; then HACE_FALTA="si"; MOTIVO="todavía no hay instalador publicado aparte"
elif [ -z "$ANTERIOR" ] || ! git -C "$RAIZ" cat-file -e "$ANTERIOR^{commit}" 2>/dev/null || [[ "$VERSION" == *sin-commit* ]] || ! git -C "$RAIZ" cat-file -e "$COMMIT^{commit}" 2>/dev/null; then
  HACE_FALTA="si"; MOTIVO="no se puede saber qué cambió desde el instalador publicado"
elif ! git -C "$RAIZ" diff --quiet "$ANTERIOR" "$COMMIT" -- "${RUTAS_INSTALADOR[@]}"; then
  HACE_FALTA="si"; MOTIVO="cambió la instalación: $(git -C "$RAIZ" diff --name-only "$ANTERIOR" "$COMMIT" -- "${RUTAS_INSTALADOR[@]}" | head -3 | tr '\n' ' ')"
else MOTIVO="la instalación no cambió desde $ANTERIOR (los PC nuevos se ponen al día solos)"
fi
echo "== Instalador: $([ "$HACE_FALTA" = si ] && echo "SE SUBE" || echo "no hace falta subirlo") — $MOTIVO."

if [ "$HACE_FALTA" = "si" ]; then
  CUERPO_I="Instalador de UndreoCol para Windows 10 y 11 (64 bits).

Versión: $VERSION
Commit: $COMMIT
Huella SHA-256: $HUELLA_EXE

Cómo instalar: descargue UndreoCol-Instalador.exe, haga doble clic y siga el asistente. Necesita el correo y la contraseña de su acueducto (o la licencia que le entregó Mateo Castro).
Si Windows muestra «Windows protegió su PC»: «Más información» → «Ejecutar de todas formas».
Después de instalar, el sistema se actualiza solo a la versión más reciente (Ajustes → Actualizaciones)."
  if [ -z "$IDI" ]; then
    echo "== Creando la publicación fija del instalador (etiqueta «$ETIQUETA_INSTALADOR»)..."
    C="$(RAMA="$RAMA" CUERPO="$CUERPO_I" python3 -c 'import json,os; print(json.dumps({"tag_name": "'"$ETIQUETA_INSTALADOR"'", "target_commitish": os.environ["RAMA"], "name": "UndreoCol · Instalador", "body": os.environ["CUERPO"], "draft": False, "make_latest": "false"}))')"
    IDI="$(api -X POST "$API/releases" -d "$C" | json 'd["id"]')"
  fi
  # Reemplazo sin dejar la descarga rota: se sube como «-nuevo», se comprueba y se renombra.
  INFO="$(activo "$IDI" "UndreoCol-Instalador.exe")" || sin_conexion
  read -r VIEJO DIGEST <<< "$INFO"
  if [ "${DIGEST:-}" != "sha256:$HUELLA_EXE" ]; then
    subir "$IDI" "$CARPETA/UndreoCol-Instalador.exe" "UndreoCol-Instalador-nuevo.exe"
    [ -n "${VIEJO:-}" ] && api -X DELETE "$API/releases/assets/$VIEJO" >/dev/null
    INFO="$(activo "$IDI" "UndreoCol-Instalador-nuevo.exe")" || sin_conexion
    read -r NUEVO _ <<< "$INFO"
    api -X PATCH "$API/releases/assets/$NUEVO" -d '{"name": "UndreoCol-Instalador.exe"}' >/dev/null
  else
    echo "== UndreoCol-Instalador.exe ya está publicado y es idéntico."
  fi
  subir "$IDI" "$CARPETA/UndreoCol-Instalador.exe.sha256" "UndreoCol-Instalador.exe.sha256"
  INFO="$(activo "$IDI" "UndreoCol-Instalador.exe")" || sin_conexion
  read -r _ DIGEST <<< "$INFO"
  [ "${DIGEST:-}" = "sha256:$HUELLA_EXE" ] || { echo "El instalador publicado no coincide con el local. Vuelva a ejecutar el comando."; exit 1; }
  C="$(CUERPO="$CUERPO_I" python3 -c 'import json,os; print(json.dumps({"body": os.environ["CUERPO"], "make_latest": "false"}))')"
  api -X PATCH "$API/releases/$IDI" -d "$C" >/dev/null
  echo "== Instalador publicado y comprobado ($HUELLA_EXE)."
fi

echo
echo "LISTO."
echo "  Versión (actualización automática): $URL_VERSION"
echo "  Descarga del instalador: https://github.com/$REPO/releases/download/$ETIQUETA_INSTALADOR/UndreoCol-Instalador.exe"
