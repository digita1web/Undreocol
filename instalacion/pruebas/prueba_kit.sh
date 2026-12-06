#!/usr/bin/env bash
# PRUEBA 3b — Kit del técnico (instalacion/kit) sobre la instancia B (la deja la prueba 3):
# revisar, licencia desde el kit, avería del servidor → reparar, acta de entrega y
# diagnóstico SIN secretos. Mismos scripts de PowerShell que en Windows (las revisiones
# propias de Windows quedan «solo en Windows»).
#   instalacion/pruebas/prueba_kit.sh <paquete> <carpeta-de-trabajo>
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/comun.sh"
PAQ="${1:?Uso: $0 <paquete> <trabajo>}"; TRAB="$(realpath -m "${2:?Falta la carpeta de trabajo}")"
B="$TRAB/B"; KIT="$TRAB/kit"; IP="$(ip_local)"
ok() { echo "  ✔ $*"; }
bad() { echo "  ✘ $*"; exit 1; }
[ -f "$B/app/be/artisan" ] || { echo "Primero corra las pruebas 1 a 3"; exit 2; }
CA="$(ca_dir "$B")/root.crt"
health() { c -s --cacert "$CA" "https://$IP:$HTTPS_PUERTO/api/health" | grep -q '"status":"ok"'; }
kit() { pwsh -NoProfile -File "$KIT/kit/kit.ps1" -Kit "$KIT" -Raiz "$B" -HerramientasDelSistema "$@"; }

echo "== Kit en una USB de prueba"
rm -rf "$KIT"; mkdir -p "$KIT/kit" "$KIT/licencias" "$KIT/acueductos"
cp "$REPO/instalacion/kit/kit/"*.ps1 "$KIT/kit/"; cp "$REPO/instalacion/kit/UndreoCol Kit.bat" "$REPO/instalacion/kit/LEAME.txt" "$KIT/"
printf 'Versión del kit: prueba\n' > "$KIT/UNDREOCOL-KIT.txt"
esperar_https "$B" || bad "B no responde antes de empezar"

echo "== Revisar"
kit -Accion revisar > "$TRAB/kit1.out" 2>&1 || true
grep -E "\[ *(OK|AVISO|MAL|--) *\]" "$TRAB/kit1.out" | cut -c1-150
grep -q "\[ OK  \] Servidor" "$TRAB/kit1.out" && ok "ve el servidor funcionando" || bad "no vio el servidor"
grep -q "\[ OK  \] Base de datos: íntegra" "$TRAB/kit1.out" && ok "base de datos íntegra" || bad "base de datos"

LLAVE="$HOME/.undreocol/licencia-privada.key"
if [ -f "$LLAVE" ]; then
  echo "== Licencia desde la carpeta «licencias» del kit (sin internet)"
  ( cd "$B/app/be" && php -r 'require "vendor/autoload.php"; $b=fn($s)=>rtrim(strtr(base64_encode($s),"+/","-_"),"="); $k=base64_decode(strtr(trim(file_get_contents($argv[1])),"-_","+/")); $d=["v"=>1,"id"=>"kitprueba","acueducto"=>"Acueducto Prueba Kit","correo"=>"kit@prueba.co","emitida"=>date("Y-m-d"),"vence"=>date("Y-m-d", strtotime("+1 year")),"tipo"=>"sin-internet"]; $c="UNDREOCOL1.".$b(json_encode($d)); echo $c.".".$b(sodium_crypto_sign_detached($c,$k)),"\n";' "$LLAVE" ) > "$KIT/licencias/licencia-acueducto-prueba-kit.undreocol"
  kit -Accion licencia -Licencia "$KIT/licencias/licencia-acueducto-prueba-kit.undreocol" > "$TRAB/kit2.out" 2>&1 && grep -q "Licencia instalada: Acueducto Prueba Kit" "$TRAB/kit2.out" && ok "licencia del kit instalada (un año)" || { cat "$TRAB/kit2.out"; bad "no instaló la licencia"; }
  kit -Accion revisar > "$TRAB/kit3.out" 2>&1 || true
  grep -q "\[ OK  \] Licencia: vigente" "$TRAB/kit3.out" && ok "la revisión ve la licencia vigente" || bad "licencia no vigente"
else
  echo "  (se salta la licencia: no está la llave maestra en este PC)"
fi

