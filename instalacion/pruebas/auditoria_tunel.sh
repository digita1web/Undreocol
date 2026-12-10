#!/usr/bin/env bash
# AUDITORÍA del sitio que sale por el túnel de Cloudflare: monta una instancia real (scripts de PowerShell, Caddy real,
# Laravel real, base limpia) y le lanza (1) la batería de evasión de auditoria_tunel.py y (2) opcionalmente nuclei y
# OWASP ZAP (escaneo activo con un lector ya ingresado) si están disponibles. NUNCA toca internet ni Cloudflare: todo es contra 127.0.0.1.
#
#   instalacion/pruebas/auditoria_tunel.sh <paquete> <carpeta-de-trabajo>
#   NUCLEI=/ruta/nuclei NUCLEI_PLANTILLAS=/ruta/plantillas ZAP_SH=/ruta/ZAP_2.17.1/zap.sh ZAP_HOME=/ruta/zap-home (con los complementos automation, ascanrules, pscanrules, reports y requester) instalacion/pruebas/auditoria_tunel.sh …
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/comun.sh"
PAQ="${1:?Uso: $0 <carpeta del paquete> <carpeta de trabajo>}"; TRAB="$(realpath -m "${2:?Falta la carpeta de trabajo}")"
A="$TRAB/auditoria"; mkdir -p "$TRAB"
detener_prueba "$A"; rm -rf "$A"
trap 'detener_prueba "$A"' EXIT
echo "== Montando la instancia de prueba (instalación real, token del túnel FALSO)"
TOKEN_FALSO="$(python3 -c 'import base64,json;print(base64.b64encode(json.dumps({"a":"0123456789abcdef0123456789abcdef","t":"11111111-2222-3333-4444-555555555555","s":"c2VjcmV0by1kZS1wcnVlYmEtbXV5LWxhcmdv"}).encode()).decode())')"
UNDREOCOL_TOKEN_TUNEL="$TOKEN_FALSO" instalar_prueba "$PAQ" "$A" -UrlPublica https://prueba.undreocol.com -ArchivoResumen "$TRAB/resumen-auditoria.txt" > "$TRAB/auditoria-instalacion.out" 2>&1 || { tail -20 "$TRAB/auditoria-instalacion.out"; exit 1; }
esperar_https "$A" || { echo "El servidor no responde"; exit 1; }
for i in $(seq 1 20); do [ "$(c -s -o /dev/null -w '%{http_code}' -H 'Host: prueba.undreocol.com' http://127.0.0.1:8081/api/health)" = 200 ] && break; sleep 1; done

echo "== 1. Batería de evasión contra el sitio del túnel (127.0.0.1:8081)"
FALLO=0
python3 "$(dirname "${BASH_SOURCE[0]}")/auditoria_tunel.py" 127.0.0.1:8081 || FALLO=1

if [ -n "${NUCLEI:-}" ] && [ -x "${NUCLEI}" ]; then
  echo "== 2. nuclei (plantillas de exposiciones, configuraciones, CVE y tecnologías) contra el túnel"
  "$NUCLEI" -u http://127.0.0.1:8081 -H 'Host: prueba.undreocol.com' ${NUCLEI_PLANTILLAS:+-t "$NUCLEI_PLANTILLAS"} -severity info,low,medium,high,critical -etags dos,fuzz,intrusive -silent -no-color -timeout 8 -rate-limit 100 -disable-update-check -o "$TRAB/nuclei-tunel.txt" 2>&1 | tail -5 || true
  echo "   hallazgos de nuclei: $(wc -l < "$TRAB/nuclei-tunel.txt" 2>/dev/null || echo 0)"
  [ -s "$TRAB/nuclei-tunel.txt" ] && cat "$TRAB/nuclei-tunel.txt" | head -20
fi
if [ -n "${ZAP_SH:-}" ] && [ -x "$ZAP_SH" ]; then
  echo "== 3. OWASP ZAP: escaneo ACTIVO de la API del lector (con un lector ya ingresado) por el túnel"
  CLAVE_ADMIN="$(grep -oP 'Contraseña temporal:\s+\K\S+' "$TRAB/auditoria-instalacion.out" | head -1)"
  node "$(dirname "${BASH_SOURCE[0]}")/auditoria_semilla.mjs" http://127.0.0.1:8000/api "$CLAVE_ADMIN" "$TRAB/semilla.json"
  python3 - "$TRAB" <<'PY'
