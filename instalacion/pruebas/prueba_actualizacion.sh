#!/usr/bin/env bash
# PRUEBA 3 — Actualización sin perder datos, rechazo si la copia falla y vuelta atrás si una
# migración falla. Usa la instancia B que dejó la prueba 2 (restaurada, con copias configuradas).
#
#   instalacion/pruebas/prueba_actualizacion.sh <paquete> <carpeta-de-trabajo>
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/comun.sh"
requerir rclone
PAQ="${1:?Uso: $0 <paquete> <trabajo>}"; TRAB="$(realpath -m "${2:?Falta la carpeta de trabajo}")"
B="$TRAB/B"; S3="$TRAB/s3"; IP="$(ip_local)"
ok() { echo "  ✔ $*"; }
bad() { echo "  ✘ $*"; exit 1; }
[ -f "$B/datos/config/copias.json" ] || { echo "Primero corra prueba_restauracion.sh"; exit 2; }
CA="$(ca_dir "$B")/root.crt"
tabla() { ( cd "$B/app/be" && php -r '$p=new PDO("sqlite:".$argv[1]); echo (int)$p->query("select count(*) from sqlite_master where name=".$p->quote($argv[2]))->fetchColumn();' "$B/datos/database.sqlite" "$1" ); }
verificar() { ( cd "$B/app/be" && php artisan undreocol:verificar ); }
snapshots_con_etiqueta() { # $1=etiqueta
  RESTIC_PASSWORD_FILE="$B/datos/config/restic.clave" RESTIC_REPOSITORY="$TRAB/usb/UndreoCol-copias" restic snapshots --tag "$1" --json | python3 -c 'import sys,json; print(len(json.load(sys.stdin)))'
}
arrancar_s3() { rclone serve s3 --addr 127.0.0.1:19000 --auth-key AKPRUEBA,SKPRUEBA "$S3" >"$TRAB/s3.log" 2>&1 & S3PID=$!; sleep 2; }
trap 'kill ${S3PID:-} 2>/dev/null || true' EXIT
actualizar() { # $1=paquete -> código de salida
  pwsh -NoProfile -File "$1/scripts/actualizar.ps1" -Raiz "$B" -HerramientasDelSistema -NoPreguntar -ModoPhp http
}
nuevo_paquete() { # $1=destino $2=version
  rm -rf "$1"; cp -r "$PAQ" "$1"; printf '%s\n' "$2" > "$1/VERSION.txt"
}
health() { c -s --cacert "$CA" "https://$IP:$HTTPS_PUERTO/api/health" | grep -q '"status":"ok"'; }

( cd "$REPO" && git ls-files -m >/dev/null )
verificar > "$TRAB/u-antes.txt"
( cd "$B/datos/storage/app" && find . -type f -name '*.jpg' -exec sha256sum {} + | sort -k2 ) > "$TRAB/u-fotos-antes.txt"
esperar_https "$B" || bad "B no responde antes de empezar"
rm -rf "$B"/app.anterior-* "$B/datos/anterior"

echo "== A. Actualización correcta (versión nueva con una migración nueva)"
arrancar_s3
nuevo_paquete "$TRAB/pkg2" "prueba-2"
cat > "$TRAB/pkg2/app/be/database/migrations/2026_11_21_000001_prueba_actualizacion.php" <<'PHP'
<?php
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
return new class extends Migration {
    public function up(): void { Schema::create('prueba_actualizacion', function (Blueprint $t) { $t->id(); $t->string('nota'); }); }
    public function down(): void { Schema::dropIfExists('prueba_actualizacion'); }
};
PHP
actualizar "$TRAB/pkg2" > "$TRAB/actualizar1.out" 2>&1 && ok "actualizar terminó con código 0" || { tail -40 "$TRAB/actualizar1.out"; bad "la actualización falló"; }
grep -E "Versión instalada|Datos antes|coinciden|ACTUALIZACIÓN" "$TRAB/actualizar1.out" | cut -c1-220
[ "$(tabla prueba_actualizacion)" = 1 ] && ok "la migración nueva se aplicó (tabla prueba_actualizacion)" || bad "no se aplicó la migración"
verificar | grep -v '^migraciones' > "$TRAB/u-despues.txt"; grep -v '^migraciones' "$TRAB/u-antes.txt" | diff - "$TRAB/u-despues.txt" && ok "datos idénticos (suscriptores, lecturas, facturas, fotos)"
( cd "$B/datos/storage/app" && find . -type f -name '*.jpg' -exec sha256sum {} + | sort -k2 ) | diff - "$TRAB/u-fotos-antes.txt" && ok "las fotos no se tocaron (SHA-256 igual)"
[ "$(snapshots_con_etiqueta antes-de-actualizar)" -ge 1 ] && ok "hay una copia cifrada 'antes-de-actualizar' en la USB" || bad "falta la copia previa"
ls -d "$B"/datos/anterior/actualizacion-*/database.sqlite >/dev/null && ok "copia local de la base en datos/anterior" || bad "falta la copia local"
ls -d "$B"/app.anterior-* >/dev/null && ok "el código anterior queda en app.anterior-* (vuelta atrás manual posible)"
[ "$(cat "$B/VERSION.txt")" = "prueba-2" ] && ok "VERSION.txt = prueba-2"
esperar_https "$B" && health && ok "el servidor responde por HTTPS tras actualizar"
grep -q "^APP_KEY=base64" "$B/app/be/.env" && ok ".env conservado"

