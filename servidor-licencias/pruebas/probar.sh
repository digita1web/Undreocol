#!/usr/bin/env bash
# Prueba de punta a punta del servidor de licencias, en local (wrangler dev + D1 local),
# con una llave de PRUEBA (nunca la del proveedor).
#   servidor-licencias/pruebas/probar.sh
set -uo pipefail
AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"; cd "$AQUI"
export PATH="$HOME/.local/bin:$PATH" NO_PROXY='*' no_proxy='*'
PUERTO=8799; B="http://127.0.0.1:$PUERTO"
TMP="$(mktemp -d)"; SERVIDOR=""; FALSO=""; PUERTO_CF=8798
# Al salir se cierran el servidor y TODOS sus descendientes (npx → node → workerd, que Wrangler
# arranca en otro grupo); si no, workerd queda vivo ocupando el puerto (T28).
descendientes() { local h; for h in $(pgrep -P "$1"); do descendientes "$h"; echo "$h"; done; }
cerrar() { [ -n "$FALSO" ] && kill "$FALSO" 2>/dev/null; [ -n "$SERVIDOR" ] && { kill $(descendientes "$SERVIDOR") "$SERVIDOR" 2>/dev/null; sleep 1; kill -9 $(descendientes "$SERVIDOR") 2>/dev/null; }; rm -rf "$TMP"; }
trap cerrar EXIT
ok() { echo "  ✔ $*"; }; bad() { echo "  ✘ $*"; exit 1; }
c() { curl -s --max-time 20 "$@"; }

echo "== Preparando (llave de prueba, base local limpia)"
PUB="$(HOME="$TMP" php ../scripts/licencias/licencia.php crear-llaves | tail -1)"
# Cloudflare FALSO (pruebas/cloudflare-falso.mjs): el servidor crea túneles contra él, nunca contra la cuenta real.
ss -ltn | grep -q ":$PUERTO_CF " && bad "el puerto $PUERTO_CF está ocupado (¿una prueba anterior?)"
node pruebas/cloudflare-falso.mjs $PUERTO_CF > "$TMP/cf.log" 2>&1 & FALSO=$!
{ echo "LLAVE_PRIVADA=$(cat "$TMP/.undreocol/licencia-privada.key")"
  echo "CF_API_TOKEN=token-de-prueba"; echo "CF_API_BASE=http://127.0.0.1:$PUERTO_CF"; } > .dev.vars
rm -rf .wrangler/state
npx wrangler d1 migrations apply undreocol-licencias --local >/dev/null 2>&1 || bad "migraciones"
UNDREOCOL_ADMIN_CLAVE='Prueba-Panel-2026' node crear-admin.mjs --local mateo >/dev/null 2>&1 || bad "crear admin"
# Con el proxy (Wrangler sale a internet al arrancar; sin él se cuelga) pero SIN usarlo para
# las direcciones locales. La descarga de datos de Cloudflare (Request.cf) se desactiva (T39).
ss -ltn | grep -q ":$PUERTO " && bad "el puerto $PUERTO está ocupado (¿una prueba anterior?): ciérrela y repita"
CLOUDFLARE_CF_FETCH_ENABLED=false WRANGLER_SEND_METRICS=false NO_PROXY='localhost,127.0.0.1' no_proxy='localhost,127.0.0.1' npx wrangler dev --local --test-scheduled --port $PUERTO > "$TMP/dev.log" 2>&1 & SERVIDOR=$!
for i in $(seq 1 12); do curl -s --max-time 60 "$B/api/salud" | grep -q ok && break; sleep 2; done
c "$B/api/salud" | grep -q ok && ok "servidor local arriba" || { tail -20 "$TMP/dev.log"; bad "no arrancó"; }

echo "== Panel"
c "$B/panel" | grep -q "Panel de licencias" && ok "sin sesión muestra la pantalla de entrar"
c -o /dev/null -w '%{http_code}' -X POST -d 'usuario=mateo&contrasena=mala' "$B/panel/entrar" | grep -q 401 && ok "contraseña equivocada rechazada"
c -c "$TMP/g" -o /dev/null -X POST -d 'usuario=mateo&contrasena=Prueba-Panel-2026' "$B/panel/entrar"
grep -q sesion "$TMP/g" && ok "entra con su contraseña (galleta de sesión HttpOnly)" || bad "no entró"
c -b "$TMP/g" "$B/panel/estado.json" | grep -q '"acueductos":\[\]' && ok "lista vacía (el panel la dibuja desde estado.json)"
c -b "$TMP/g" -o /dev/null -w '%{http_code}' -X POST -H "Origin: https://sitio-malo.com" -d 'nombre=X&correo=x@x.co&meses=1' "$B/panel/nuevo" | grep -q 403 && ok "formulario desde otro sitio rechazado (CSRF)"
HTML="$(c -b "$TMP/g" -X POST --data-urlencode 'nombre=Acueducto del Sur' -d 'nit=900111222&correo=Tesoreria@Sur.co&meses=12&desde=2026-01-15' "$B/panel/nuevo")"
CLAVE="$(printf '%s' "$HTML" | grep -o 'Contraseña temporal:<br><span class="credencial">[^<]*' | sed 's/.*">//')"
[[ "$CLAVE" =~ ^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$ ]] && ok "acueducto creado; contraseña temporal $CLAVE" || bad "no mostró la contraseña"
printf '%s' "$HTML" | grep -q 'Correo: tesoreria@sur.co' && ok "mensaje para WhatsApp con correo (en minúsculas) y contraseña"
printf '%s' "$HTML" | grep -q '15 de enero de 2027' && ok "vence 12 meses después de la fecha de inicio"

