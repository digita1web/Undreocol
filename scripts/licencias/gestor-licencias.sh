#!/usr/bin/env bash
# Gestor de licencias de UndreoCol (solo para el PROVEEDOR, Mateo Castro).
# Ventanas sencillas (Zenity) para emitir, renovar y revisar licencias, con un
# registro de qué acueducto tiene cuál licencia y cuándo vence.
#
#   scripts/licencias/gestor-licencias.sh            abre el menú
#   scripts/licencias/gestor-licencias.sh --instalar crea el ícono en el escritorio y en el menú
#
# Usa scripts/licencias/licencia.php (la firma) y la llave privada de
# ~/.undreocol/licencia-privada.key. El registro queda en ~/.undreocol/licencias.csv
# y cada clave emitida también en ~/Documentos/UndreoCol-licencias/ para enviarla.
set -uo pipefail

AQUI="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)"
REPO="$(cd "$AQUI/../.." && pwd)"
HERRAMIENTA="$AQUI/licencia.php"
DIR_PRIVADO="$HOME/.undreocol"
LLAVE="$DIR_PRIVADO/licencia-privada.key"
REGISTRO="$DIR_PRIVADO/licencias.csv"
DOCS="$(xdg-user-dir DOCUMENTS 2>/dev/null || echo "$HOME/Documentos")/UndreoCol-licencias"
ICONO="$REPO/undreocol_brand_kit/icons/app/icon-256.png"
TITULO="Licencias UndreoCol"
PHP="$(command -v php || true)"; [ -x "$PHP" ] || PHP="$HOME/.local/bin/php"

z() { zenity --title="$TITULO" --window-icon="$ICONO" "$@" 2>/dev/null; }
error() { z --error --width=420 --text="$1"; }
hoy() { date +%F; }

if [ "${1:-}" = "--instalar" ]; then
  APPS="$HOME/.local/share/applications"; mkdir -p "$APPS"
  ESCRITORIO="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
  cat > "$APPS/undreocol-licencias.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Licencias UndreoCol
Comment=Emitir, renovar y revisar las licencias de los acueductos
Exec=$AQUI/gestor-licencias.sh
Icon=$ICONO
Terminal=false
Categories=Office;
EOF
  chmod +x "$APPS/undreocol-licencias.desktop" "$AQUI/gestor-licencias.sh"
  if [ -d "$ESCRITORIO" ]; then
    cp "$APPS/undreocol-licencias.desktop" "$ESCRITORIO/"
    chmod +x "$ESCRITORIO/undreocol-licencias.desktop"
    gio set "$ESCRITORIO/undreocol-licencias.desktop" metadata::trusted true 2>/dev/null || true
  fi
  echo "Listo: ícono «Licencias UndreoCol» en el escritorio y en el menú de aplicaciones."
  exit 0
fi

command -v zenity >/dev/null || { echo "Falta zenity (sudo apt install zenity)."; exit 1; }
[ -x "$PHP" ] || { error "No encuentro PHP. Debe estar en ~/.local/bin/php (ver HARNESS.md)."; exit 1; }
mkdir -p "$DIR_PRIVADO" "$DOCS"; chmod 700 "$DIR_PRIVADO"
[ -f "$REGISTRO" ] || echo "emitida;id;acueducto;nit;vence;meses;clave" > "$REGISTRO"

if [ ! -f "$LLAVE" ]; then
  if z --question --width=460 --text="No hay llave maestra en este PC.\n\n¿Crearla ahora? Es la que firma las licencias: se crea UNA sola vez y hay que guardar una copia en una USB."; then
    "$PHP" "$HERRAMIENTA" crear-llaves > /tmp/undreocol-llaves.txt 2>&1
    z --info --width=520 --text="$(cat /tmp/undreocol-llaves.txt)\n\nIMPORTANTE: la llave PÚBLICA de arriba debe ir en be/config/licencia.php."
    rm -f /tmp/undreocol-llaves.txt
  else
    exit 0
  fi
fi

# Emite una licencia: $1=acueducto $2=nit $3=meses $4=desde (AAAA-MM-DD)
emitir() {
  local salida json
  salida="$("$PHP" "$HERRAMIENTA" emitir --acueducto "$1" ${2:+--nit "$2"} --meses "$3" --desde "$4" --json 2>&1)" || { error "No se pudo emitir la licencia:\n\n$salida"; return 1; }
  json="$salida"
  local id vence clave
  id="$(printf '%s' "$json" | "$PHP" -r '$d=json_decode(stream_get_contents(STDIN),true); echo $d["id"];')"
  vence="$(printf '%s' "$json" | "$PHP" -r '$d=json_decode(stream_get_contents(STDIN),true); echo $d["vence"];')"
  clave="$(printf '%s' "$json" | "$PHP" -r '$d=json_decode(stream_get_contents(STDIN),true); echo $d["clave"];')"
  [ -n "$clave" ] || { error "La herramienta no devolvió una clave."; return 1; }
  # Registro (sin punto y coma en los textos)
  printf '%s;%s;%s;%s;%s;%s;%s\n' "$(hoy)" "$id" "${1//;/,}" "${2//;/,}" "$vence" "$3" "$clave" >> "$REGISTRO"
  # Archivo listo para enviar
  local archivo="$DOCS/$(printf '%s' "$1" | tr -c 'A-Za-z0-9áéíóúÁÉÍÓÚñÑ' '-' | sed 's/-\+/-/g; s/^-//; s/-$//')-vence-$vence.txt"
  cat > "$archivo" <<EOF
Licencia de UndreoCol
Acueducto: $1
Vence: $vence

Clave (cópiela completa y péguela en el instalador o en Ajustes → Licencia):

$clave
EOF
  z --entry --width=720 --text="<b>Licencia lista</b> para <b>$1</b> · vence el <b>$vence</b>\n\nSeleccione la clave con <b>Ctrl+A</b> y cópiela con <b>Ctrl+C</b> para enviarla por WhatsApp o correo.\nTambién quedó guardada en:\n$archivo" --entry-text="$clave" >/dev/null
}

