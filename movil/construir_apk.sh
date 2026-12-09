#!/usr/bin/env bash
# Construye el APK del lector (Capacitor, MIT): la app web va empaquetada y funciona sin internet.
#
#   movil/construir_apk.sh [carpeta-de-salida]     (por defecto movil/salida)
#
# Necesita: Node 22+, Java 17+, Android SDK (ANDROID_HOME) con build-tools y plataforma 36.
# Firma con ~/.undreocol/apk-firma.jks (se crea la primera vez). GUARDE ESA LLAVE: sin ella
# los celulares no pueden actualizar el APK (Android exige la misma firma). Nunca entra al repositorio.
set -euo pipefail

AQUI="$(cd "$(dirname "$0")" && pwd)"
RAIZ="$(cd "$AQUI/.." && pwd)"
SALIDA="${1:-$AQUI/salida}"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"
LLAVERO="${UNDREOCOL_APK_LLAVERO:-$HOME/.undreocol/apk-firma.jks}"
CLAVE_ARCHIVO="${UNDREOCOL_APK_CLAVE:-$HOME/.undreocol/apk-firma.clave}"
mkdir -p "$SALIDA"

# Gradle necesita un JDK COMPLETO (con javac); en algunos equipos el Java por defecto es solo el JRE.
if [ -z "${JAVA_HOME:-}" ] || [ ! -x "$JAVA_HOME/bin/javac" ]; then
  for JDK in "$HOME"/.local/jdk-21/bin/javac /usr/lib/jvm/*/bin/javac; do
    [ -x "$JDK" ] && { export JAVA_HOME="$(dirname "$(dirname "$JDK")")"; break; }
  done
fi
[ -x "${JAVA_HOME:-/nonexistent}/bin/javac" ] || { echo "No encuentro un JDK con javac (Capacitor 8 compila con Java 21: instale openjdk-21-jdk o descargue Temurin 21)." >&2; exit 1; }
export PATH="$JAVA_HOME/bin:$PATH"

[ -d "$SDK" ] || { echo "No encuentro el SDK de Android en $SDK (defina ANDROID_HOME)." >&2; exit 1; }
BT="$(ls -d "$SDK"/build-tools/* | sort -V | tail -1)"
[ -x "$BT/apksigner" ] && [ -x "$BT/zipalign" ] || { echo "Faltan apksigner/zipalign en $BT." >&2; exit 1; }

VERSION="$(date +%Y.%m.%d)-$(git -C "$RAIZ" rev-parse --short HEAD 2>/dev/null || echo local)"
CODIGO="$(date +%y%j%H)"            # AAJJJHH: crece con cada compilación (Android exige que suba)

echo "1/5 Frontend (modo APK: API en la dirección del PC emparejado)…"
( cd "$RAIZ/fe" && npm ci --silent && npx tsc -b && \
  VITE_USE_MOCK_API=false VITE_API_BASE_URL=/api npx vite build --outDir "$AQUI/www" --emptyOutDir )
# El APK no usa service worker: todo va empaquetado.
rm -f "$AQUI/www/sw.js" "$AQUI/www/registerSW.js" "$AQUI/www"/workbox-*.js

echo "2/5 Capacitor…"
( cd "$AQUI" && npm ci --silent && npx cap sync android )

echo "3/5 Compilando (Gradle)…"
# Gradle no lee https_proxy del entorno: si hay proxy, se le pasa explícito (sin tocar ~/.gradle).
PROXY_OPCIONES=()
PROXY_URL="${HTTPS_PROXY:-${https_proxy:-}}"
if [ -n "$PROXY_URL" ]; then
  PROXY_HP="${PROXY_URL#*://}"; PROXY_HP="${PROXY_HP##*@}"; PROXY_HP="${PROXY_HP%%/*}"
  PROXY_OPCIONES=(-Dhttp.proxyHost="${PROXY_HP%%:*}" -Dhttp.proxyPort="${PROXY_HP##*:}" -Dhttps.proxyHost="${PROXY_HP%%:*}" -Dhttps.proxyPort="${PROXY_HP##*:}")
fi
( cd "$AQUI/android" && ./gradlew --no-daemon -q "${PROXY_OPCIONES[@]}" assembleRelease -PversionCodigo="$CODIGO" -PversionNombre="$VERSION" )
SIN_FIRMA="$(ls "$AQUI"/android/app/build/outputs/apk/release/*.apk | head -1)"

echo "4/5 Firmando…"
if [ ! -f "$LLAVERO" ]; then
  mkdir -p "$(dirname "$LLAVERO")"
  umask 077
  head -c 24 /dev/urandom | base64 | tr -d '/+=' | head -c 24 > "$CLAVE_ARCHIVO"; echo >> "$CLAVE_ARCHIVO"
  keytool -genkeypair -v -keystore "$LLAVERO" -alias undreocol -keyalg RSA -keysize 4096 -validity 36500 \
    -storepass "$(head -1 "$CLAVE_ARCHIVO")" -keypass "$(head -1 "$CLAVE_ARCHIVO")" \
    -dname "CN=UndreoCol, O=UndreoCol, C=CO" >/dev/null 2>&1
  echo "  Se creó la llave de firma: $LLAVERO (clave en $CLAVE_ARCHIVO). COPIELA a un lugar seguro."
fi
ALINEADO="$SALIDA/.alineado.apk"
"$BT/zipalign" -f -p 4 "$SIN_FIRMA" "$ALINEADO"
# La clave va por variable de entorno (no por la línea de comandos, que otros usuarios pueden ver).
UNDREOCOL_APK_PASS="$(head -1 "$CLAVE_ARCHIVO")" "$BT/apksigner" sign --ks "$LLAVERO" --ks-key-alias undreocol --ks-pass env:UNDREOCOL_APK_PASS --key-pass env:UNDREOCOL_APK_PASS \
  --out "$SALIDA/UndreoCol-Lector.apk" "$ALINEADO"
rm -f "$ALINEADO" "$SALIDA/UndreoCol-Lector.apk.idsig"
"$BT/apksigner" verify --min-sdk-version 24 "$SALIDA/UndreoCol-Lector.apk"

echo "5/5 Huella…"
( cd "$SALIDA" && sha256sum UndreoCol-Lector.apk > UndreoCol-Lector.apk.sha256 && cat UndreoCol-Lector.apk.sha256 )
echo "Listo: $SALIDA/UndreoCol-Lector.apk (versión $VERSION, código $CODIGO)"