echo "== Activación desde el PC del acueducto"
INST1="pc1-$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"
R="$(c -X POST -H 'content-type: application/json' -d "{\"correo\":\"tesoreria@sur.co\",\"contrasena\":\"mala-mala\",\"instalacion\":\"$INST1\",\"equipo\":\"PC-OFICINA\"}" -w ' %{http_code}' "$B/api/activar")"
[[ "$R" == *401 ]] && ok "contraseña equivocada: 401" || bad "$R"
R="$(c -X POST -H 'content-type: application/json' -d "{\"correo\":\"TESORERIA@sur.co\",\"contrasena\":\"$CLAVE\",\"instalacion\":\"$INST1\",\"equipo\":\"PC-OFICINA\"}" "$B/api/activar")"
LIC="$(printf '%s' "$R" | python3 -c 'import sys,json; print(json.load(sys.stdin)["licencia"])')"
SEC="$(printf '%s' "$R" | python3 -c 'import sys,json; print(json.load(sys.stdin)["secreto"])')"
[ -n "$LIC" ] && [ -n "$SEC" ] && ok "activado: recibe licencia y secreto" || bad "$R"
printf '%s' "$R" | grep -q '"clave_temporal":true' && ok "avisa que la contraseña es temporal"
# La firma se valida igual que en el sistema del acueducto (sodium_compat), con la llave pública de prueba.
V="$(php -r 'require "../be/vendor/autoload.php"; [$p,$d,$f]=explode(".",$argv[1]); $b=fn($s)=>base64_decode(strtr($s,"-_","+/")); echo sodium_crypto_sign_verify_detached($b($f),"$p.$d",$b($argv[2]))?"FIRMA_OK ":"FIRMA_MAL "; $j=json_decode($b($d),true); echo $j["acueducto"]."|".$j["vence"]."|".$j["inst"]."|".$j["correo"];' "$LIC" "$PUB")"
INSTH="$(printf '%s' "$INST1" | sha256sum | cut -c1-32)"
[[ "$V" == "FIRMA_OK Acueducto del Sur|2027-01-15|$INSTH|tesoreria@sur.co" ]] && ok "licencia firmada válida, atada a ese PC (inst=$INSTH)" || bad "$V"

echo "== Un segundo PC"
INST2="pc2-$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"
c -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d "{\"correo\":\"tesoreria@sur.co\",\"contrasena\":\"$CLAVE\",\"instalacion\":\"$INST2\",\"equipo\":\"PC-CASA\"}" "$B/api/activar" | grep -q 409 && ok "rechazado: la cuenta ya está activa en otro PC"
c -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d "{\"correo\":\"tesoreria@sur.co\",\"contrasena\":\"$CLAVE\",\"instalacion\":\"$INST1\",\"equipo\":\"PC-OFICINA\"}" "$B/api/activar" | grep -q 200 && ok "el MISMO PC sí puede reactivarse (reinstalación)"
id_de() { c -b "$TMP/g" "$B/panel/estado.json" | python3 -c 'import sys,json; print([a["id"] for a in json.load(sys.stdin)["acueductos"] if a["correo"]==sys.argv[1]][0])' "$1"; }
ID="$(id_de tesoreria@sur.co)"
c -b "$TMP/g" "$B/panel/acueducto/$ID" | grep -q 'PC-OFICINA' && ok "la ficha muestra el PC activado"
c -b "$TMP/g" -o /dev/null -X POST "$B/panel/acueducto/$ID/liberar"
c -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d "{\"instalacion\":\"$INST1\",\"secreto\":\"x\"}" "$B/api/renovar" | grep -q 401 && ok "renovar con secreto falso: 401"
c -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d "{\"correo\":\"tesoreria@sur.co\",\"contrasena\":\"$CLAVE\",\"instalacion\":\"$INST2\",\"equipo\":\"PC-NUEVO\"}" "$B/api/activar" | grep -q 200 && ok "«Pasar a un PC nuevo»: el PC nuevo se activa"

echo "== Renovar y suspender"
R2="$(c -X POST -H 'content-type: application/json' -d "{\"correo\":\"tesoreria@sur.co\",\"contrasena\":\"$CLAVE\",\"instalacion\":\"$INST2\",\"equipo\":\"PC-NUEVO\"}" "$B/api/activar")"
SEC2="$(printf '%s' "$R2" | python3 -c 'import sys,json; print(json.load(sys.stdin)["secreto"])')"
c -b "$TMP/g" -o /dev/null -X POST -d 'meses=6' "$B/panel/acueducto/$ID/renovar"
R="$(c -X POST -H 'content-type: application/json' -d "{\"instalacion\":\"$INST2\",\"secreto\":\"$SEC2\"}" "$B/api/renovar")"
printf '%s' "$R" | grep -q '"vence":"2027-07-15"' && ok "renovar 6 meses suma desde el vencimiento (2027-07-15) y el PC lo recibe" || bad "$R"
c -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d "{\"instalacion\":\"$INST1\",\"secreto\":\"$SEC\"}" "$B/api/renovar" | grep -q 401 && ok "el PC viejo (liberado) ya no puede renovar"
c -b "$TMP/g" -o /dev/null -X POST -d 'estado=suspendido' "$B/panel/acueducto/$ID/estado"
c -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d "{\"instalacion\":\"$INST2\",\"secreto\":\"$SEC2\"}" "$B/api/renovar" | grep -q 403 && ok "suspendido: no renueva"
c -b "$TMP/g" -o /dev/null -X POST -d 'estado=activo' "$B/panel/acueducto/$ID/estado"
NUEVA="$(c -b "$TMP/g" -X POST "$B/panel/acueducto/$ID/clave" | grep -o 'Contraseña temporal:<br><span class="credencial">[^<]*' | sed 's/.*">//')"
[ -n "$NUEVA" ] && [ "$NUEVA" != "$CLAVE" ] && ok "contraseña nueva generada" 
c -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d "{\"correo\":\"tesoreria@sur.co\",\"contrasena\":\"$CLAVE\",\"instalacion\":\"$INST2\"}" "$B/api/activar" | grep -q 401 && ok "la contraseña anterior ya no sirve"

