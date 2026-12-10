#!/usr/bin/env bash
# AUDITORÍA DE SEGURIDAD de UndreoCol con herramientas estándar de código abierto. Se puede repetir antes de cada versión.
#
#   scripts/auditoria/auditar.sh              todo (tarda ~30 minutos la primera vez por las descargas)
#   scripts/auditoria/auditar.sh rapida       sin el escaneo dinámico del túnel (ZAP/nuclei): ~5 minutos
#
# Qué revisa y con qué (cada herramienta se descarga con su huella SHA-256 verificada a ~/.cache/undreocol-auditoria):
#   1. Secretos en TODO el historial de git ............ gitleaks (MIT)         · falsos positivos revisados: .gitleaksignore
#   2. Vulnerabilidades en dependencias (4 lockfiles) .. osv-scanner (Apache-2)  · aceptados con fecha: osv-scanner.toml
#      y npm audit de producción (fe, movil, servidor-licencias)
#   3. Secretos y configuración peligrosa en archivos ... trivy (Apache-2)       · aceptados: .trivyignore
#   4. Análisis estático del código (JS, PHP, Python) ... semgrep (LGPL-2.1, reglas p/security-audit, p/owasp-top-ten, p/secrets)
#   5. Auditoría del túnel (lo que sale a internet) ..... instalacion/pruebas/auditoria_tunel.sh: instancia real + batería de
#      evasión propia (~400 comprobaciones), nuclei (MIT) y OWASP ZAP (Apache-2.0, escaneo activo con un lector ingresado)
# Sale con 1 si algo grave aparece. NUNCA ataca internet ni Cloudflare: todo es contra 127.0.0.1 o contra el repositorio.
set -uo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"; cd "$RAIZ"
MODO="${1:-completa}"
CACHE="${UNDREOCOL_AUDITORIA_CACHE:-$HOME/.cache/undreocol-auditoria}"; BIN="$CACHE/bin"; DL="$CACHE/descargas"
mkdir -p "$BIN" "$DL"
FALLAS=()
paso() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
ok() { printf '  ✔ %s\n' "$*"; }
mal() { printf '  ✘ %s\n' "$*"; FALLAS+=("$*"); }

# Baja el último lanzamiento de un repositorio de GitHub y verifica su SHA-256 contra el que publica GitHub.
bajar() { # repo regex-del-nombre destino
  local repo="$1" pat="$2" dest="$3" info url nom hash
  [ -s "$dest" ] && return 0
  info="$(curl -fsSL -m 40 --retry 3 "https://api.github.com/repos/$repo/releases/latest" | python3 -c "
import sys,json,re
d=json.load(sys.stdin)
a=next((x for x in d['assets'] if re.fullmatch(sys.argv[1],x['name'])),None)
print(a['browser_download_url'],a['name'],(a.get('digest') or '').replace('sha256:','')) if a else sys.exit(1)" "$pat")" || { echo "No encontré $repo"; return 1; }
  read -r url nom hash <<<"$info"
  [ -n "$hash" ] || { echo "GitHub no publica la huella de $nom: no se instala"; return 1; }
  curl -fsSL --retry 5 --retry-delay 3 -m 1500 -o "$DL/$nom" "$url" || return 1
  echo "$hash  $DL/$nom" | sha256sum -c --quiet - || { echo "HUELLA INCORRECTA: $nom"; rm -f "$DL/$nom"; return 1; }
  case "$nom" in
    *.tar.gz) tar xzf "$DL/$nom" -C "$BIN" "$(basename "$dest")" ;;
    *.zip) unzip -oq "$DL/$nom" "$(basename "$dest")" -d "$BIN" ;;
    *) cp "$DL/$nom" "$dest" ;;
  esac
  chmod +x "$dest"
}

paso "0. Herramientas (descarga verificada con SHA-256)"
bajar gitleaks/gitleaks 'gitleaks_[0-9.]+_linux_x64\.tar\.gz' "$BIN/gitleaks" && ok "gitleaks $("$BIN/gitleaks" version)" || mal "no se pudo instalar gitleaks"
bajar google/osv-scanner 'osv-scanner_linux_amd64' "$BIN/osv-scanner" && ok "osv-scanner" || mal "no se pudo instalar osv-scanner"
bajar aquasecurity/trivy 'trivy_[0-9.]+_Linux-64bit\.tar\.gz' "$BIN/trivy" && ok "trivy $("$BIN/trivy" --version | head -1)" || mal "no se pudo instalar trivy"
if [ ! -x "$BIN/semgrep" ]; then UV_TOOL_DIR="$CACHE/uv" UV_TOOL_BIN_DIR="$BIN" uv tool install semgrep >/dev/null 2>&1 || mal "no se pudo instalar semgrep (necesita uv)"; fi
[ -x "$BIN/semgrep" ] && ok "semgrep $("$BIN/semgrep" --version 2>/dev/null | tail -1)"

