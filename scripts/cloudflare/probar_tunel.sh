#!/usr/bin/env bash
# Prueba de punta a punta del túnel de un acueducto contra la cuenta REAL de Cloudflare.
#   CLOUDFLARE_API_TOKEN=... scripts/cloudflare/probar_tunel.sh
# Crea «prueba-auditoria.undreocol.com» (y un registro de prueba «conflicto-prueba»), levanta una réplica
# local del sistema, conecta cloudflared, comprueba todo y LO BORRA al terminar (aunque falle).
# Necesita: python3, php, caddy (~/.local/bin/caddy), cloudflared (~/.local/cloudflared/cloudflared), fe/dist compilado.
set -uo pipefail
R="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PY="$R/scripts/cloudflare/tunel_acueducto.py"
T="$(mktemp -d)"; SUB=prueba-auditoria; DOM="${UNDREOCOL_DOMINIO:-undreocol.com}"; HOST="$SUB.$DOM"
CF="${CLOUDFLARED:-$HOME/.local/cloudflared/cloudflared}"; CADDY="${CADDY:-$HOME/.local/bin/caddy}"
[ -n "${CLOUDFLARE_API_TOKEN:-}" ] || { echo "Falta CLOUDFLARE_API_TOKEN"; exit 2; }
export CLOUDFLARE_API_TOKEN
fallos=0; pasos=0
ok()  { pasos=$((pasos+1)); echo "  ✔ $1"; }
mal() { pasos=$((pasos+1)); fallos=$((fallos+1)); echo "  ✘ $1"; }
espera() { local n="$1"; shift; for _ in $(seq 1 "$n"); do "$@" >/dev/null 2>&1 && return 0; sleep 2; done; return 1; }
limpiar() {
  pkill -x cloudflared 2>/dev/null; [ -n "${PID_CADDY:-}" ] && kill "$PID_CADDY" 2>/dev/null; [ -n "${PID_PHP:-}" ] && kill "$PID_PHP" 2>/dev/null
  python3 "$PY" borrar "$SUB" >/dev/null 2>&1
  # registro de prueba «conflicto-prueba» (solo si lo creó esta prueba)
  if [ -n "${ZONA:-}" ] && [ -n "${REG_CONFLICTO:-}" ]; then curl -sS -m 30 -X DELETE "https://api.cloudflare.com/client/v4/zones/$ZONA/dns_records/$REG_CONFLICTO" -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" >/dev/null 2>&1; fi
  rm -rf "$T"
}
trap limpiar EXIT

echo "1) Nombres inválidos y reservados se rechazan SIN llamar a Cloudflare"
for n in "Limonar" "con espacio" "ñandú" "-raro" "www" "admin" "licencias"; do
  salida="$(python3 "$PY" crear "$n" 2>&1)"; codigo=$?
  # 1 = rechazado por el script; 2 = rechazado por el analizador de argumentos (ej.: «-raro» parece una opción)
  { [ $codigo -eq 1 ] || [ $codigo -eq 2 ]; } && ok "«$n» rechazado (código $codigo)" || mal "«$n» NO fue rechazado"
done

echo "2) Crear el túnel y su dirección"
salida="$(python3 "$PY" crear "$SUB" --salida "$T/token" --servicio http://127.0.0.1:8082 2>&1)"; [ $? -eq 0 ] && ok "crear → $(echo "$salida" | tail -1)" || { mal "crear falló: $salida"; exit 1; }
[ "$(stat -c %a "$T/token")" = "600" ] && ok "el token de conexión quedó con permisos 600" || mal "permisos del token"
echo "$salida" | grep -q "$(head -c 20 "$T/token")" && mal "el token de conexión SE IMPRIMIÓ en pantalla" || ok "el token de conexión no se imprime"
python3 "$PY" estado "$SUB" | grep -q "no existe" && mal "no creó el DNS" || ok "el DNS existe"