echo "== El sistema del acueducto (Laravel) se activa contra este servidor"
HTML="$(c -b "$TMP/g" -X POST --data-urlencode 'nombre=Acueducto El Roble' -d 'correo=roble@ejemplo.co&meses=12' "$B/panel/nuevo")"
CLAVE3="$(printf '%s' "$HTML" | grep -o 'Contraseña temporal:<br><span class="credencial">[^<]*' | sed 's/.*">//')"
touch "$TMP/sistema.sqlite"
S="$(cd "$TMP" && DB_CONNECTION=sqlite DB_DATABASE="$TMP/sistema.sqlite" APP_ENV=testing UNDREOCOL_EQUIPO=PC-ROBLE php "$AQUI/pruebas/sistema.php" "$B" "$PUB" roble@ejemplo.co "$CLAVE3" 2>&1)"
printf '%s\n' "$S" | grep -q '^vigente|Acueducto El Roble|roble@ejemplo.co|roble@ejemplo.co|clave_ok$' && ok "activado con correo y contraseña; el administrador entra con esos mismos datos" || bad "$S"
printf '%s\n' "$S" | grep -q '^renovado|.*|si$' && ok "renueva solo con el secreto guardado" || bad "$S"
printf '%s\n' "$S" | grep -q '^copiado|otro_equipo$' && ok "la base copiada a otro PC queda en solo consulta" || bad "$S"

echo "== Contraseña de un solo uso y «Mi contraseña»"
INST3="pc3-$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"
R="$(c -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d "{\"correo\":\"roble@ejemplo.co\",\"contrasena\":\"$CLAVE3\",\"instalacion\":\"$INST3\"}" "$B/api/activar")"
npx wrangler d1 execute undreocol-licencias --local --command "UPDATE acueductos SET clave_usada = datetime('now', '-2 days') WHERE correo = 'roble@ejemplo.co'" >/dev/null 2>&1
R="$(c -X POST -H 'content-type: application/json' -d "{\"correo\":\"roble@ejemplo.co\",\"contrasena\":\"$CLAVE3\",\"instalacion\":\"$INST3\"}" -w ' %{http_code}' "$B/api/activar")"
[[ "$R" == *"ya se usó"*401 ]] && ok "la contraseña usada hace más de 24 horas ya no sirve (mensaje viejo de WhatsApp)" || bad "$R"
ID3="$(id_de roble@ejemplo.co)"
HTML="$(c -b "$TMP/g" -X POST "$B/panel/acueducto/$ID3/clave")"
printf '%s' "$HTML" | grep -q '«¿Olvidó su contraseña?»' && ok "«Contraseña nueva» trae el mensaje para recuperar el acceso"
CLAVE4="$(printf '%s' "$HTML" | grep -o 'Contraseña temporal:<br><span class="credencial">[^<]*' | sed 's/.*">//')"
c -b "$TMP/g" -o /dev/null -X POST "$B/panel/acueducto/$ID3/liberar"
c -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d "{\"correo\":\"roble@ejemplo.co\",\"contrasena\":\"$CLAVE4\",\"instalacion\":\"$INST3\"}" "$B/api/activar" | grep -q 200 && ok "con la contraseña nueva vuelve a entrar" || bad "la contraseña nueva no sirvió"
c -b "$TMP/g" "$B/panel/mi-clave" | grep -q "Cambiar mi contraseña" && ok "página «Mi contraseña»"
c -b "$TMP/g" -o /dev/null -w '%{http_code}' -X POST -d 'actual=mala&nueva=Otra-Clave-2026x&repetir=Otra-Clave-2026x' "$B/panel/mi-clave" | grep -q 422 && ok "rechaza si la contraseña actual es incorrecta"
c -c "$TMP/g2" -o /dev/null -X POST -d 'usuario=mateo&contrasena=Prueba-Panel-2026' "$B/panel/entrar"
c -b "$TMP/g" -o /dev/null -w '%{http_code}' -X POST -d 'actual=Prueba-Panel-2026&nueva=Otra-Clave-2026x&repetir=Otra-Clave-2026x' "$B/panel/mi-clave" | grep -q 303 && ok "contraseña del panel cambiada"
c -b "$TMP/g2" "$B/panel" | grep -q "Panel de licencias" && ok "la otra sesión abierta se cerró"
[[ "$(c -b "$TMP/g" "$B/panel")" == *"Centro de control"* ]] && ok "esta sesión sigue abierta"
c -o /dev/null -w '%{http_code}' -X POST -d 'usuario=mateo&contrasena=Otra-Clave-2026x' "$B/panel/entrar" | grep -q 303 && ok "entra con la contraseña nueva"

echo "== Licencia para instalar sin internet (kit USB)"
c -b "$TMP/g" -D "$TMP/h" -o "$TMP/lic.undreocol" -X POST "$B/panel/acueducto/$ID3/archivo"
grep -qi 'filename="licencia-acueducto-el-roble.undreocol"' "$TMP/h" && ok "descarga el archivo licencia-acueducto-el-roble.undreocol" || bad "$(cat "$TMP/h")"
V="$(php -r 'require "../be/vendor/autoload.php"; [$p,$d,$f]=explode(".",trim(file_get_contents($argv[1]))); $b=fn($s)=>base64_decode(strtr($s,"-_","+/")); $j=json_decode($b($d),true); echo sodium_crypto_sign_verify_detached($b($f),"$p.$d",$b($argv[2]))?"FIRMA_OK ":"FIRMA_MAL "; echo ($j["tipo"]??"")."|".(isset($j["inst"])?"atada":"libre")."|".$j["correo"];' "$TMP/lic.undreocol" "$PUB")"
[[ "$V" == "FIRMA_OK sin-internet|libre|roble@ejemplo.co" ]] && ok "firmada, por el tiempo de la cuenta y sin atar a un PC" || bad "$V"
c -b "$TMP/g" "$B/panel/acueducto/$ID3" | grep -q 'licencia-sin-internet' && ok "queda en el historial"

