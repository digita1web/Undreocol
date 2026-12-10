#!/usr/bin/env bash
# Publica el servidor de licencias de UndreoCol en Cloudflare (plan gratis).
#
#   cd ~/UndreoColSotfware/acueducto && servidor-licencias/desplegar.sh
#
# La primera vez: inicia sesión en Cloudflare (se abre el navegador), crea la base de
# datos, sube la llave maestra como SECRETO (nunca queda en el repositorio), publica,
# crea su usuario del panel y deja la dirección del servidor en be/config/licencia.php.
# Las siguientes veces solo publica los cambios del código (se puede repetir sin miedo).
set -euo pipefail
AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; cd "$AQUI"
RAIZ="$(cd .. && pwd)"
LLAVE="$HOME/.undreocol/licencia-privada.key"
CONFIG="$RAIZ/be/config/licencia.php"
paso() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
falla() { printf '\n\033[31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }

[ -f "$LLAVE" ] || falla "No está la llave maestra en $LLAVE (la crea scripts/licencias/licencia.php crear-llaves)."
command -v npx >/dev/null || falla "Falta Node.js (npx)."

paso "1. Programas del servidor"
[ -d node_modules ] || npm ci --no-audit --no-fund

paso "2. Sesión en Cloudflare"
if ! npx wrangler whoami 2>/dev/null | grep -qi "logged in"; then
  echo "Se abrirá el navegador: entre a su cuenta de Cloudflare y pulse «Allow» (permitir)."
  npx wrangler login
fi
for intento in 1 2 3; do
  npx wrangler whoami 2>/dev/null | grep -i "logged in" && break
  [ "$intento" = 3 ] && falla "No se pudo iniciar sesión en Cloudflare (¿sin conexión?). Repita en unos minutos."
  sleep 5   # conexión inestable: se reintenta
done

CUENTA="$(grep -oE '^account_id = "[0-9a-f]{32}"' wrangler.toml | grep -oE '[0-9a-f]{32}' || true)"
if [ -n "$CUENTA" ] && ! npx wrangler whoami 2>/dev/null | grep -q "$CUENTA"; then
  falla "La sesión abierta es de OTRA cuenta de Cloudflare: el servidor vive en la cuenta $CUENTA (pragramademateo@gmail.com). Cierre la sesión con:  cd servidor-licencias && npx wrangler logout  y vuelva a ejecutar este script, entrando en el navegador con la cuenta correcta."
fi

paso "3. Base de datos"
if grep -q '00000000-0000-0000-0000-000000000000' wrangler.toml; then
  SALIDA="$(npx wrangler d1 create undreocol-licencias 2>&1 || true)"
  ID="$(printf '%s' "$SALIDA" | grep -oE '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1)"
  if [ -z "$ID" ]; then
    # Ya existía (una ejecución anterior se cortó): se busca en la lista.
    ID="$(npx wrangler d1 list --json 2>/dev/null | python3 -c 'import sys,json; print(next((d["uuid"] for d in json.load(sys.stdin) if d["name"]=="undreocol-licencias"),""))')"
  fi
  [ -n "$ID" ] || { printf '%s\n' "$SALIDA"; falla "No se pudo crear la base de datos."; }
  sed -i "s/00000000-0000-0000-0000-000000000000/$ID/" wrangler.toml
  echo "Base de datos creada: $ID"
else
  echo "La base de datos ya existe."
fi
npx wrangler d1 migrations apply undreocol-licencias --remote
if grep -q 'id = "00000000000000000000000000000000"' wrangler.toml; then
  # Almacén de las copias semanales del panel (KV, gratis).
  SALIDA="$(npx wrangler kv namespace create RESPALDOS 2>&1 || true)"
  KV="$(printf '%s' "$SALIDA" | grep -oE '[0-9a-f]{32}' | head -1 || true)"
  if [ -z "$KV" ]; then
    KV="$(npx wrangler kv namespace list 2>/dev/null | python3 -c 'import sys,json; print(next((n["id"] for n in json.load(sys.stdin) if n["title"].endswith("RESPALDOS")), ""))' 2>/dev/null || true)"
  fi
  if [ -z "$KV" ]; then
    printf '%s\n' "$SALIDA" | grep -iE "error|auth" | head -3
    falla "No se pudo crear el almacén de copias (KV). Si usa un token, necesita también el permiso «Workers KV Storage: Edit»; o ejecute este script sin token (inicia sesión en el navegador con todos los permisos)."
  fi
  sed -i "s/id = \"00000000000000000000000000000000\"/id = \"$KV\"/" wrangler.toml
  echo "Almacén de copias creado: $KV"
fi

paso "4. Publicar"
SALIDA="$(npx wrangler deploy 2>&1)" || { printf '%s\n' "$SALIDA"; falla "No se pudo publicar."; }
printf '%s\n' "$SALIDA" | tail -5
URL="$(printf '%s' "$SALIDA" | grep -oE 'https://[a-z0-9.-]+\.workers\.dev' | head -1)"
[ -n "$URL" ] || falla "No se encontró la dirección del servidor en la salida de Wrangler."

paso "5. Llave maestra (secreto en Cloudflare)"
if npx wrangler secret list 2>/dev/null | grep -q LLAVE_PRIVADA; then
  echo "La llave ya está cargada."
else
  npx wrangler secret put LLAVE_PRIVADA < "$LLAVE"
fi

paso "5b. Permiso de Cloudflare para el acceso por internet (túneles; opcional)"
if npx wrangler secret list 2>/dev/null | grep -q CF_API_TOKEN; then
  echo "El permiso de Cloudflare para los túneles ya está cargado."
else
  cat <<'TXT'
Sin este permiso todo funciona igual; solo falta el botón «Activar acceso por internet» de cada acueducto.
Para activarlo (una vez):
  1. Entre a Cloudflare con la cuenta DONDE ESTÁ EL DOMINIO undreocol.com (guardcontrol360@gmail.com), no con la
     del servidor. dash.cloudflare.com/profile/api-tokens → «Crear token» → «Crear token personalizado».
  2. Permisos (SOLO estos dos):  Cuenta → Cloudflare Tunnel → Editar   y   Zona → DNS → Editar.
  3. Recursos: Cuenta = esa misma (la del dominio);  Zona = «Específica» → undreocol.com  (ninguna otra zona).
  4. Copie el token y ejecute:   cd servidor-licencias && npx wrangler secret put CF_API_TOKEN
TXT
fi

paso "6. Comprobación"
for i in $(seq 1 10); do curl -s --max-time 15 "$URL/api/salud" | grep -q ok && break; sleep 3; done
curl -s --max-time 15 "$URL/api/salud" | grep -q ok || falla "El servidor no responde en $URL/api/salud."
echo "El servidor responde: $URL"

paso "7. Su usuario del panel"
if [ ! -f "$HOME/.undreocol/panel-creado" ]; then
  read -r -p "Nombre de usuario para el panel [mateo]: " USUARIO
  node crear-admin.mjs --remote "${USUARIO:-mateo}"
  touch "$HOME/.undreocol/panel-creado"
else
  echo "Ya existe (para cambiar la contraseña: node servidor-licencias/crear-admin.mjs --remote mateo)."
fi

paso "8. Dirección del servidor en UndreoCol"
if grep -q "env('LICENCIA_SERVIDOR', '$URL')" "$CONFIG"; then
  echo "Ya estaba configurada."
else
  sed -i -E "s#env\('LICENCIA_SERVIDOR', '[^']*'\)#env('LICENCIA_SERVIDOR', '$URL')#" "$CONFIG"
  grep -q "$URL" "$CONFIG" || falla "No se pudo escribir la dirección en $CONFIG."
  echo "Guardada en be/config/licencia.php. Arme el instalador nuevo para que los PC la usen."
fi

printf '\n\033[32mLISTO.\033[0m Su panel: %s/panel\n' "$URL"