nueva() {
  local datos
  datos="$(z --forms --width=480 --text="Licencia nueva" --separator='|' \
    --add-entry="Nombre del acueducto" --add-entry="NIT (opcional)" \
    --add-combo="Meses pagados" --combo-values="1|3|6|12|24" \
    --add-calendar="Empieza el" --forms-date-format="%Y-%m-%d")" || return
  IFS='|' read -r acueducto nit meses desde <<< "$datos"
  acueducto="$(echo "$acueducto" | xargs)"; nit="$(echo "$nit" | xargs)"
  [ -n "$acueducto" ] || { error "Escriba el nombre del acueducto."; return; }
  [ -n "$meses" ] || meses=12
  [ -n "$desde" ] || desde="$(hoy)"
  emitir "$acueducto" "$nit" "$meses" "$desde"
}

# Última licencia de cada acueducto (acueducto|nit|vence)
ultimas() {
  tail -n +2 "$REGISTRO" | awk -F';' '{ if ($5 > v[$3]) { v[$3]=$5; n[$3]=$4 } } END { for (a in v) print a "|" n[a] "|" v[a] }' | sort
}

renovar() {
  local filas=() a n v
  while IFS='|' read -r a n v; do filas+=("$a" "$v"); done < <(ultimas)
  [ ${#filas[@]} -gt 0 ] || { z --info --text="Todavía no ha emitido licencias."; return; }
  local elegido
  elegido="$(z --list --width=560 --height=420 --text="¿Qué acueducto renueva?" --column="Acueducto" --column="Vence" "${filas[@]}")" || return
  [ -n "$elegido" ] || return
  IFS='|' read -r a n v < <(ultimas | awk -F'|' -v x="$elegido" '$1==x')
  local meses
  meses="$(z --list --width=360 --height=330 --text="Renovar <b>$a</b> (vence el $v).\n¿Cuántos meses pagó?" --column="Meses" 1 3 6 12 24)" || return
  [ -n "$meses" ] || return
  # Desde el vencimiento actual si todavía no ha vencido (no pierde días); si ya venció, desde hoy.
  local desde; desde="$v"; [[ "$v" < "$(hoy)" ]] && desde="$(hoy)"
  emitir "$a" "$n" "$meses" "$desde"
}

ver() {
  local filas=() a n v dias estado
  while IFS='|' read -r a n v; do
    dias=$(( ( $(date -d "$v" +%s) - $(date -d "$(hoy)" +%s) ) / 86400 ))
    if [ "$dias" -lt 0 ]; then estado="VENCIDA"; elif [ "$dias" -le 15 ]; then estado="VENCE PRONTO"; else estado="Vigente"; fi
    filas+=("$a" "$v" "$dias" "$estado")
  done < <(ultimas)
  [ ${#filas[@]} -gt 0 ] || { z --info --text="Todavía no ha emitido licencias."; return; }
  z --list --width=720 --height=460 --text="Última licencia de cada acueducto" \
    --column="Acueducto" --column="Vence" --column="Días que quedan" --column="Estado" "${filas[@]}" >/dev/null
}

revisar() {
  local clave salida
  clave="$(z --entry --width=720 --text="Pegue la clave que quiere revisar (Ctrl+V):")" || return
  salida="$("$PHP" "$HERRAMIENTA" ver "$(echo "$clave" | xargs)" 2>&1)"
  z --info --width=560 --text="$(printf '%s' "$salida" | sed 's/&/\&amp;/g; s/</\&lt;/g')"
}

copia_llave() {
  # Copia CIFRADA y comprobada (respaldar_llave.sh). Se abre en una terminal porque la
  # frase de seguridad se muestra una sola vez y se pide escribirla de vuelta.
  z --info --width=520 --text="Se abrirá una ventana para hacer la copia de seguridad de la llave maestra.\n\nTenga a mano:\n• la memoria USB conectada,\n• papel y lápiz para anotar la frase de seguridad.\n\nLa llave queda CIFRADA en la USB: sin la frase no sirve. Guarde el papel en un lugar distinto al de la USB." || return
  if command -v x-terminal-emulator >/dev/null; then
    x-terminal-emulator -e bash -c "'$AQUI/respaldar_llave.sh'; echo; read -r -p 'Presione Enter para cerrar esta ventana.' _"
  else
    z --info --width=520 --text="Abra una terminal y ejecute:\n\n$AQUI/respaldar_llave.sh"
  fi
}

[ -n "${GESTOR_SOLO_FUNCIONES:-}" ] && return 0 2>/dev/null   # pruebas: cargar funciones sin abrir el menú

while true; do
  opcion="$(z --list --width=460 --height=380 --text="¿Qué quiere hacer?" --column="Opción" \
    "Emitir licencia nueva" "Renovar una licencia" "Ver licencias emitidas" "Revisar una clave" "Copia de seguridad de la llave maestra" "Salir")" || exit 0
  case "$opcion" in
    "Emitir licencia nueva") nueva ;;
    "Renovar una licencia") renovar ;;
    "Ver licencias emitidas") ver ;;
    "Revisar una clave") revisar ;;
    "Copia de seguridad de la llave maestra") copia_llave ;;
    *) exit 0 ;;
  esac
done