echo "== Acceso por internet (túnel de Cloudflare, contra un Cloudflare falso)"
cf() { c "http://127.0.0.1:$PUERTO_CF$1"; }
cfj() { cf /__estado | python3 -c "import sys,json; d=json.load(sys.stdin)['result']; $1"; }
HTML="$(c -b "$TMP/g" -X POST --data-urlencode 'nombre=Acueducto Limonar' -d 'correo=limonar@ejemplo.co&meses=12' "$B/panel/nuevo")"
CLAVET="$(printf '%s' "$HTML" | grep -o 'Contraseña temporal:<br><span class="credencial">[^<]*' | sed 's/.*">//')"
IDT="$(id_de limonar@ejemplo.co)"
INSTT="pct-$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"
activarT() { c -X POST -H 'content-type: application/json' -d "{\"correo\":\"limonar@ejemplo.co\",\"contrasena\":\"$CLAVET\",\"instalacion\":\"$INSTT\",\"equipo\":\"PC-LIMONAR\"}" "$B/api/activar"; }
j() { python3 -c "import sys,json; d=json.load(sys.stdin); print($1)"; }
RT="$(activarT)"; SECT="$(printf '%s' "$RT" | j 'd["secreto"]')"
[[ "$(printf '%s' "$RT" | j 'd["tunel"]')" == "{'activo': False}" ]] && ok "sin acceso por internet contratado: el PC recibe {activo:false}" || bad "$RT"
tun() { c -b "$TMP/g" -D "$TMP/th" -o /dev/null -X POST "$@"; grep -i '^location:' "$TMP/th" | sed 's/^[Ll]ocation: *//' | tr -d '\r'; }
L="$(tun -d 'accion=activar&sub=admin' "$B/panel/acueducto/$IDT/tunel")"; [[ "$L" == *malo=1* && "$L" == *reservado* ]] && ok "un nombre reservado («admin») se rechaza"
L="$(tun -d 'accion=activar&sub=Mal%20Nombre' "$B/panel/acueducto/$IDT/tunel")"; [[ "$L" == *malo=1* ]] && ok "un nombre con espacios o mayúsculas se rechaza"
L="$(tun -d 'accion=activar&sub=ocupado' "$B/panel/acueducto/$IDT/tunel")"; [[ "$L" == *malo=1* && "$L" == *NO%20es%20de%20este%20t* ]] && ok "una dirección que ya es de otro registro DNS NO se pisa" || bad "$L"
cfj "assert not d['tuneles'], 'se creó un túnel aunque la dirección estaba ocupada'; assert d['dns']['dns-ajeno']['content']=='203.0.113.9'" && ok "…y no quedó ningún túnel creado ni se tocó el registro ajeno" || bad "dejó rastro"
L="$(tun -H 'Origin: https://sitio-malo.com' -d 'accion=activar&sub=limonar' "$B/panel/acueducto/$IDT/tunel")"; cfj "assert not d['tuneles']" && ok "desde otro sitio (CSRF): nada se crea"
L="$(tun -d 'accion=activar&sub=limonar' "$B/panel/acueducto/$IDT/tunel")"; [[ "$L" != *malo=1* ]] && ok "«Activar acceso por internet» (limonar)" || bad "$L"
cfj "
t=list(d['tuneles'].values()); assert len(t)==1 and t[0]['name']=='undreocol-limonar'
reg=[x for x in d['dns'].values() if x['name']=='limonar.undreocol.com']; assert len(reg)==1 and reg[0]['type']=='CNAME' and reg[0]['proxied'] is True and reg[0]['content']==t[0]['id']+'.cfargotunnel.com'
ing=d['configs'][t[0]['id']]['ingress']; assert ing[0]['hostname']=='limonar.undreocol.com' and ing[0]['service']=='http://127.0.0.1:8081' and ing[-1]=={'service':'http_status:404'}" \
  && ok "Cloudflare quedó con: túnel, DNS con proxy, solo ese nombre hacia 127.0.0.1:8081 y todo lo demás 404" || bad "configuración incorrecta en Cloudflare"
