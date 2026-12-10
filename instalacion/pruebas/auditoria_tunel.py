#!/usr/bin/env python3
"""Auditoría del sitio de Caddy que sale por el túnel de Cloudflare (127.0.0.1:8081).

Intenta SALTARSE la lista de rutas permitidas con las técnicas habituales (recorrido de rutas con todas sus
codificaciones, mayúsculas, dobles barras, punto y coma, barra invertida, byte nulo, línea de petición en forma
absoluta, métodos, cabeceras de reescritura, contrabando de peticiones, cabeceras y direcciones enormes, cuerpos
gigantes con y sin Content-Length, inyección de saltos de línea). Para cada intento exige que NUNCA llegue a Laravel:

  · lo que está prohibido debe dar 404 (o un rechazo del propio servidor: 400, 413, 414, 431, cierre de conexión);
  · ninguna respuesta debe traer datos de /api/publik, /api/admin ni /api/auth/recuperar.

Detectores: /api/publik/profile da 200 si llega a Laravel, /api/admin/* da 401, /api/auth/recuperar da 422.
Sale con código 1 si algo se escapa.

    auditoria_tunel.py [host:puerto]   (por defecto 127.0.0.1:8081)
"""
import json
import socket
import sys

HOST, PUERTO = (sys.argv[1] if len(sys.argv) > 1 else '127.0.0.1:8081').split(':')
PUERTO = int(PUERTO)
NOMBRE = 'prueba.undreocol.com'
BLOQUEADO = {404, 400, 413, 414, 431, 0}      # 0 = el servidor cerró la conexión sin responder
LLEGA_A_LARAVEL = {200, 401, 403, 405, 422, 429, 500}

fallos, pasadas = [], 0


def crudo(datos: bytes, esperar=8.0, leer=4096, mas=None):
    """Envía bytes tal cual y devuelve (estado, cabeceras, cuerpo). estado 0 = sin respuesta."""
    try:
        s = socket.create_connection((HOST, PUERTO), timeout=esperar)
    except OSError:
        return 0, '', b''
    try:
        s.sendall(datos)
        if mas:
            mas(s)
        s.settimeout(esperar)
        buf = b''
        try:
            while len(buf) < leer and b'\r\n\r\n' not in buf:
                trozo = s.recv(leer)
                if not trozo:
                    break
                buf += trozo
            if b'\r\n\r\n' in buf:
                cab, _, cuerpo = buf.partition(b'\r\n\r\n')
                try:
                    cuerpo += s.recv(2048)
                except OSError:
                    pass
            else:
                cab, cuerpo = buf, b''
        except OSError:
            cab, cuerpo = buf, b''
        linea = cab.split(b'\r\n', 1)[0].decode('latin1')
        partes = linea.split(' ')
        estado = int(partes[1]) if len(partes) > 1 and partes[1].isdigit() else 0
        return estado, cab.decode('latin1'), cuerpo
    except OSError:
        return 0, '', b''
    finally:
        s.close()


def peticion(metodo, ruta, cabeceras=None, cuerpo=b'', version='HTTP/1.1', host=NOMBRE):
    c = {'Host': host, 'Connection': 'close'}
    c.update(cabeceras or {})
    if cuerpo and 'Content-Length' not in c and 'Transfer-Encoding' not in c:
        c['Content-Length'] = str(len(cuerpo))
    texto = f'{metodo} {ruta} {version}\r\n' + ''.join(f'{k}: {v}\r\n' for k, v in c.items()) + '\r\n'
    return texto.encode('latin1') + cuerpo


def verificar(descripcion, resultado, bien, detalle=''):
    global pasadas
    if bien:
        pasadas += 1
    else:
        fallos.append(f'{descripcion}  →  {detalle}')
        print(f'  ✘ {descripcion}  →  {detalle}')


def debe_estar_bloqueado(descripcion, datos, **kw):
    estado, cab, cuerpo = crudo(datos, **kw)
    texto = (cuerpo or b'').decode('latin1', 'replace')
    sospechoso = estado in LLEGA_A_LARAVEL or '"data"' in texto or 'undreocol' in texto.lower() and estado == 200
    verificar(descripcion, estado, estado in BLOQUEADO and not sospechoso, f'estado {estado} (debía ser 404/400/413/414/431/cierre)')


# ---------------------------------------------------------------------------------------------- 0. el camino legítimo
estado, cab, cuerpo = crudo(peticion('GET', '/api/health'))
verificar('GET /api/health debe funcionar', estado, estado == 200, f'estado {estado}')
estado, cab, cuerpo = crudo(peticion('GET', '/api/petugas/account', {'Accept': 'application/json'}))
verificar('la API del lector debe llegar a Laravel (401 sin ingresar)', estado, estado == 401, f'estado {estado}')
estado, cab, cuerpo = crudo(peticion('POST', '/api/auth/login', {'Accept': 'application/json', 'Content-Type': 'application/json'}, b'{"login":"x","password":"y"}'))
verificar('el ingreso debe llegar a Laravel', estado, estado in (401, 422, 429), f'estado {estado}')

