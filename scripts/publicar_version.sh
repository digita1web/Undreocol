#!/usr/bin/env bash
# Publica una versión de UndreoCol en GitHub (Releases), sin usar la página.
#
#   scripts/publicar_version.sh vAAAA.MM.DD [carpeta] [--instalador | --sin-instalador]
#   ej.: scripts/publicar_version.sh v2026.11.24-2
#   scripts/publicar_version.sh --solo-limpiar   (solo quita instaladores viejos, ver 3.)
#
# Dos publicaciones distintas (así cada versión sube ~26 MB y no ~130 MB):
#   1. La VERSIÓN (v...): solo la actualización automática (UndreoCol-Actualizacion.zip y su
#      manifiesto firmado). Es la «más reciente»: de ahí se actualizan los PC instalados.
#   2. El INSTALADOR (etiqueta fija «instalador»): UndreoCol-Instalador.exe (~100 MB: casi
#      todo son PHP, Caddy, restic y Visual C++, que casi nunca cambian). La página lo descarga
#      de ahí. Se sube con CADA versión nueva (decisión del usuario, 2026-12-05: el botón de
#      la página siempre baja la más reciente). Con --sin-instalador se omite (p. ej. con
#      internet lento: los PC nuevos igual se ponen al día solos en Ajustes → Actualizaciones).
#
#   La APP DEL LECTOR (Android, UndreoCol-Lector.apk, se arma con movil/construir_apk.sh) es opcional:
#   si existe en la carpeta o en movil/salida/, se sube a esa misma publicación fija «instalador»
#   (con su .sha256) después de comprobar su firma con apksigner. La página muestra su botón solo
#   cuando el archivo ya está publicado. Sin APK, todo lo demás se publica igual.
#
# Pide un token de GitHub (permiso «repo» o «Contents: Read and write»). NO se guarda.
# Seguro ante cortes (T37, T38, T40): la versión se crea como BORRADOR, los archivos suben con
# reintentos, se comprueba la huella SHA-256 en GitHub y solo entonces se publica. El
# instalador se reemplaza sin dejar la descarga rota: se sube con otro nombre, se comprueba y
# recién ahí se cambia por el anterior. Si algo falla, basta volver a ejecutar el mismo comando.
#   3. LIMPIEZA: al final quita UndreoCol-Instalador.exe (y su .sha256) de TODAS las demás
#      publicaciones, para que nadie baje un instalador viejo desde «ver todas las versiones»
#      (decisión del usuario, 2026-12-06). Los paquetes de actualización no se tocan.
set -euo pipefail

REPO="digita1web/Undreocol"
RAMA="acueducto-colombia"
ETIQUETA_INSTALADOR="instalador"
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ETIQUETA=""; CARPETA="$HOME/UndreoCol-instaladores"; MODO_INSTALADOR="auto"; SOLO_LIMPIAR=""
for a in "$@"; do
  case "$a" in
    --solo-limpiar) SOLO_LIMPIAR=1 ;;
    --instalador) MODO_INSTALADOR="si" ;;
    --sin-instalador) MODO_INSTALADOR="no" ;;
    v*) ETIQUETA="$a" ;;
    *) CARPETA="$a" ;;
  esac
done
ETIQUETA="${ETIQUETA:-v$(date +%Y.%m.%d)}"
API="https://api.github.com/repos/$REPO"
command -v python3 >/dev/null || { echo "Falta python3"; exit 1; }
if [ -z "$SOLO_LIMPIAR" ]; then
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
fi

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