paso "1. Secretos en todo el historial de git (gitleaks)"
if [ -x "$BIN/gitleaks" ]; then
  "$BIN/gitleaks" git --no-banner --redact . >/tmp/gitleaks.out 2>&1 && ok "$(git rev-list --all | wc -l) commits revisados: sin secretos (los falsos positivos revisados están en .gitleaksignore)" || { tail -5 /tmp/gitleaks.out; mal "gitleaks encontró posibles secretos"; }
fi

paso "2. Dependencias con vulnerabilidades conocidas"
if [ -x "$BIN/osv-scanner" ]; then
  "$BIN/osv-scanner" scan source --config osv-scanner.toml --lockfile be/composer.lock --lockfile fe/package-lock.json --lockfile movil/package-lock.json --lockfile servidor-licencias/package-lock.json >/tmp/osv.out 2>&1 \
    && ok "osv-scanner: ningún aviso (4 aceptados y con fecha en osv-scanner.toml)" || { grep -E "^\|" /tmp/osv.out | head -12; mal "osv-scanner encontró avisos nuevos"; }
fi
for d in fe movil servidor-licencias; do
  ( cd "$d" && timeout 120 npm audit --omit=dev --audit-level=low >/tmp/npm-$d.out 2>&1 ) && ok "npm audit (producción) de $d: 0 vulnerabilidades" || { tail -5 /tmp/npm-$d.out; mal "npm audit de $d"; }
done
( cd be && timeout 120 composer audit --locked >/tmp/composer.out 2>&1 ) && ok "composer audit: 0 avisos" || { tail -3 /tmp/composer.out; echo "  (composer audit depende de packagist.org; osv-scanner ya revisó composer.lock)"; }

paso "3. Secretos y configuración peligrosa (trivy)"
if [ -x "$BIN/trivy" ]; then
  TRIVY_CACHE_DIR="$CACHE/trivy" "$BIN/trivy" fs --scanners secret,misconfig --skip-dirs be/vendor --skip-dirs '**/node_modules' --skip-dirs be/storage --skip-dirs servidor-licencias/.wrangler \
    --skip-dirs movil/android/app/build --skip-dirs fe/dist --severity MEDIUM,HIGH,CRITICAL --exit-code 1 --quiet . >/tmp/trivy.out 2>&1 && ok "trivy: sin secretos ni configuraciones peligrosas" || { tail -15 /tmp/trivy.out; mal "trivy encontró algo"; }
fi

paso "4. Análisis estático del código que se ENTREGA (semgrep)"
# Solo el código del producto: servidor de licencias, backend PHP, frontend y código nativo del APK. Las herramientas de
# desarrollo y de pruebas (scripts/, tests, pruebas/) hablan con 127.0.0.1 por HTTP a propósito y no se analizan.
if [ -x "$BIN/semgrep" ]; then
  SEMGREP_SEND_METRICS=off "$BIN/semgrep" scan --metrics=off --quiet --error \
    --config p/javascript --config p/typescript --config p/react --config p/php --config p/java --config p/security-audit --config p/owasp-top-ten --config p/secrets \
    --exclude vendor --exclude node_modules \
    servidor-licencias/src be/app be/routes be/config fe/src movil/android/app/src/main/java >/tmp/semgrep.out 2>&1 \
    && ok "semgrep: sin hallazgos (los revisados llevan «nosemgrep» con su justificación)" || { tail -25 /tmp/semgrep.out; mal "semgrep encontró hallazgos"; }
fi

if [ "$MODO" != "rapida" ]; then
  paso "5. Auditoría dinámica del túnel (instancia real + evasión + nuclei + OWASP ZAP)"
  echo "  Necesita nuclei, sus plantillas y ZAP con sus complementos (ver instalacion/pruebas/auditoria_tunel.sh)."
  if [ -n "${NUCLEI:-}" ] && [ -n "${ZAP_SH:-}" ]; then
    T="$(mktemp -d /tmp/undreocol-auditoria.XXXXXX)"
    instalacion/construir_paquete.sh "$T/dist" >"$T/construir.out" 2>&1 || { tail -5 "$T/construir.out"; mal "no se pudo armar el paquete"; }
    PQ="$(ls -td "$T"/dist/UndreoCol-*-windows 2>/dev/null | head -1)"
    [ -n "$PQ" ] && instalacion/pruebas/auditoria_tunel.sh "$PQ" "$T" && ok "auditoría del túnel sin fallas" || mal "la auditoría del túnel tuvo fallas (ver $T/auditoria*.out)"
  else
    echo "  (omitida: defina NUCLEI=<ruta> y ZAP_SH=<ruta>/zap.sh, y opcionalmente NUCLEI_PLANTILLAS y ZAP_HOME; o use «rapida»)"
  fi
fi

paso "Resultado"
if [ "${#FALLAS[@]}" -eq 0 ]; then printf '\033[32mAUDITORÍA SIN HALLAZGOS NUEVOS.\033[0m\n'; exit 0; fi
printf '\033[31m%d problema(s):\033[0m\n' "${#FALLAS[@]}"; printf '  - %s\n' "${FALLAS[@]}"; exit 1
