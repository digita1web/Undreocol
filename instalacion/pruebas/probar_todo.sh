#!/usr/bin/env bash
# Corre las tres pruebas de instalación en Linux, en orden, desde cero:
#   1) instalación + HTTPS + app sin conexión  2) copia cifrada + restauración  3) actualización
#   4) desinstalar conservando datos, reinstalar y desinstalar borrando
#   instalacion/pruebas/probar_todo.sh [carpeta-de-trabajo]
# Tarda ~10 minutos. Requiere pwsh, caddy, restic, rclone (solo como "R2" falso), php 8.4, node 22 y Chromium.
set -euo pipefail
AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TRAB="$(realpath -m "${1:-/tmp/undreocol-pruebas}")"
mkdir -p "$TRAB"
# Se borra lo de corridas anteriores: si no, podría probarse un paquete viejo.
rm -rf "$TRAB/dist"
"$AQUI/../construir_paquete.sh" "$TRAB/dist" > "$TRAB/construir.out" 2>&1 || { tail -20 "$TRAB/construir.out"; exit 1; }
PAQ="$(ls -td "$TRAB"/dist/UndreoCol-*-windows | head -1)"
[ -f "$PAQ/app/be/VERSION.json" ] || { echo "El paquete no trae VERSION.json: $PAQ"; exit 1; }
echo "Paquete: $(basename "$PAQ")"
"$AQUI/prueba_https_sin_conexion.sh" "$PAQ" "$TRAB" 2>&1 | tee "$TRAB/prueba1.out" | tail -3
"$AQUI/prueba_restauracion.sh" "$PAQ" "$TRAB"       2>&1 | tee "$TRAB/prueba2.out" | tail -3
"$AQUI/prueba_actualizacion.sh" "$PAQ" "$TRAB"      2>&1 | tee "$TRAB/prueba3.out" | tail -3
"$AQUI/prueba_kit.sh" "$PAQ" "$TRAB"               2>&1 | tee "$TRAB/prueba3b.out" | tail -3
"$AQUI/prueba_desinstalacion.sh" "$PAQ" "$TRAB"     2>&1 | tee "$TRAB/prueba4.out" | tail -3
echo "TODAS LAS PRUEBAS PASARON"
