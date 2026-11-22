#!/usr/bin/env bash
# PRUEBA 4 — Desinstalar CONSERVANDO los datos, reinstalar y recuperarlo todo (misma base,
# fotos, llave de la app, dirección y CA); después desinstalar BORRANDO los datos.
# Usa la instancia B que dejó la prueba 3.
#
#   instalacion/pruebas/prueba_desinstalacion.sh <paquete> <carpeta-de-trabajo>
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/comun.sh"
PAQ="${1:?Uso: $0 <paquete> <trabajo>}"; TRAB="$(realpath -m "${2:?Falta la carpeta de trabajo}")"
B="$TRAB/B"; IP="$(ip_local)"
ok() { echo "  ✔ $*"; }
bad() { echo "  ✘ $*"; exit 1; }
[ -f "$B/app/be/artisan" ] || { echo "Primero corra las pruebas 1 a 3"; exit 2; }
verificar() { ( cd "$B/app/be" && php artisan undreocol:verificar | grep -v '^migraciones' ); }
appkey() { grep '^APP_KEY=' "$1" | cut -d= -f2-; }

verificar > "$TRAB/d-antes.txt"
KEY="$(appkey "$B/app/be/.env")"
CA_ANTES="$(sha256sum "$(ca_dir "$B")/root.crt" | cut -d' ' -f1)"

echo "== A. Desinstalar conservando los datos"
pwsh -NoProfile -File "$B/scripts/desinstalar.ps1" -Raiz "$B" -HerramientasDelSistema > "$TRAB/desinstalar1.out" 2>&1 || { tail -20 "$TRAB/desinstalar1.out"; bad "desinstalar falló"; }
[ ! -e "$B/app" ] && [ ! -e "$B/scripts" ] && ok "el programa se quitó (app, scripts)" || bad "quedó el programa"
[ -f "$B/datos/database.sqlite" ] && ok "la base sigue en datos\\" || bad "se borró la base"
[ -n "$(ls -A "$B/datos/storage/app" 2>/dev/null)" ] && ok "las fotos siguen en datos\\" || bad "se borraron las fotos"
[ -f "$B/datos/config/env.conservado" ] && ok "la configuración (.env) quedó guardada en datos\\config" || bad "no se guardó el .env"
[ -f "$B/LEAME-DATOS-CONSERVADOS.txt" ] && ok "deja una nota explicando que los datos se conservaron"
c -s --max-time 5 -o /dev/null "https://$IP:$HTTPS_PUERTO/api/health" -k && bad "el servidor sigue respondiendo" || ok "el servidor quedó detenido"

echo "== B. Reinstalar: recupera todo"
instalar_prueba "$PAQ" "$B" -ArchivoResumen "$TRAB/resumen-reinstalar.txt" > "$TRAB/reinstalar.out" 2>&1 || { tail -30 "$TRAB/reinstalar.out"; bad "la reinstalación falló"; }
grep -q 'se reinstala el programa y se conservan' "$TRAB/reinstalar.out" && ok "detectó los datos conservados" || bad "no detectó la reinstalación"
verificar | diff - "$TRAB/d-antes.txt" && ok "cifras idénticas (usuarios, lecturas, facturas, fotos)" || bad "los datos cambiaron"
[ "$(appkey "$B/app/be/.env")" = "$KEY" ] && ok "misma APP_KEY" || bad "cambió la APP_KEY"
[ "$(sha256sum "$(ca_dir "$B")/root.crt" | cut -d' ' -f1)" = "$CA_ANTES" ] && ok "misma CA: los celulares no reinstalan el certificado" || bad "cambió la CA"
[ ! -e "$B/datos/config/env.conservado" ] && ok "se limpió el .env conservado"
grep -q "https://$IP:$HTTPS_PUERTO" "$TRAB/resumen-reinstalar.txt" && ! grep -q 'Contraseña temporal' "$TRAB/resumen-reinstalar.txt" \
  && ok "el resumen trae la dirección y NO inventa una contraseña nueva" || bad "resumen incorrecto"
esperar_https "$B" && ok "responde por HTTPS" || bad "no responde"
TOKEN=$(c -s --cacert "$(ca_dir "$B")/root.crt" -H 'Content-Type: application/json' -H 'Accept: application/json' -d '{"login":"admin","password":"Admin-Offline-1"}' "https://$IP:$HTTPS_PUERTO/api/auth/login" | python3 -c 'import sys,json; print(json.load(sys.stdin).get("token",""))')
[ -n "$TOKEN" ] && ok "el administrador entra con SU contraseña de siempre" || bad "login tras reinstalar"

echo "== C. Desinstalar borrando los datos"
pwsh -NoProfile -File "$B/scripts/desinstalar.ps1" -Raiz "$B" -HerramientasDelSistema -BorrarDatos > "$TRAB/desinstalar2.out" 2>&1 || { tail -20 "$TRAB/desinstalar2.out"; bad "desinstalar -BorrarDatos falló"; }
[ ! -e "$B" ] && ok "no quedó nada de UndreoCol" || bad "quedaron archivos: $(ls -A "$B")"
echo "PRUEBA 4: OK"