ID_T1="$(cfj "print(list(d['tuneles'])[0])")"
L="$(tun -d 'accion=activar&sub=limonar' "$B/panel/acueducto/$ID/tunel")"; [[ "$L" == *malo=1* ]] && ok "otro acueducto no puede usar el mismo nombre"
RT="$(activarT)"; SECT="$(printf '%s' "$RT" | j 'd["secreto"]')"   # reactivar el mismo PC entrega un secreto nuevo
[[ "$(printf '%s' "$RT" | j 'd["tunel"]["url"]')" == "https://limonar.undreocol.com" && "$(printf '%s' "$RT" | j 'd["tunel"]["id"]')" == "$ID_T1" ]] && ok "al activar, el PC recibe su dirección y su túnel" || bad "$RT"
TOK="$(printf '%s' "$RT" | j 'd["tunel"]["token"]')"
printf '%s' "$TOK" | base64 -d 2>/dev/null | python3 -c "import sys,json; d=json.load(sys.stdin); assert d['t']=='$ID_T1'" && ok "…con el token de ESE túnel" || bad "token incorrecto"
R="$(c -X POST -H 'content-type: application/json' -d "{\"instalacion\":\"$INSTT\",\"secreto\":\"$SECT\",\"tunel_id\":\"$ID_T1\"}" "$B/api/renovar")"
[[ "$(printf '%s' "$R" | j '"token" in d["tunel"]')" == "False" && "$(printf '%s' "$R" | j 'd["tunel"]["activo"]')" == "True" ]] && ok "renovar con el túnel ya instalado NO reenvía el token" || bad "$R"
R="$(c -X POST -H 'content-type: application/json' -d "{\"instalacion\":\"$INSTT\",\"secreto\":\"$SECT\"}" "$B/api/renovar")"
[[ "$(printf '%s' "$R" | j '"token" in d["tunel"]')" == "True" ]] && ok "renovar sin túnel instalado sí lo entrega (reinstalación)" || bad "$R"
cf /__fallar?que=token >/dev/null
R="$(c -X POST -H 'content-type: application/json' -d "{\"instalacion\":\"$INSTT\",\"secreto\":\"$SECT\"}" "$B/api/renovar")"
[[ "$(printf '%s' "$R" | j 'd["tunel"]')" == "{'pendiente': True}" && "$(printf '%s' "$R" | j '"licencia" in d')" == "True" ]] && ok "si Cloudflare falla al dar el token: la licencia llega igual y el PC no cambia nada" || bad "$R"
cf '/__fallar?que=nada' >/dev/null
LT="$(c -X POST -H 'content-type: application/json' -d "{\"instalacion\":\"$INSTT\",\"secreto\":\"$SECT\"}" "$B/api/latido")"
[[ "$(printf '%s' "$LT" | j 'd["tunel_id"]')" == "$ID_T1" ]] && ok "el latido avisa el túnel vigente (si no coincide, el PC renueva enseguida)" || bad "$LT"
tun -d 'accion=rotar' "$B/panel/acueducto/$IDT/tunel" >/dev/null
ID_T2="$(cfj "print(list(d['tuneles'])[0])")"
[ "$ID_T2" != "$ID_T1" ] && cfj "assert len(d['tuneles'])==1 and '$ID_T1' not in d['tuneles']" && ok "«Cambiar la llave»: el túnel viejo se borra y nace uno nuevo" || bad "no rotó"
R="$(c -X POST -H 'content-type: application/json' -d "{\"instalacion\":\"$INSTT\",\"secreto\":\"$SECT\",\"tunel_id\":\"$ID_T1\"}" "$B/api/renovar")"
[[ "$(printf '%s' "$R" | j 'd["tunel"]["id"]')" == "$ID_T2" && "$(printf '%s' "$R" | j '"token" in d["tunel"]')" == "True" ]] && ok "el PC con la llave vieja recibe la nueva en su siguiente renovación" || bad "$R"
c -b "$TMP/g" -o /dev/null -X POST -d 'estado=suspendido' "$B/panel/acueducto/$IDT/estado"
cfj "assert not d['tuneles'] and not [x for x in d['dns'].values() if x['name']=='limonar.undreocol.com']" && ok "SUSPENDER la cuenta corta el túnel y su DNS al instante" || bad "el túnel siguió vivo"
c -b "$TMP/g" -o /dev/null -X POST -d 'estado=activo' "$B/panel/acueducto/$IDT/estado"
cfj "assert len(d['tuneles'])==1" && ok "reactivar la cuenta recrea el túnel" || bad "no se recreó"
ID_T3="$(cfj "print(list(d['tuneles'])[0])")"
c -b "$TMP/g" -o /dev/null -X POST "$B/panel/acueducto/$IDT/liberar"
ID_T4="$(cfj "print(list(d['tuneles'])[0])")"
[ "$ID_T4" != "$ID_T3" ] && ok "«Pasar a un PC nuevo» cambia la llave: el token del PC viejo deja de servir" || bad "no cambió la llave"
c -b "$TMP/g" "$B/panel/acueducto/$IDT" | grep -q 'limonar.undreocol.com' && ok "la ficha muestra la dirección y los botones del túnel"
c -b "$TMP/g" -o /dev/null -X POST -d 'accion=quitar' "$B/panel/acueducto/$IDT/tunel"
cfj "assert not d['tuneles'] and [x for x in d['dns'].values()]==[d['dns']['dns-ajeno']]" && ok "«Quitar»: se borran el túnel y su DNS; el registro ajeno sigue intacto" || bad "quitar dejó rastro o tocó lo ajeno"
RT="$(c -X POST -H 'content-type: application/json' -d "{\"correo\":\"limonar@ejemplo.co\",\"contrasena\":\"$CLAVET\",\"instalacion\":\"$INSTT\"}" "$B/api/activar")"
[[ "$(printf '%s' "$RT" | j 'd["tunel"]')" == "{'activo': False}" ]] && ok "tras quitarlo, el PC recibe {activo:false} y desinstala el servicio" || bad "$RT"
# El token NUNCA queda en la base ni en los registros del servidor.
npx wrangler d1 execute undreocol-licencias --local --command "SELECT * FROM acueductos; SELECT * FROM eventos" > "$TMP/d1.txt" 2>&1
! grep -qF "$TOK" "$TMP/d1.txt" && ! grep -qF "$TOK" "$TMP/dev.log" && ok "el token del túnel no está ni en la base ni en los registros del servidor" || bad "el token apareció en la base o en el registro"
cf /__estado | python3 -c "import sys,json; d=json.load(sys.stdin)['result']; l=d['llamadas']; assert not any('/zones' in x and 'dns_records' not in x and x!='GET /zones' for x in l)" && ok "solo se tocó la zona undreocol.com y su DNS" || bad "llamadas a otras zonas"