echo "== B. Si la copia cifrada falla en TODOS los destinos, NO se actualiza"
kill "$S3PID"; chmod 000 "$TRAB/usb"; sleep 1
nuevo_paquete "$TRAB/pkg3" "prueba-3"
if actualizar "$TRAB/pkg3" > "$TRAB/actualizar2.out" 2>&1; then bad "actualizó aunque no había ninguna copia"; else ok "se negó a actualizar"; fi
chmod 755 "$TRAB/usb"
grep -q "NO se pudo completar" "$TRAB/actualizar2.out" && ok "mensaje claro para el usuario" || bad "falta el mensaje"
[ "$(cat "$B/VERSION.txt")" = "prueba-2" ] && ok "la versión sigue siendo prueba-2" || bad "cambió la versión"
esperar_https "$B" && health && ok "el servidor sigue respondiendo"

echo "== B2. Si falla un destino pero otro sí guardó, se actualiza con aviso"
actualizar "$TRAB/pkg3" > "$TRAB/actualizar2b.out" 2>&1 && ok "actualizó (solo la USB guardó)" || { tail -30 "$TRAB/actualizar2b.out"; bad "no actualizó"; }
grep -q "una de las dos copias falló" "$TRAB/actualizar2b.out" && ok "avisó que una copia falló" || bad "no avisó"
[ "$(cat "$B/VERSION.txt")" = "prueba-3" ] && ok "VERSION.txt = prueba-3"
esperar_https "$B" && health && ok "el servidor responde por HTTPS"
verificar | grep -v '^migraciones' | diff - "$TRAB/u-despues.txt" && ok "datos idénticos"

echo "== C. Si una migración falla, vuelve atrás sola"
arrancar_s3
nuevo_paquete "$TRAB/pkg4" "prueba-4"
# (parte de la versión instalada: pkg4 trae también la migración de prueba_actualizacion)
cp "$TRAB/pkg2/app/be/database/migrations/2026_11_21_000001_prueba_actualizacion.php" "$TRAB/pkg4/app/be/database/migrations/"
cat > "$TRAB/pkg4/app/be/database/migrations/2026_11_22_000001_rota.php" <<'PHP'
<?php
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
return new class extends Migration {
    public function up(): void {
        Schema::create('tabla_a_medias', function (Blueprint $t) { $t->id(); });
        throw new RuntimeException('migración rota a propósito');
    }
    public function down(): void { Schema::dropIfExists('tabla_a_medias'); }
};
PHP
if actualizar "$TRAB/pkg4" > "$TRAB/actualizar3.out" 2>&1; then bad "no detectó la migración rota"; else ok "la actualización falló (esperado)"; fi
grep -E "Se volvió a la versión|Se vuelve a la versión" "$TRAB/actualizar3.out" | head -2
[ "$(tabla tabla_a_medias)" = 0 ] && ok "la tabla a medias NO quedó en la base (se restauró la base)" || bad "quedó la tabla a medias"
[ "$(tabla prueba_actualizacion)" = 1 ] && ok "la base conserva lo de la actualización anterior"
verificar | grep -v '^migraciones' | diff - "$TRAB/u-despues.txt" && ok "datos idénticos tras la vuelta atrás"
[ "$(cat "$B/VERSION.txt")" = "prueba-3" ] && ok "VERSION.txt sigue en prueba-3" || bad "VERSION.txt cambió aunque la actualización falló"
[ ! -e "$B/app/be/database/migrations/2026_11_22_000001_rota.php" ] && ok "el código roto no quedó instalado"
esperar_https "$B" && health && ok "el servidor responde por HTTPS tras volver atrás"
echo "PRUEBA 3: OK"