import json, sys
t = sys.argv[1]
sem = json.load(open(f'{t}/semilla.json'))
B = 'http://127.0.0.1:8081'
H = ['Accept: application/json', 'Content-Type: application/json']
def req(m, ruta, cuerpo=None):
    r = {'url': B + ruta, 'method': m, 'headers': H}
    if cuerpo is not None: r['data'] = json.dumps(cuerpo)
    return r
cid = sem['customerId']
reqs = [
    req('GET', '/api/health'),
    req('POST', '/api/auth/login', {'login': 'lector_aud', 'password': 'x'}),
    req('POST', '/api/auth/emparejar', {'codigo': 'ABCD-1234'}),
    req('GET', '/api/auth/me'),
    req('GET', '/api/petugas/account'),
    req('GET', '/api/petugas/dashboard'),
    req('GET', '/api/petugas/customers?per_page=20&page=1'),
    req('POST', '/api/petugas/meter-readings', {'customer_id': cid, 'previous_meter': 1, 'current_meter': 9, 'period_month': 1, 'period_year': 2026}),
    req('POST', '/api/petugas/meter-readings/sync', {'readings': [{'client_uuid': '11111111-2222-3333-4444-555555555555', 'customer_id': cid, 'previous_meter': 1, 'current_meter': 9, 'period_month': 1, 'period_year': 2026}]}),
    req('POST', '/api/petugas/receipt-shares', {'client_uuid': '22222222-2222-3333-4444-555555555555', 'customer_id': cid, 'channel': 'whatsapp'}),
    req('POST', '/api/petugas/meters/assign', {'customer_id': cid, 'meter_serial': '26012680'}),
]
plan = {
    'env': {'contexts': [{'name': 'tunel', 'urls': [B], 'includePaths': [B + '/api/.*']}], 'parameters': {'failOnError': True, 'progressToStdout': True}},
    'jobs': [
        {'type': 'passiveScan-config', 'parameters': {'scanOnlyInScope': True}},
        {'type': 'replacer', 'rules': [{'description': 'lector ya ingresado', 'matchType': 'REQ_HEADER', 'matchString': 'Authorization', 'matchRegex': False, 'replacementString': 'Bearer ' + sem['token']}]},
        {'type': 'requestor', 'requests': reqs},
        {'type': 'activeScan', 'parameters': {'context': 'tunel', 'maxScanDurationInMins': 12, 'maxRuleDurationInMins': 2, 'threadPerHost': 1, 'delayInMs': 700},
         'policyDefinition': {'defaultStrength': 'medium', 'defaultThreshold': 'medium'}},
        {'type': 'passiveScan-wait', 'parameters': {'maxDuration': 3}},
        {'type': 'report', 'parameters': {'template': 'traditional-json', 'reportDir': t, 'reportFile': 'zap-informe'}},
    ],
}
json.dump(plan, open(f'{t}/zap-plan.yaml', 'w'), ensure_ascii=False)   # JSON es YAML válido
PY
  rm -f "$TRAB/zap-informe.json"; ZAP_FALLO=0
  JAVA_OPTS="-Xmx1g" timeout 1500 "$ZAP_SH" -cmd -silent -notel -port 8090 -dir "${ZAP_HOME:-$TRAB/zap-home}" -autorun "$TRAB/zap-plan.yaml" > "$TRAB/zap.out" 2>&1 || ZAP_FALLO=1
  tail -3 "$TRAB/zap.out" | cut -c1-200
  python3 - "$TRAB/zap-informe.json" <<'PY' || FALLO=1
import json, sys, collections
try: d = json.load(open(sys.argv[1]))
except Exception as e: print('   ZAP no dejó informe:', e); sys.exit(1)
niveles = {'3': 'ALTO', '2': 'MEDIO', '1': 'BAJO', '0': 'INFO'}
cuenta = collections.Counter(); graves = []
for sitio in d.get('site', []):
    for a in sitio.get('alerts', []):
        cuenta[niveles.get(str(a['riskcode']), '?')] += 1
        if str(a['riskcode']) in ('3', '2'): graves.append((niveles[str(a['riskcode'])], a['name'], [i['uri'] for i in a.get('instances', [])][:3]))
print('   alertas de ZAP:', dict(cuenta))
for n, nombre, uris in graves: print(f'   [{n}] {nombre}  {uris}')
sys.exit(1 if any(g[0] == 'ALTO' for g in graves) else 0)
PY
fi
[ "$FALLO" = 0 ] && echo "AUDITORÍA DEL TÚNEL: TERMINADA SIN FALLAS" || { echo "AUDITORÍA DEL TÚNEL: HAY FALLAS"; exit 1; }