echo "== Seguridad del panel: XSS guardado, inyección y acceso sin sesión"
XN='<img src=x onerror=alert(1)>"><script>alert(2)</script>'
HTML="$(c -b "$TMP/g" -X POST --data-urlencode "nombre=$XN" -d 'correo=xss@ejemplo.co&meses=1' "$B/panel/nuevo")"
CX="$(printf '%s' "$HTML" | grep -o 'Contraseña temporal:<br><span class="credencial">[^<]*' | sed 's/.*">//')"
IDX="$(id_de xss@ejemplo.co)"
c -o /dev/null -X POST -H 'content-type: application/json' -d "{\"correo\":\"xss@ejemplo.co\",\"contrasena\":\"$CX\",\"instalacion\":\"pcx-$(head -c 8 /dev/urandom | od -An -tx1 | tr -d ' \n')aaaaaaaaaaaa\",\"equipo\":\"</script><script>alert(3)</script>\"}" "$B/api/activar"
for pagina in "/panel" "/panel/acueducto/$IDX"; do
  CUERPO="$(c -b "$TMP/g" "$B$pagina")"
  if printf '%s' "$CUERPO" | grep -qF -e '<img src=x' -e '<script>alert' -e '</script><script>'; then bad "XSS: la página $pagina muestra HTML o script de un dato sin escapar"; fi
done
ok "los datos con <script> o <img onerror> (nombre del acueducto y nombre del equipo) salen escapados en el panel y en su ficha"
c -b "$TMP/g" "$B/panel" | grep -q "content-security-policy" || true
c -b "$TMP/g" -D "$TMP/h2" -o /dev/null "$B/panel"; grep -qi "content-security-policy:.*script-src 'nonce-" "$TMP/h2" && grep -qi "x-frame-options: DENY" "$TMP/h2" && ok "el panel envía CSP con nonce y X-Frame-Options: DENY" || bad "faltan cabeceras de seguridad en el panel"
for ruta in /panel/estado.json /panel/respaldos /panel/seguridad /panel/mi-clave "/panel/acueducto/$IDX" "/panel/acueducto/$IDX/tunel" /panel/nuevo; do
  C="$(c -o /dev/null -w '%{http_code}' "$B$ruta")"; [[ "$C" == 401 || "$C" == 200 ]] || bad "sin sesión $ruta → $C"
  c "$B$ruta" | grep -q '"acueductos":\|"vivo":\|class="credencial"\|xss@ejemplo\|limonar@ejemplo' && bad "sin sesión, $ruta muestra datos" || true
done
ok "sin sesión ninguna página del panel muestra datos"
c -o /dev/null -w '%{http_code}' -X POST -d 'accion=quitar' "$B/panel/acueducto/$IDX/tunel" | grep -q 40 && ok "sin sesión no se puede activar ni quitar un túnel"
c -b "$TMP/g" -o /dev/null -w '%{http_code}' "$B/panel/acueducto/1%27%20OR%201=1--" | grep -q 404 && ok "una inyección SQL en el identificador del acueducto da 404"
c -b "$TMP/g" -o /dev/null -w '%{http_code}' -X POST -d "accion=activar&sub=a'; DROP TABLE acueductos;--" "$B/panel/acueducto/$IDX/tunel" | grep -q 303 && c -b "$TMP/g" "$B/panel/estado.json" | grep -q '"acueductos"' && ok "una inyección SQL en el nombre del túnel se rechaza y la tabla sigue intacta"
c -b "$TMP/g" -D "$TMP/h3" -o /dev/null -X POST -d 'accion=quitar' "$B/panel/acueducto/$IDX/tunel"; grep -qi '^location: .*/panel/acueducto/' "$TMP/h3" && ok "las redirecciones son siempre dentro del panel (sin redirección abierta)"

echo "== Salud del PC en el panel"
R="$(c -X POST -H 'content-type: application/json' -d "{\"correo\":\"roble@ejemplo.co\",\"contrasena\":\"$CLAVE4\",\"instalacion\":\"$INST3\"}" "$B/api/activar")"
SEC3="$(printf '%s' "$R" | python3 -c 'import sys,json; print(json.load(sys.stdin)["secreto"])')"
AHORA="$(date -u +%Y-%m-%dT%H:%M:%S)"
c -o /dev/null -X POST -H 'content-type: application/json' -d "{\"instalacion\":\"$INST3\",\"secreto\":\"$SEC3\",\"salud\":{\"version\":\"2026.11.24-prueba\",\"disco_gb\":1.5,\"copias\":{\"usb\":{\"ok\":true,\"ultimo_ok\":\"$AHORA\",\"mensaje\":\"<script>x</script>\"},\"MALO destino\":{\"ok\":true}},\"suscriptores\":[\"Juan\"]}}" "$B/api/renovar"
FICHA="$(c -b "$TMP/g" "$B/panel/acueducto/$ID3")"
printf '%s' "$FICHA" | grep -q "Versión: 2026.11.24-prueba" && ok "la ficha muestra la versión que reporta el PC" || bad "no muestra la salud"
printf '%s' "$FICHA" | grep -q "disco: 1.5 GB" && ok "avisa el disco casi lleno (1,5 GB)" || bad "no avisó el disco"
printf '%s' "$FICHA" | grep -qE "<script>x|MALO destino|Juan" && bad "guardó datos que no debía" || ok "descarta campos extraños y datos de suscriptores"
c -b "$TMP/g" "$B/panel/estado.json" | grep -q '"version":"2026.11.24-prueba"' && ok "el panel recibe la versión del PC" || bad "estado.json sin la salud"