# Quita los instaladores de todas las publicaciones menos la fija «instalador».
limpiar_instaladores_viejos() {
  local lista viejos id nombre etiqueta quitados=0
  lista="$(consultar "$API/releases?per_page=100")" || sin_conexion
  viejos="$(printf '%s' "$lista" | FIJA="$ETIQUETA_INSTALADOR" python3 -c '
import sys, json, os
for r in json.load(sys.stdin):
    if r["tag_name"] == os.environ["FIJA"]:
        continue
    for a in r.get("assets", []):
        if a["name"].lower().endswith((".exe", ".exe.sha256")):
            print(a["id"], a["name"], r["tag_name"])')"
  while read -r id nombre etiqueta; do
    [ -n "${id:-}" ] || continue
    api -X DELETE "$API/releases/assets/$id" >/dev/null && { echo "== Quitado $nombre viejo de $etiqueta."; quitados=$((quitados + 1)); }
  done <<< "$viejos"
  # Comprobación: ya no debe quedar ningún .exe fuera de «instalador».
  lista="$(consultar "$API/releases?per_page=100")" || sin_conexion
  if printf '%s' "$lista" | FIJA="$ETIQUETA_INSTALADOR" python3 -c '
import sys, json, os
sys.exit(1 if any(a["name"].lower().endswith(".exe") for r in json.load(sys.stdin) if r["tag_name"] != os.environ["FIJA"] for a in r.get("assets", [])) else 0)'; then
    echo "== Instaladores viejos: $quitados quitado(s). Solo queda el de la publicación «$ETIQUETA_INSTALADOR»."
  else
    echo "Quedó algún instalador viejo sin quitar. Vuelva a ejecutar el comando."; exit 1
  fi
}

echo "== Comprobando el acceso a $REPO..."
api "$API" >/dev/null || { echo "El token no tiene acceso al repositorio (necesita permiso «repo» o «Contents: Read and write»)."; exit 1; }
if [ -n "$SOLO_LIMPIAR" ]; then limpiar_instaladores_viejos; exit 0; fi
LISTA="$(consultar "$API/releases?per_page=100")" || sin_conexion

# ================================================================ 1. versión (actualización automática)
# También por nombre: al pasar una versión publicada a borrador, GitHub puede cambiarle la
# etiqueta por «untagged-…» (T38); se reconoce por su nombre «UndreoCol AAAA.MM.DD».
ID="$(printf '%s' "$LISTA" | ETIQUETA="$ETIQUETA" python3 -c 'import sys,json,os; e=os.environ["ETIQUETA"]; print(next((str(r["id"]) for r in json.load(sys.stdin) if r["tag_name"]==e or r["name"]=="UndreoCol "+e.lstrip("v")), ""))')"
ETIQUETA_VIEJA="$(printf '%s' "$LISTA" | ID="$ID" python3 -c 'import sys,json,os; print(next((r["tag_name"] for r in json.load(sys.stdin) if str(r["id"])==os.environ["ID"]), ""))')"
NOTAS="Actualización de UndreoCol $VERSION.

Si ya tiene UndreoCol instalado, no tiene que bajar nada: entre a Ajustes → Actualizaciones, pulse «Descargar versión nueva» y luego «Instalar ahora». Si dejó activada la actualización de noche, se instala sola.
Para instalarlo en un PC nuevo, baje el instalador desde https://digita1web.github.io/Undreocol/
Lo que trae cada versión está en el registro de cambios: https://github.com/$REPO/blob/$RAMA/CHANGELOG.md"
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
elif [ -n "$ANTERIOR" ] && [ "$ANTERIOR" = "$COMMIT" ] && [[ "$VERSION" != *sin-commit* ]]; then
  MOTIVO="el instalador publicado ya es el de esta versión ($COMMIT)"
else
  HACE_FALTA="si"; MOTIVO="versión nueva: la página descargará la más reciente"
fi
echo "== Instalador: $([ "$HACE_FALTA" = si ] && echo "SE SUBE" || echo "no hace falta subirlo") — $MOTIVO."

# ---- App del lector (APK), opcional. Debe estar firmada y su .sha256 debe corresponderle.
APK=""; for c in "$CARPETA/UndreoCol-Lector.apk" "$RAIZ/movil/salida/UndreoCol-Lector.apk"; do [ -f "$c" ] && { APK="$c"; break; }; done
LINEAS_APK=""
if [ -n "$APK" ]; then
  HUELLA_APK="$(sha256sum "$APK" | cut -d' ' -f1)"
  [ -f "$APK.sha256" ] && ! grep -q "$HUELLA_APK" "$APK.sha256" && { echo "El .sha256 no corresponde a $APK. Vuelva a armarlo: movil/construir_apk.sh"; exit 1; }
  APKSIGNER="$(ls -d "${ANDROID_HOME:-$HOME/Android/Sdk}"/build-tools/*/apksigner 2>/dev/null | sort -V | tail -1 || true)"
  FIRMA=""
  if [ -n "$APKSIGNER" ]; then
    "$APKSIGNER" verify --min-sdk-version 24 "$APK" >/dev/null 2>&1 || { echo "La firma de $APK no es válida. Vuelva a armarlo: movil/construir_apk.sh"; exit 1; }
    FIRMA="$("$APKSIGNER" verify --print-certs "$APK" 2>/dev/null | sed -n 's/^Signer #1 certificate SHA-256 digest: //p' | head -1)"
  else
    echo "AVISO: no encontré apksigner; no pude comprobar la firma del APK."
  fi
  echo "== App del lector: $APK ($(du -h "$APK" | cut -f1)), huella ${HUELLA_APK:0:16}…"
  LINEAS_APK="