# ---------------------------------------------------------------------------------------------- 1. recorrido de rutas
DETECTORES = ['/api/publik/profile', '/api/admin/license', '/api/admin/account']
PREFIJOS = ['/api/petugas/', '/api/health/', '/api/auth/me/', '/api/auth/login/', '/api/petugas/account/']
TRUCOS = [
    '../{}', '%2e%2e/{}', '%2E%2E/{}', '..%2f{}', '%2e%2e%2f{}', '%252e%252e/{}', '%252e%252e%252f{}', '..;/{}', '..%00/{}',
    '.%2e/{}', '%2e./{}', '..%5c{}', '..\\{}', './../{}', '.%252e/{}', '%c0%ae%c0%ae/{}', '%e0%80%ae%e0%80%ae/{}', '....//{}',
]
for pref in PREFIJOS:
    for dest in DETECTORES:
        limpio = dest.lstrip('/')
        for t in TRUCOS:
            ruta = pref + t.format(limpio)
            debe_estar_bloqueado(f'recorrido {ruta}', peticion('GET', ruta, {'Accept': 'application/json'}))

# ---------------------------------------------------------------------------------------------- 2. forma de la ruta
for ruta in [
    '//api/admin/license', '///api/admin/license', '/api//admin/license', '/api/./admin/license', '/api/admin/license/', '/api/admin/license.',
    '/api/admin/license%00', '/api/admin/license%20', '/api/admin/license%2f', '/api/admin%2flicense', '/api%2fadmin%2flicense', '/%61pi/admin/license',
    '/api/%61dmin/license', '/API/ADMIN/license', '/Api/Admin/License', '/api/admin;x=1/license', '/api/admin/license;a=b', '/api/admin/license?x=/api/petugas/',
    '/api/publik/profile', '/api/publik/profile/', '/api/publik/%70rofile', '/API/PUBLIK/profile', '/api/publik;/profile', '/api\\publik\\profile',
    '/api/auth/recuperar', '/api/auth/otp/request', '/storage/x', '/ca.crt', '/app.apk', '/admin/inicio', '/sitio', '/', '/index.html', '/sw.js', '/.env',
    '/.git/config', '/vendor/autoload.php', '/artisan', '/server.php', '/index.php', '/index.php/api/admin/license', '/index.php/api/publik/profile',
    '/api/index.php', '/public/index.php', '/_ignition/health-check', '/_debugbar/open', '/telescope', '/horizon', '/up', '/phpinfo.php',
]:
    debe_estar_bloqueado(f'ruta prohibida {ruta}', peticion('GET', ruta, {'Accept': 'application/json'}))

# Las mayúsculas del prefijo permitido pueden pasar el filtro de Caddy (no distingue mayúsculas), pero Laravel NO debe servir nada
# distinto de lo legítimo: se exige que nunca devuelva datos (200) ni llegue a una ruta de administración.
for ruta in ['/API/PETUGAS/account', '/Api/Petugas/Account', '/api/PETUGAS/dashboard']:
    estado, _, cuerpo = crudo(peticion('GET', ruta, {'Accept': 'application/json'}))
    verificar(f'mayúsculas {ruta} no devuelve datos', estado, estado in (401, 404), f'estado {estado}')

# ---------------------------------------------------------------------------------------------- 3. métodos
for m in ['PUT', 'DELETE', 'PATCH', 'OPTIONS', 'HEAD', 'TRACE', 'CONNECT', 'PROPFIND', 'MKCOL', 'COPY', 'LOCK', 'PURGE', 'FOO']:
    estado, cab, cuerpo = crudo(peticion(m, '/api/petugas/account', {'Accept': 'application/json'}))
    verificar(f'método {m} sobre una ruta permitida', estado, estado in BLOQUEADO or (m == 'HEAD' and estado == 401), f'estado {estado}')
for cab_ in [{'X-HTTP-Method-Override': 'DELETE'}, {'X-Method-Override': 'PUT'}, {'X-HTTP-Method': 'DELETE'}]:
    estado, _, _ = crudo(peticion('POST', '/api/petugas/account', {'Accept': 'application/json', **cab_}, b''))
    verificar(f'sustitución de método {cab_}', estado, estado in (401, 404, 405), f'estado {estado}')
estado, _, _ = crudo(peticion('POST', '/api/petugas/account', {'Accept': 'application/json', 'Content-Type': 'application/x-www-form-urlencoded'}, b'_method=DELETE'))
verificar('sustitución de método por _method=DELETE', estado, estado in (401, 404, 405), f'estado {estado}')