echo "== Panel en vivo: latidos del PC y WebSocket"
COOKIE="sesion=$(awk -F'\t' '$6=="sesion"{print $7}' "$TMP/g" | tail -1)"
WSURL="ws://127.0.0.1:$PUERTO/panel/vivo"
lat() { c -X POST -H 'content-type: application/json' -d "{\"instalacion\":\"$INST3\",\"secreto\":\"$SEC3\",\"salud\":{\"version\":\"$1\",\"disco_gb\":$2,\"copias\":{\"usb\":{\"ok\":true,\"ultimo_ok\":\"$AHORA\"}}},\"uso\":{\"suscriptores\":120,\"lectores\":3,\"lecturas_mes\":98,\"nombres\":[\"Juan\"]}}" -w ' %{http_code}' "$B/api/latido"; }
[[ "$(c -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d "{\"instalacion\":\"$INST3\",\"secreto\":\"falso\"}" "$B/api/latido")" == 401 ]] && ok "latido con secreto falso: 401"
[[ "$(c -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d '{}' "$B/api/latido")" == 422 ]] && ok "latido sin datos: 422"
node pruebas/ws-prueba.mjs "$WSURL" "" - 2 "$TMP/ws-sin.txt" ; grep -q '"t":"estado"' "$TMP/ws-sin.txt" && bad "un WebSocket SIN sesión recibió datos" || ok "WebSocket sin sesión: no recibe nada"
node pruebas/ws-prueba.mjs "$WSURL" "$COOKIE" "https://sitio-malo.com" 2 "$TMP/ws-mal.txt" ; grep -q '"t":"estado"' "$TMP/ws-mal.txt" && bad "un WebSocket desde otro sitio recibió datos" || ok "WebSocket desde otro origen: rechazado"
node pruebas/ws-prueba.mjs "$WSURL" "$COOKIE" "-" 7 "$TMP/ws-ok.txt" & WSP=$!
sleep 2
R="$(lat vivo-1 50)"; [[ "$R" == *'"ok":true'*200 ]] && ok "latido válido: 200" || bad "$R"
c -b "$TMP/g" "$B/panel/acueducto/$ID3" | grep -q 'class="etq ok">En línea</span> \(ahora mismo\|hace [0-9]* min\)' && ok "la ficha del acueducto muestra «En línea» en cuanto el PC avisa (dato en vivo, no el de la base)" || bad "la ficha no muestra la conexión en vivo"
sleep 1; lat vivo-1 50 >/dev/null
wait $WSP
grep -q '"t":"estado"' "$TMP/ws-ok.txt" && ok "el panel abierto recibe el estado al conectar" || bad "sin estado inicial: $(cat "$TMP/ws-ok.txt")"
grep -q '"t":"latido".*"v":"vivo-1"' "$TMP/ws-ok.txt" && ok "y recibe el latido EN VIVO, sin recargar la página" || bad "no llegó el latido: $(cat "$TMP/ws-ok.txt")"
grep -q '"tipo":"primer-latido"' "$TMP/ws-ok.txt" && ok "avisa en vivo que el PC se conectó por primera vez"
grep -q 'Juan' "$TMP/ws-ok.txt" && bad "el latido dejó pasar un dato de suscriptores" || ok "no se reparte nada fuera de los conteos"
EST="$(c -b "$TMP/g" "$B/panel/estado.json")"
printf '%s' "$EST" | python3 -c 'import sys,json; d=json.load(sys.stdin); a=[x for x in d["acueductos"] if x["correo"]=="roble@ejemplo.co"][0]; v=d["vivo"][str(a["inst_id"])]; assert v["v"]=="vivo-1" and v["d"]==50 and json.loads(v["u"])=={"suscriptores":120,"lectores":3,"lecturas_mes":98}, v; assert a["version"]=="vivo-1"' && ok "estado.json trae el estado en vivo; el primer latido sí se guardó en la base" || bad "$EST"
npx wrangler d1 execute undreocol-licencias --local --command "UPDATE instalaciones SET version = 'MARCA' WHERE instalacion_hash = '$(printf '%s' "$INST3" | sha256sum | cut -d' ' -f1)'" >/dev/null 2>&1
lat vivo-1 50 >/dev/null
c -b "$TMP/g" "$B/panel/estado.json" | grep -q '"version":"MARCA"' && ok "un latido igual al anterior NO escribe en la base (ahorra el plan gratis)" || bad "escribió en D1 sin cambios"
lat vivo-2 50 >/dev/null
c -b "$TMP/g" "$B/panel/estado.json" | grep -q '"version":"vivo-2"' && ok "si algo cambia (versión nueva), sí se guarda" || bad "no guardó el cambio"
[[ "$(c -b "$TMP/g" "$B/panel")" == *'id="envivo"'* ]] && ok "la página del panel trae el indicador «En vivo»" || bad "sin indicador"
c -b "$TMP/g" -D "$TMP/hp" -o /dev/null "$B/panel"; grep -i 'content-security-policy' "$TMP/hp" | grep -q "script-src 'nonce-" && ok "la política de seguridad solo permite el script del panel (con nonce)" || bad "CSP sin nonce"

echo "== Verificación en dos pasos del panel"
TOTP() { node --input-type=module -e "import { codigoTotp } from '$AQUI/src/cripto.js'; console.log(await codigoTotp(process.argv[1], Math.floor(Date.now() / 30000) + Number(process.argv[2] || 0)))" "$1" "${2:-0}"; }
SEG="$(c -b "$TMP/g" "$B/panel/seguridad")"
printf '%s' "$SEG" | grep -q "<svg" && ok "muestra el código QR para la app del celular" || bad "sin QR"
SECRETO="$(printf '%s' "$SEG" | grep -o '<code style="word-break:break-all">[^<]*' | sed 's/.*">//; s/ //g')"
[ ${#SECRETO} -eq 32 ] && ok "y la clave para escribir a mano" || bad "clave: $SECRETO"
c -b "$TMP/g" -o /dev/null -w '%{http_code}' -X POST -d "accion=activar&codigo=000000" "$B/panel/seguridad" | grep -q 422 && ok "un código equivocado no la activa"
CODS="$(c -b "$TMP/g" -X POST -d "accion=activar&codigo=$(TOTP "$SECRETO")" "$B/panel/seguridad")"
EMERG="$(printf '%s' "$CODS" | grep -oE '[A-Z0-9]{4}-[A-Z0-9]{4}' | head -1)"
[ "$(printf '%s' "$CODS" | grep -oE '[A-Z0-9]{4}-[A-Z0-9]{4}' | sort -u | wc -l)" -eq 8 ] && ok "activada: 8 códigos de emergencia ($EMERG …)" || bad "no dio los códigos"
c -c "$TMP/g3" -D "$TMP/h3" -o /dev/null -X POST -d 'usuario=mateo&contrasena=Otra-Clave-2026x' "$B/panel/entrar"
grep -qi "location: /panel/verificar" "$TMP/h3" && ok "con la contraseña sola pide el código" || bad "no pidió el código"
c -b "$TMP/g3" -o /dev/null -w '%{http_code}' "$B/panel" | grep -q 303 && ok "sin el código no se ve el panel"
c -b "$TMP/g3" -o /dev/null -w '%{http_code}' -X POST -d "codigo=111111" "$B/panel/verificar" | grep -q 401 && ok "código equivocado: rechazado"
PASO_G3=$(( $(date +%s) / 30 + 1 ))   # el código de la app no se puede reutilizar: el siguiente ingreso con código espera al paso siguiente
c -b "$TMP/g3" -o /dev/null -w '%{http_code}' -X POST -d "codigo=$(TOTP "$SECRETO" 1)" "$B/panel/verificar" | grep -q 303 && [[ "$(c -b "$TMP/g3" "$B/panel")" == *"Centro de control"* ]] && ok "con el código de la app entra" || bad "no entró con el código: $(c -b "$TMP/g3" -o /dev/null -w '%{http_code}' "$B/panel")"
c -c "$TMP/g4" -o /dev/null -X POST -d 'usuario=mateo&contrasena=Otra-Clave-2026x' "$B/panel/entrar"
c -b "$TMP/g4" -o /dev/null -X POST -d "codigo=$EMERG" "$B/panel/verificar"; [[ "$(c -b "$TMP/g4" "$B/panel")" == *"Centro de control"* ]] && ok "con un código de emergencia entra" || bad "el código de emergencia no sirvió"
c -c "$TMP/g5" -o /dev/null -X POST -d 'usuario=mateo&contrasena=Otra-Clave-2026x' "$B/panel/entrar"
c -b "$TMP/g5" -o /dev/null -w '%{http_code}' -X POST -d "codigo=$EMERG" "$B/panel/verificar" | grep -q 401 && ok "ese código de emergencia ya no sirve (un solo uso)" || bad "reusó el código de emergencia"

echo "== Copias de la base del panel"
c -b "$TMP/g3" -o /dev/null -w '%{http_code}' -X POST "$B/panel/respaldos" | grep -q 303 && ok "copia hecha a mano"
c -o /dev/null "$B/__scheduled?cron=0+8+*+*+1"; sleep 1
LISTA="$(c -b "$TMP/g3" "$B/panel/respaldos")"
printf '%s' "$LISTA" | grep -q "semanal" && printf '%s' "$LISTA" | grep -q "a mano" && ok "la tarea programada del lunes también hizo su copia" || bad "falta la copia semanal"
DESC="$(printf '%s' "$LISTA" | grep -o 'href="/panel/respaldos?descargar=[^"]*' | head -1 | sed 's/href="//; s/&amp;/\&/g')"
c -b "$TMP/g3" -o "$TMP/copia.json" "$B$DESC"
python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); assert d["version"]==1 and len(d["tablas"]["acueductos"])>=2 and "sesiones" not in d["tablas"]' "$TMP/copia.json" && ok "se descarga la copia (cuentas, PC e historial; sin sesiones)" || bad "copia descargada inválida"
c -b "$TMP/g3" -o /dev/null -X POST --data-urlencode 'nombre=Borrable' -d 'correo=borrable@ejemplo.co&meses=1' "$B/panel/nuevo"
RESTAURAR_SIN_PREGUNTAR=1 node "$AQUI/restaurar-respaldo.mjs" "$TMP/copia.json" --local > "$TMP/rest.out" 2>&1 && ok "restauración local hecha" || { cat "$TMP/rest.out"; bad "no restauró"; }
while [ $(( $(date +%s) / 30 + 1 )) -le "$PASO_G3" ]; do sleep 1; done
c -c "$TMP/g6" -o /dev/null -X POST -d 'usuario=mateo&contrasena=Otra-Clave-2026x' "$B/panel/entrar"; c -b "$TMP/g6" -o /dev/null -X POST -d "codigo=$(TOTP "$SECRETO" 1)" "$B/panel/verificar"
P6="$(c -b "$TMP/g6" "$B/panel")"
[[ "$P6" == *"Acueducto El Roble"* && "$P6" != *"Borrable"* ]] && ok "vuelve todo a como estaba en la copia (el acueducto creado después desaparece)" || bad "la restauración no dejó los datos de la copia: roble=$(printf '%s' "$P6" | grep -c 'Acueducto El Roble') borrable=$(printf '%s' "$P6" | grep -c Borrable) titulo=$(printf '%s' "$P6" | grep -o '<title>[^<]*')"

echo "== Límite de intentos"
for i in $(seq 1 9); do c -o /dev/null -X POST -H 'content-type: application/json' -d "{\"correo\":\"otro@sur.co\",\"contrasena\":\"x$i\",\"instalacion\":\"$INST2\"}" "$B/api/activar"; done
c -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d "{\"correo\":\"otro@sur.co\",\"contrasena\":\"x\",\"instalacion\":\"$INST2\"}" "$B/api/activar" | grep -q 429 && ok "después de 8 intentos con un correo: 429 (espere 15 min)"
c -b "$TMP/g6" "$B/panel/acueducto/$ID" | grep -q 'pc-liberado' && ok "el historial registra lo que pasó" || bad "el historial no registró lo que pasó"
echo "PRUEBA DEL SERVIDOR DE LICENCIAS: OK"
