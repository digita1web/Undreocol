#!/usr/bin/env bash
# Arma el instalador de Windows en UN SOLO archivo: UndreoCol-Instalador-<versión>.exe
#
#   instalacion/construir_instalador.sh [carpeta-de-salida]      (por defecto dist/)
#
# 1. Arma el paquete (construir_paquete.sh).
# 2. Le agrega PHP, Caddy, restic, cloudflared y el Visual C++ de Microsoft, verificando la huella
#    SHA-256 de versiones.psd1, para que la instalación NO dependa de descargas.
#    Se guardan en ~/.cache/undreocol-descargas para no bajarlos cada vez.
# 3. Compila el instalador con NSIS (makensis) y calcula su huella SHA-256.
#
# Requiere lo de construir_paquete.sh, más pwsh (para leer versiones.psd1), curl y NSIS 3.
# NSIS sin sudo: ver HARNESS.md §8.6 (queda en ~/.local/nsis).
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SALIDA="$(realpath -m "${1:-$RAIZ/dist}")"
CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/undreocol-descargas"
mkdir -p "$SALIDA" "$CACHE"

if command -v makensis >/dev/null; then MAKENSIS=(makensis)
elif [ -x "$HOME/.local/nsis/usr/bin/makensis" ]; then
  export NSISDIR="$HOME/.local/nsis/usr/share/nsis"; MAKENSIS=("$HOME/.local/nsis/usr/bin/makensis")
else echo "Falta NSIS (makensis). Ver HARNESS.md §8.6."; exit 2; fi
for h in pwsh curl sha256sum; do command -v "$h" >/dev/null || { echo "Falta $h"; exit 2; }; done

echo "== 1/3 Paquete"
"$RAIZ/instalacion/construir_paquete.sh" "$SALIDA" | tail -2
PAQ="$(ls -td "$SALIDA"/UndreoCol-*-windows/ | head -1)"; PAQ="${PAQ%/}"
VERSION="$(head -1 "$PAQ/VERSION.txt")"

echo "== 2/3 Programas incluidos (verificados con SHA-256)"
mkdir -p "$PAQ/descargas"
# nombre|url|url alternativa|sha256  (los nombres son los que busca instalar.ps1 en descargas\)
RAIZ_PSD="$RAIZ" pwsh -NoProfile -Command '
  $v = Import-PowerShellDataFile (Join-Path $env:RAIZ_PSD "instalacion/windows/versiones.psd1")
  "php-$($v.Php.Version).zip|$($v.Php.Url)|$($v.Php.UrlArchivo)|$($v.Php.Sha256)"
  "caddy-$($v.Caddy.Version).zip|$($v.Caddy.Url)||$($v.Caddy.Sha256)"
  "restic-$($v.Restic.Version).zip|$($v.Restic.Url)||$($v.Restic.Sha256)"
  "cloudflared-$($v.Cloudflared.Version).exe|$($v.Cloudflared.Url)||$($v.Cloudflared.Sha256)"
  "vc_redist.x64.exe|$($v.VcRedist.Url)||"' > "$SALIDA/descargas.lst"
while IFS='|' read -r nombre url alterna hash; do
  [ -n "$nombre" ] || continue
  local_="$CACHE/$nombre"
  if [ ! -s "$local_" ] || { [ -n "$hash" ] && ! echo "$hash  $local_" | sha256sum -c --quiet - 2>/dev/null; }; then
    echo "   descargando $nombre"
    curl -fsSL --retry 3 -o "$local_.part" "$url" || { [ -n "$alterna" ] && curl -fsSL --retry 3 -o "$local_.part" "$alterna"; }
    mv "$local_.part" "$local_"
  fi
  if [ -n "$hash" ]; then
    echo "$hash  $local_" | sha256sum -c --quiet - || { echo "HUELLA INCORRECTA: $nombre"; rm -f "$local_"; exit 1; }
    echo "   $nombre: huella correcta"
  else
    # Visual C++: no tiene huella fija (Microsoft lo actualiza); instalar.ps1 exige la firma digital de Microsoft.
    head -c2 "$local_" | grep -q MZ || { echo "$nombre no es un ejecutable de Windows"; exit 1; }
    echo "   $nombre: se verifica la firma de Microsoft al instalar"
  fi
  cp "$local_" "$PAQ/descargas/$nombre"
done < "$SALIDA/descargas.lst"
rm -f "$SALIDA/descargas.lst"

echo "== 3/3 Instalador (NSIS)"
# El texto de la licencia en UTF-8 con BOM y fin de línea de Windows (NSIS muestra bien las tildes).
LIC="$SALIDA/licencia-instalador.txt"
{ printf '\xef\xbb\xbf'; sed 's/$/\r/' "$RAIZ/LICENSE"; } > "$LIC"
# Versión numérica X.X.X.X para las propiedades del .exe (AAAA.MM.DD.0).
VNUM="$(echo "$VERSION" | grep -oE '^[0-9]{4}\.[0-9]{2}\.[0-9]{2}' | sed 's/\.0*\([0-9]\)/.\1/g').0"
EXE="$SALIDA/UndreoCol-Instalador-$VERSION.exe"
( cd "$RAIZ/instalacion/exe" && "${MAKENSIS[@]}" -V2 -WX \
    "-DPAQUETE=$PAQ" "-DVERSION=$VERSION" "-DVERSION_NUM=$VNUM" "-DSALIDA=$EXE" "-DLICENCIA=$LIC" undreocol.nsi )
rm -f "$LIC"
# Copia con nombre FIJO para "Releases": la página enlaza .../releases/latest/download/UndreoCol-Instalador.exe
cp "$EXE" "$SALIDA/UndreoCol-Instalador.exe"
( cd "$SALIDA" && sha256sum "$(basename "$EXE")" > "$(basename "$EXE").sha256" && sha256sum UndreoCol-Instalador.exe > UndreoCol-Instalador.exe.sha256 )
# Actualización automática: el paquete (sin PHP/Caddy/restic/cloudflared, que se descargan solo si
# cambian de versión) y su manifiesto FIRMADO con la llave maestra. Nombres fijos para
# .../releases/latest/download/ (los busca App\Services\UpdateService).
ZIPPAQ="$SALIDA/$(basename "$PAQ").zip"
cp "$ZIPPAQ" "$SALIDA/UndreoCol-Actualizacion.zip"
ORDEN="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["orden"])' "$PAQ/app/be/VERSION.json")"
php "$RAIZ/scripts/licencias/licencia.php" firmar-actualizacion "$SALIDA/UndreoCol-Actualizacion.zip" \
  --version "$VERSION" --orden "$ORDEN" --notas "${NOTAS_VERSION:-Mejoras y correcciones.}" > "$SALIDA/UndreoCol-Actualizacion.json.tmp"
mv "$SALIDA/UndreoCol-Actualizacion.json.tmp" "$SALIDA/UndreoCol-Actualizacion.json"
echo "== Actualización automática: UndreoCol-Actualizacion.zip ($(du -h "$SALIDA/UndreoCol-Actualizacion.zip" | cut -f1)) y su manifiesto firmado"
echo "== Listo: $EXE ($(du -h "$EXE" | cut -f1))"
cat "$EXE.sha256"