App del lector (Android): UndreoCol-Lector.apk
Huella SHA-256 del APK: $HUELLA_APK${FIRMA:+
Huella SHA-256 de la firma: $FIRMA}
Instalación: baje el APK en el celular, ábralo y permita «instalar apps desconocidas» cuando Android lo pida. Después, el administrador genera su código en el PC (Lectores → su nombre → «Conectar celular (QR)») y el lector lo escanea."
else
  echo "== Sin app del lector (no hay UndreoCol-Lector.apk en $CARPETA ni en movil/salida/): se publica sin ella."
fi

# «Publicación:» es lo que la página muestra debajo del botón (p. ej. «Versión 2026.12.05-4»).
CUERPO_I="Instalador de UndreoCol para Windows 10 y 11 de 64 bits.

Publicación: $ETIQUETA
Versión: $VERSION
Commit: $COMMIT
Huella SHA-256: $HUELLA_EXE

Para instalar: baje UndreoCol-Instalador.exe, ábralo con doble clic y siga los pasos. Tenga a mano el correo y la contraseña de su acueducto, o la licencia que yo le entregué.
Si Windows dice «Windows protegió su PC», pulse «Más información» y luego «Ejecutar de todas formas».
Después, las versiones nuevas se instalan desde el mismo sistema, en Ajustes → Actualizaciones.$LINEAS_APK"
if [ "$HACE_FALTA" = "si" ]; then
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
elif [ -n "$IDI" ] && [ "$ANTERIOR" = "$COMMIT" ]; then
  # Mismo instalador con otra etiqueta: solo se actualiza el texto, para que la página diga la etiqueta nueva.
  C="$(CUERPO="$CUERPO_I" python3 -c 'import json,os; print(json.dumps({"body": os.environ["CUERPO"], "make_latest": "false"}))')"
  api -X PATCH "$API/releases/$IDI" -d "$C" >/dev/null && echo "== Texto del instalador actualizado a $ETIQUETA."
fi

# ================================================================ 2b. app del lector (APK, opcional)
if [ -n "$APK" ]; then
  if [ -z "$IDI" ]; then
    echo "AVISO: no hay publicación «$ETIQUETA_INSTALADOR» donde subir la app del lector. Ejecute con --instalador para crearla y vuelva a correr."
  else
    subir "$IDI" "$APK" "UndreoCol-Lector.apk"
    SHA_APK="$(mktemp)"; printf '%s  UndreoCol-Lector.apk\n' "$HUELLA_APK" > "$SHA_APK"
    subir "$IDI" "$SHA_APK" "UndreoCol-Lector.apk.sha256"; rm -f "$SHA_APK"
    INFO="$(activo "$IDI" "UndreoCol-Lector.apk")" || sin_conexion
    read -r _ DIGEST <<< "$INFO"
    [ "${DIGEST:-}" = "sha256:$HUELLA_APK" ] || { echo "El APK publicado no coincide con el local. Vuelva a ejecutar el comando."; exit 1; }
    C="$(CUERPO="$CUERPO_I" python3 -c 'import json,os; print(json.dumps({"body": os.environ["CUERPO"], "make_latest": "false"}))')"
    api -X PATCH "$API/releases/$IDI" -d "$C" >/dev/null
    echo "== App del lector publicada y comprobada ($HUELLA_APK)."
  fi
fi

# ================================================================ 3. limpieza de instaladores viejos
limpiar_instaladores_viejos

echo
echo "LISTO."
echo "  Versión (actualización automática): $URL_VERSION"
echo "  Descarga del instalador: https://github.com/$REPO/releases/download/$ETIQUETA_INSTALADOR/UndreoCol-Instalador.exe"
if [ -n "$APK" ]; then echo "  App del lector (Android): https://github.com/$REPO/releases/download/$ETIQUETA_INSTALADOR/UndreoCol-Lector.apk"; fi