echo "3) Repetir no rompe nada (idempotente)"
# Se repite el MISMO comando (con su --servicio): «crear» siempre deja el destino que se le dice.
salida="$(python3 "$PY" crear "$SUB" --servicio http://127.0.0.1:8082 2>&1)"; [ $? -eq 0 ] && echo "$salida" | grep -q "ya existe" && echo "$salida" | grep -q "ya apuntaba" && ok "segunda ejecución: reutiliza túnel y DNS" || mal "no es idempotente: $salida"

echo "4) NO pisa un registro DNS ajeno"
ZONA="$(curl -sS -m 30 "https://api.cloudflare.com/client/v4/zones?name=$DOM" -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" | python3 -c 'import sys,json; print(json.load(sys.stdin)["result"][0]["id"])')"
REG_CONFLICTO="$(curl -sS -m 30 -X POST "https://api.cloudflare.com/client/v4/zones/$ZONA/dns_records" -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H "Content-Type: application/json" -d "{\"type\":\"A\",\"name\":\"conflicto-prueba.$DOM\",\"content\":\"192.0.2.1\",\"proxied\":false,\"comment\":\"prueba automática, se borra sola\"}" | python3 -c 'import sys,json; print((json.load(sys.stdin).get("result") or {}).get("id",""))')"
salida="$(python3 "$PY" crear conflicto-prueba 2>&1)"; codigo=$?
[ $codigo -eq 1 ] && echo "$salida" | grep -q "NO es de este túnel" && ok "se negó a pisar el registro A ajeno" || mal "el script no se negó ($codigo): $salida"
actual="$(curl -sS -m 30 "https://api.cloudflare.com/client/v4/zones/$ZONA/dns_records/$REG_CONFLICTO" -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" | python3 -c 'import sys,json; r=json.load(sys.stdin)["result"]; print(r["type"],r["content"])')"
[ "$actual" = "A 192.0.2.1" ] && ok "el registro ajeno quedó intacto ($actual)" || mal "el registro ajeno cambió: $actual"
python3 "$PY" borrar conflicto-prueba 2>&1 | grep -q "se deja intacto" && ok "«borrar» tampoco toca un registro que no es del túnel" || mal "borrar tocó un registro ajeno"
python3 "$PY" estado conflicto-prueba >/dev/null 2>&1; [ $? -eq 1 ] && ok "no quedó ningún túnel «conflicto-prueba»" || mal "quedó un túnel conflicto-prueba"