echo "== Avería: el servidor se cae → «Diagnosticar y reparar»"
pwsh -NoProfile -Command ". '$B/scripts/comun.ps1'; Iniciar-Entorno -Raiz '$B' -HerramientasDelSistema; Detener-Servidor" >/dev/null 2>&1
sleep 2; health && bad "el servidor sigue arriba (la avería no se produjo)" || ok "servidor caído (avería simulada)"
kit -Accion revisar > "$TRAB/kit4.out" 2>&1 || true
grep -q "\[ MAL \] Servidor" "$TRAB/kit4.out" && ok "el diagnóstico detecta el servidor caído" || bad "no lo detectó"
kit -Accion reparar > "$TRAB/kit5.out" 2>&1 || true
grep -q "Reparando: Servidor" "$TRAB/kit5.out" && ok "lo repara solo" || { tail -20 "$TRAB/kit5.out"; bad "no intentó repararlo"; }
esperar_https "$B" && health && ok "el servidor vuelve a responder por HTTPS" || bad "sigue caído"

echo "== Acta de instalación y entrega"
kit -Accion acta > "$TRAB/kit6.out" 2>&1 || { cat "$TRAB/kit6.out"; bad "no hizo el acta"; }
ACTA="$(ls -t "$KIT"/acueductos/*/acta-*.html | head -1)"
grep -q "Acta de instalación y entrega" "$ACTA" && grep -q "Comprobaciones" "$ACTA" && grep -q "Recibe:" "$ACTA" && ok "acta en la USB: $(basename "$(dirname "$ACTA")")/$(basename "$ACTA")" || bad "acta incompleta"
[ -f "$LLAVE" ] && { grep -q "Acueducto Prueba Kit" "$ACTA" && ok "el acta lleva el nombre del acueducto (de la licencia)"; }

echo "== Diagnóstico para soporte (sin secretos)"
kit -Accion recoger > "$TRAB/kit7.out" 2>&1 || { cat "$TRAB/kit7.out"; bad "no recogió el diagnóstico"; }
ZIP="$(ls -t "$KIT"/acueductos/*/diagnostico-*.zip | head -1)"
# La lista se guarda primero: con «unzip | grep -q» y pipefail, grep corta la tubería y falla al azar.
LISTA_ZIP="$(unzip -l "$ZIP")"
grep -q "diagnostico.txt" <<<"$LISTA_ZIP" && grep -q "logs/" <<<"$LISTA_ZIP" && ok "diagnóstico con registros: $(basename "$ZIP")" || bad "diagnóstico incompleto"
grep -Eq "\.env|restic\.clave|r2\.env" <<<"$LISTA_ZIP" && bad "el diagnóstico lleva archivos secretos" || ok "no lleva .env, ni la clave de las copias"
rm -rf "$TRAB/diag"; mkdir -p "$TRAB/diag"; unzip -q "$ZIP" -d "$TRAB/diag"
CLAVE_COPIAS="$(tr -d '\n' < "$B/datos/config/restic.clave")"; APPKEY="$(grep '^APP_KEY=' "$B/app/be/.env" | cut -d= -f2-)"
grep -rqF "$CLAVE_COPIAS" "$TRAB/diag" && bad "la clave de las copias aparece en el diagnóstico" || ok "la clave de las copias NO aparece"
grep -rqF "$APPKEY" "$TRAB/diag" && bad "el APP_KEY aparece en el diagnóstico" || ok "el APP_KEY NO aparece"
echo "== Paquete recortado: los PDF siguen saliendo bien"
TAM="$( cd "$B/app/be" && php -r 'require "vendor/autoload.php"; $app = require "bootstrap/app.php"; $app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
$html = "<p style=\"font-family:DejaVu Sans\">Señor Muñoz: \$45.000 — acción</p><p style=\"font-family:Times\">Factura</p><p style=\"font-family:DejaVu Sans Mono\">0001</p><p style=\"font-family:DejaVu Serif\">x</p>";
echo strlen(Barryvdh\DomPDF\Facade\Pdf::loadHTML($html)->output());' 2>&1 )"
[[ "$TAM" =~ ^[0-9]+$ ]] && [ "$TAM" -gt 1000 ] && ok "PDF con tildes y eñes generado ($TAM bytes), incluso pidiendo una tipografía quitada" || bad "falló el PDF: $TAM"
[ ! -d "$B/app/be/vendor/psy" ] && [ ! -f "$B/app/be/vendor/nesbot/carbon/src/Carbon/Lang/fr.php" ] && ok "sin tinker ni traducciones de fechas que no se usan" || bad "el paquete no se recortó"

echo "PRUEBA KIT: OK"