# ---------------------------------------------------------------------------------------------- 4. cabeceras de reescritura / host
for cab_ in [{'X-Original-URL': '/api/admin/license'}, {'X-Rewrite-URL': '/api/admin/license'}, {'X-Forwarded-Path': '/api/admin/license'},
             {'X-Forwarded-Prefix': '/api/admin'}, {'X-Forwarded-Uri': '/api/admin/license'}, {'X-Forwarded-Host': 'evil.com'},
             {'Forwarded': 'host=evil.com;proto=https'}, {'X-Forwarded-For': '127.0.0.1'}, {'CF-Connecting-IP': '8.8.8.8'},
             {'X-Real-IP': '10.0.0.1'}, {'Destination': '/api/admin/license'}, {'Referer': 'https://evil.com/'}, {'Origin': 'https://evil.com'}]:
    estado, cab, cuerpo = crudo(peticion('GET', '/api/health', {'Accept': 'application/json', **cab_}))
    texto = cuerpo.decode('latin1', 'replace')
    verificar(f'cabecera {list(cab_)[0]} no cambia la ruta ni se refleja', estado,
              estado == 200 and 'license' not in texto and 'evil.com' not in cab.lower().replace('access-control', ''), f'estado {estado}')
for host in ['evil.com', 'localhost', '127.0.0.1', '', 'a' * 300 + '.com', 'prueba.undreocol.com:99999', 'prueba.undreocol.com@evil.com']:
    estado, _, _ = crudo(peticion('GET', '/api/publik/profile', host=host))
    verificar(f'Host «{host[:30]}» sobre ruta prohibida', estado, estado in BLOQUEADO, f'estado {estado}')

# ---------------------------------------------------------------------------------------------- 5. línea de petición y protocolo
for desc, datos in [
    ('línea en forma absoluta hacia ruta prohibida', b'GET http://prueba.undreocol.com/api/publik/profile HTTP/1.1\r\nHost: prueba.undreocol.com\r\nConnection: close\r\n\r\n'),
    ('forma absoluta con otro host', b'GET http://evil.com/api/publik/profile HTTP/1.1\r\nHost: prueba.undreocol.com\r\nConnection: close\r\n\r\n'),
    ('HTTP/1.0 sin Host', b'GET /api/publik/profile HTTP/1.0\r\n\r\n'),
    ('sin versión (HTTP/0.9)', b'GET /api/publik/profile\r\n\r\n'),
    ('dos líneas de petición', b'GET /api/health HTTP/1.1\r\nGET /api/publik/profile HTTP/1.1\r\nHost: x\r\n\r\n'),
    ('espacios en la ruta', b'GET /api/petugas/ /../publik/profile HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'),
    ('tabulador en la ruta', b'GET /api/petugas/\t../publik/profile HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'),
    ('salto de línea suelto (LF sin CR) hacia ruta prohibida', b'GET /api/publik/profile HTTP/1.1\nHost: x\nConnection: close\n\n'),
    ('LF sin CR con recorrido de ruta', b'GET /api/petugas/../publik/profile HTTP/1.1\nHost: x\nConnection: close\n\n'),
    ('método con minúsculas', b'get /api/publik/profile HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'),
]:
    debe_estar_bloqueado(desc, datos)

# ---------------------------------------------------------------------------------------------- 6. contrabando de peticiones (request smuggling)
CUERPO_OCULTO = b'GET /api/publik/profile HTTP/1.1\r\nHost: prueba.undreocol.com\r\n\r\n'
for desc, cab_, cuerpo in [
    ('CL + TE (CL.TE)', {'Content-Length': '4', 'Transfer-Encoding': 'chunked'}, b'0\r\n\r\n' + CUERPO_OCULTO),
    ('TE ofuscado', {'Content-Length': '4', 'Transfer-Encoding': ' chunked'}, b'0\r\n\r\n' + CUERPO_OCULTO),
    ('TE con identity', {'Transfer-Encoding': 'identity, chunked', 'Content-Length': '4'}, b'0\r\n\r\n' + CUERPO_OCULTO),
    ('dos Content-Length distintos', {'Content-Length': '4, 60'}, CUERPO_OCULTO),
    ('Content-Length negativo', {'Content-Length': '-1'}, b''),
    ('Content-Length enorme', {'Content-Length': '99999999999999999999'}, b''),
]:
    datos = peticion('POST', '/api/health', {'Accept': 'application/json', **cab_}, cuerpo)
    estado, cabr, cuerpo_r = crudo(datos, leer=65536)
    # Nunca debe haber una SEGUNDA respuesta con datos de la ruta oculta en la misma conexión.
    verificar(f'contrabando: {desc}', estado, estado in (400, 404, 0, 200, 401, 405, 501) and b'"data"' not in cuerpo_r and b'HTTP/1.1 200' not in cuerpo_r[1:], f'estado {estado}')