echo "5) Réplica local + cloudflared (modo TCP/http2) → dirección pública"
DB="$T/app.sqlite"; touch "$DB"
(cd "$R/be" && DB_CONNECTION=sqlite DB_DATABASE="$DB" INITIAL_ADMIN_PASSWORD=Prueba-2026 php artisan migrate --seed --force >/dev/null 2>&1)
# «exec» deja a PHP como el proceso del subshell: así $! es el PID de PHP y la limpieza sí lo mata.
( cd "$R/be/public" && exec env DB_CONNECTION=sqlite DB_DATABASE="$DB" BROADCAST_CONNECTION=log LICENCIA_EXIGIR=false LICENCIA_SERVIDOR= php -S 127.0.0.1:8010 ../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php >/dev/null 2>&1 ) &
PID_PHP=$!
cat > "$T/Caddyfile" <<C
{
	admin off
	auto_https off
}
:8082 {
	log {
		output file $T/acceso.log
		format json
	}
	encode zstd gzip
	handle /api/* {
		reverse_proxy 127.0.0.1:8010
	}
	handle {
		root * $R/fe/dist
		try_files {path} /index.html
		file_server
	}
}
C
XDG_DATA_HOME="$T/xdg" "$CADDY" run --config "$T/Caddyfile" --adapter caddyfile >/dev/null 2>&1 & PID_CADDY=$!
espera 15 curl -sf http://127.0.0.1:8082/api/health && ok "réplica local lista" || { mal "la réplica local no arrancó"; exit 1; }
TUNNEL_TOKEN="$(cat "$T/token")" "$CF" tunnel --no-autoupdate --protocol http2 run >"$T/cf.log" 2>&1 &
espera 30 grep -q "Registered tunnel connection" "$T/cf.log" && ok "cloudflared conectado ($(grep -o 'location=[a-z0-9]*' "$T/cf.log" | head -1))" || { mal "cloudflared no conectó"; tail -5 "$T/cf.log"; exit 1; }
python3 "$PY" estado "$SUB" | grep -q "conexiones activas: [1-9]" && ok "Cloudflare reporta conexiones activas" || mal "Cloudflare no reporta conexiones"
espera 30 curl -sf "https://$HOST/api/health" && ok "https://$HOST responde" || mal "la dirección pública no responde"
read -r codigo tls http < <(curl -sS -m 30 -o /dev/null -w "%{http_code} %{ssl_verify_result} %{http_version}\n" "https://$HOST/")
[ "$codigo" = 200 ] && [ "$tls" = 0 ] && ok "la página carga con certificado PÚBLICO válido (HTTP/$http)" || mal "página: HTTP $codigo, verificación TLS $tls"
curl -sS -m 30 "https://$HOST/api/health" | grep -q '"status":"ok"' && ok "la API responde por el túnel" || mal "la API no responde por el túnel"
cuerpo="$(curl -sS -m 30 -X POST "https://$HOST/api/auth/login" -H 'Content-Type: application/json' -d '{"login":"admin","password":"mala"}')"
echo "$cuerpo" | grep -q "incorrectos" && ok "el ingreso con contraseña mala se rechaza en español" || mal "ingreso: $cuerpo"
curl -sS -m 30 -o /dev/null -w "%{http_code}" -H "Host: otro.$DOM" "http://127.0.0.1:8082/" >/dev/null 2>&1
echo "$HOST" > "$T/host.txt"
# La IP real del visitante llega en CF-Connecting-IP (el PC la usa para los límites de intentos: ClientIpFromCloudflare).
sleep 1
IP_CF="$(python3 - "$T/acceso.log" <<'PY'
import json, sys, ipaddress
for linea in open(sys.argv[1]):
    try:
        h = json.loads(linea).get("request", {}).get("headers", {})
    except ValueError:
        continue
    for v in h.get("Cf-Connecting-Ip", []):
        ip = ipaddress.ip_address(v)
        print(v, "pública" if ip.is_global else "NO-pública"); sys.exit(0)
PY
)"
case "$IP_CF" in
  *" pública") ok "Cloudflare entrega la IP real del visitante en CF-Connecting-IP (${IP_CF%% *})" ;;
  "") mal "las peticiones por el túnel NO traen CF-Connecting-IP" ;;
  *) mal "CF-Connecting-IP no es una IP pública: $IP_CF" ;;
esac

echo "6) Borrar deja la cuenta limpia"
pkill -x cloudflared; sleep 2
python3 "$PY" borrar "$SUB" 2>&1 | grep -q "LISTO" && ok "borrar terminó" || mal "borrar falló"
python3 "$PY" estado "$SUB" >/dev/null 2>&1; [ $? -eq 1 ] && ok "ya no existe el túnel ni queda DNS" || mal "quedó algo"
salida="$(python3 "$PY" borrar "$SUB" 2>&1)"; [ $? -eq 0 ] && ok "borrar otra vez no falla" || mal "borrar repetido falló: $salida"
REG_CONFLICTO_RESTANTE="$(curl -sS -m 30 "https://api.cloudflare.com/client/v4/zones/$ZONA/dns_records?name=$HOST" -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" | python3 -c 'import sys,json; print(len(json.load(sys.stdin)["result"]))')"
[ "$REG_CONFLICTO_RESTANTE" = "0" ] && ok "el DNS de $HOST fue borrado" || mal "queda DNS de $HOST"
echo; [ $fallos -eq 0 ] && echo "TODO BIEN: $pasos comprobaciones" || echo "FALLARON $fallos de $pasos"
exit $((fallos>0))
