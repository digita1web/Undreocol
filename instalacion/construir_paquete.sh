#!/usr/bin/env bash
# Arma el paquete de instalación para Windows: UndreoCol-<versión>-windows.zip
#
# Contiene el programa ya compilado (frontend en fe/dist, backend con las
# dependencias de Composer SIN las de desarrollo) y los scripts de instalación.
# PHP, Caddy y restic NO van dentro: el instalador los descarga de sus sitios
# oficiales y verifica su huella SHA-256 (instalacion/windows/versiones.psd1).
#
# Uso:  instalacion/construir_paquete.sh [carpeta-de-salida]     (por defecto dist/)
# Requiere: php 8.4, composer, node 22 (con fe/node_modules), rsync, zip.
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SALIDA="$(realpath -m "${1:-$RAIZ/dist}")"
VERSION="$(date +%Y.%m.%d)-$(git -C "$RAIZ" rev-parse --short HEAD)"
git -C "$RAIZ" diff --quiet HEAD -- || VERSION="$VERSION-sin-commit"
NOMBRE="UndreoCol-$VERSION-windows"
PAQ="$SALIDA/$NOMBRE"

echo "== Paquete $NOMBRE"
rm -rf "$PAQ"; mkdir -p "$PAQ/app/be" "$PAQ/app/fe" "$PAQ/docs"

echo "== 1/4 Frontend compilado (API en la misma dirección, sin Reverb, sin datos de prueba)"
( cd "$RAIZ/fe" && VITE_API_BASE_URL=/api VITE_USE_MOCK_API=false VITE_REVERB_APP_KEY= npm run build >/dev/null )
rsync -a --delete "$RAIZ/fe/dist/" "$PAQ/app/fe/dist/"

echo "== 2/4 Backend (sin pruebas, sin .env, sin datos)"
rsync -a \
  --exclude '/vendor' --exclude '/tests' --exclude '/.env' --exclude '/.env.*' --exclude '/node_modules' \
  --exclude '/.phpunit.cache' --exclude '/.phpunit.result.cache' --exclude '/public/storage' --exclude '/public/hot' \
  --exclude '/database/*.sqlite' --exclude '/database/*.sqlite-*' --exclude '/bootstrap/ruta-datos.php' \
  --exclude '/bootstrap/cache/*' --exclude '/storage/app/*' --exclude '/storage/logs/*' \
  --exclude '/storage/framework/cache/data/*' --exclude '/storage/framework/sessions/*' --exclude '/storage/framework/views/*' \
  --exclude '/phpunit.xml' --exclude '/.gitignore' --exclude '/.editorconfig' \
  "$RAIZ/be/" "$PAQ/app/be/"
mkdir -p "$PAQ/app/be/bootstrap/cache"

echo "== 3/4 Dependencias de Composer (sin las de desarrollo)"
( cd "$PAQ/app/be" && composer install --no-dev --optimize-autoloader --no-interaction --no-scripts --prefer-dist --quiet )
( cd "$PAQ/app/be" && APP_KEY=base64:$(head -c32 /dev/zero | base64) php artisan package:discover --quiet )
# Seguridad: nada de secretos ni pruebas dentro del paquete.
test ! -e "$PAQ/app/be/.env"
test ! -d "$PAQ/app/be/tests"
test -f "$PAQ/app/be/vendor/autoload.php"

echo "== 4/4 Instalador, documentación y versión"
rsync -a "$RAIZ/instalacion/windows/" "$PAQ/"
cp "$RAIZ/LICENSE" "$PAQ/LICENSE.txt"
cp "$RAIZ/THIRD-PARTY-NOTICES.md" "$PAQ/AVISOS-DE-TERCEROS.md"
cp "$RAIZ/AVISO-LEGAL.md" "$PAQ/AVISO-LEGAL.md"
cp "$RAIZ/docs/INSTALACION-WINDOWS.md" "$PAQ/docs/" 2>/dev/null || echo "   (aún no existe docs/INSTALACION-WINDOWS.md)"
printf '%s\n' "$VERSION" > "$PAQ/VERSION.txt"
# Versión del código para las actualizaciones automáticas: «orden» = fecha del commit (sube
# siempre); sin commit, la hora actual. La lee App\Support\UpdateVersion.
ORDEN="$(git -C "$RAIZ" log -1 --format=%ct)"; [[ "$VERSION" == *-sin-commit ]] && ORDEN="$(date +%s)"
printf '{"version":"%s","orden":%s}\n' "$VERSION" "$ORDEN" > "$PAQ/app/be/VERSION.json"

( cd "$SALIDA" && rm -f "$NOMBRE.zip" && zip -qr "$NOMBRE.zip" "$NOMBRE" && sha256sum "$NOMBRE.zip" > "$NOMBRE.zip.sha256" )
echo "== Listo: $SALIDA/$NOMBRE.zip ($(du -h "$SALIDA/$NOMBRE.zip" | cut -f1))"
cat "$SALIDA/$NOMBRE.zip.sha256"