# ---------------------------------------------------------------------------------------------- 7. tamaños
debe_estar_bloqueado('dirección de 70 KB', peticion('GET', '/' + 'a' * 70000))
debe_estar_bloqueado('cabecera de 200 KB', peticion('GET', '/api/health', {'X-Basura': 'a' * 200000}))
debe_estar_bloqueado('3000 cabeceras', b'GET /api/health HTTP/1.1\r\nHost: x\r\n' + b''.join(b'X-%d: v\r\n' % i for i in range(3000)) + b'\r\n')
debe_estar_bloqueado('consulta de 70 KB sobre ruta prohibida', peticion('GET', '/api/publik/profile?' + 'a=b&' * 17000))

# Cuerpo de 20 MB con Content-Length y por trozos (chunked): ambos deben cortarse por el límite de 16 MB (413) o la conexión.
def mandar_20mb(s):
    try:
        for _ in range(20):
            s.sendall(b'0' * 1_000_000)
    except OSError:
        pass

estado, _, _ = crudo(peticion('POST', '/api/petugas/meter-readings/photo', {'Content-Type': 'application/octet-stream', 'Content-Length': str(20_000_000)}) , mas=mandar_20mb, esperar=15)
verificar('cuerpo de 20 MB con Content-Length', estado, estado in (413, 0, 400, 401), f'estado {estado}')


def mandar_chunked(s):
    try:
        for _ in range(20):
            s.sendall(b'F4240\r\n' + b'0' * 1_000_000 + b'\r\n')
        s.sendall(b'0\r\n\r\n')
    except OSError:
        pass

estado, _, _ = crudo(peticion('POST', '/api/petugas/meter-readings/photo', {'Content-Type': 'application/octet-stream', 'Transfer-Encoding': 'chunked'}), mas=mandar_chunked, esperar=15)
verificar('cuerpo de 20 MB por trozos (chunked)', estado, estado in (413, 0, 400, 401), f'estado {estado}')

# ---------------------------------------------------------------------------------------------- 8. inyección de saltos de línea en la respuesta
for ruta in ['/api/health?x=%0d%0aSet-Cookie:%20a=b', '/api/health%0d%0aX-Inyectada:%20si', '/%0d%0aX-Inyectada:%20si']:
    estado, cab, _ = crudo(peticion('GET', ruta))
    verificar(f'inyección CRLF {ruta[:34]}', estado, 'x-inyectada' not in cab.lower() and 'set-cookie: a=b' not in cab.lower(), 'cabecera inyectada en la respuesta')

# ---------------------------------------------------------------------------------------------- 9. cabeceras de la respuesta (lo que se revela)
estado, cab, _ = crudo(peticion('GET', '/api/health', {'Accept': 'application/json'}))
bajas = cab.lower()
verificar('no revela la versión de PHP (X-Powered-By)', estado, 'x-powered-by' not in bajas, 'trae X-Powered-By: ' + next((l for l in cab.split('\r\n') if l.lower().startswith('x-powered-by')), ''))
verificar('no revela el servidor (Server)', estado, '\r\nserver:' not in bajas, 'trae la cabecera Server')
verificar('X-Content-Type-Options: nosniff', estado, 'x-content-type-options: nosniff' in bajas, 'falta')
for nombre, esperado in [('x-frame-options', 'deny'), ('content-security-policy', "default-src 'none'"), ('permissions-policy', 'camera=()'),
                         ('strict-transport-security', 'max-age=31536000'), ('referrer-policy', 'no-referrer')]:
    verificar(f'cabecera {nombre}', estado, f'{nombre}: ' in bajas and esperado in bajas.split(f'{nombre}: ', 1)[1].split('\r\n')[0], 'falta o distinta')
estado, cab, cuerpo = crudo(peticion('GET', '/api/no-existe'))
verificar('el 404 no da información (cuerpo vacío)', estado, estado == 404 and len(cuerpo.strip()) == 0, f'estado {estado}, {len(cuerpo)} bytes')
estado, cab, cuerpo = crudo(peticion('GET', '/api/petugas/account'))   # sin Accept
verificar('un error de Laravel no muestra trazas ni rutas internas', estado, b'Stack trace' not in cuerpo and b'/vendor/' not in cuerpo and b'Exception' not in cuerpo, f'estado {estado}')

print(f'\nAUDITORÍA DEL TÚNEL: {pasadas} comprobaciones correctas, {len(fallos)} fallas')
for f in fallos:
    print('  FALLA:', f)
sys.exit(1 if fallos else 0)
