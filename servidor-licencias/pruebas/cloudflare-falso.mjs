// Cloudflare FALSO para probar src/tunel.js sin tocar la cuenta real: la parte de la API que usa el servidor
// de licencias (zonas, túneles, DNS), en memoria. Exige el permiso «token-de-prueba».
//   node pruebas/cloudflare-falso.mjs <puerto>
// Control (solo pruebas): GET /__estado → todo lo que hay;  POST /__fallar?que=token|nada → simula un error.
import http from 'node:http'
import { randomUUID } from 'node:crypto'

const puerto = Number(process.argv[2] || 8798)
const TOKEN = 'token-de-prueba'
const estado = { tuneles: {}, dns: {}, configs: {}, fallar: '', llamadas: [] }
// Un registro AJENO que el servidor jamás debe pisar.
estado.dns['dns-ajeno'] = { id: 'dns-ajeno', type: 'A', name: 'ocupado.undreocol.com', content: '203.0.113.9', proxied: false }

const responder = (res, resultado, codigo = 200) => { res.writeHead(codigo, { 'content-type': 'application/json' }); res.end(JSON.stringify({ success: true, errors: [], result: resultado })) }
const error = (res, mensaje, codigo = 400) => { res.writeHead(codigo, { 'content-type': 'application/json' }); res.end(JSON.stringify({ success: false, errors: [{ message: mensaje }], result: null })) }

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  let cuerpo = ''
  req.on('data', (c) => { cuerpo += c })
  req.on('end', () => {
    const ruta = url.pathname
    if (ruta === '/__estado') return responder(res, estado)
    if (ruta === '/__fallar') { estado.fallar = url.searchParams.get('que') === 'nada' ? '' : url.searchParams.get('que'); return responder(res, { fallar: estado.fallar }) }
    estado.llamadas.push(`${req.method} ${ruta}`)
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return error(res, 'Authentication error', 403)
    const datos = cuerpo ? JSON.parse(cuerpo) : {}
    let m
    // Los túneles solo existen en la cuenta DEL DOMINIO (la que dice la zona): si el servidor usara otra, falla.
    if (/^\/accounts\//.test(ruta) && !ruta.startsWith('/accounts/cuenta-del-dominio/')) return error(res, 'cuenta equivocada', 404)
    if (ruta === '/zones' && req.method === 'GET') {
      return responder(res, url.searchParams.get('name') === 'undreocol.com' ? [{ id: 'zona1', name: 'undreocol.com', account: { id: 'cuenta-del-dominio' } }] : [])
    }
    if ((m = /^\/accounts\/([^/]+)\/cfd_tunnel$/.exec(ruta))) {
      if (req.method === 'GET') {
        const nombre = url.searchParams.get('name')
        return responder(res, Object.values(estado.tuneles).filter((t) => !nombre || t.name === nombre))
      }
      if (req.method === 'POST') {
        if (!datos.name || datos.config_src !== 'cloudflare' || !datos.tunnel_secret) return error(res, 'datos del túnel inválidos')
        const id = randomUUID()
        estado.tuneles[id] = { id, name: datos.name, secreto: datos.tunnel_secret }
        return responder(res, { id, name: datos.name })
      }
    }
    if ((m = /^\/accounts\/([^/]+)\/cfd_tunnel\/([^/]+)\/(configurations|token|connections)$/.exec(ruta))) {
      const t = estado.tuneles[m[2]]
      if (!t) return error(res, 'Tunnel not found', 404)
      if (m[3] === 'configurations' && req.method === 'PUT') { estado.configs[t.id] = datos.config; return responder(res, {}) }
      if (m[3] === 'token' && req.method === 'GET') {
        if (estado.fallar === 'token') return error(res, 'error simulado', 500)
        return responder(res, Buffer.from(JSON.stringify({ a: m[1], t: t.id, s: t.secreto })).toString('base64'))
      }
      if (m[3] === 'connections' && req.method === 'DELETE') return responder(res, null)
    }
    if ((m = /^\/accounts\/([^/]+)\/cfd_tunnel\/([^/]+)$/.exec(ruta)) && req.method === 'DELETE') {
      if (!estado.tuneles[m[2]]) return error(res, 'Tunnel not found', 404)
      delete estado.tuneles[m[2]]; delete estado.configs[m[2]]
      return responder(res, { id: m[2] })
    }
    if ((m = /^\/zones\/([^/]+)\/dns_records(?:\/([^/]+))?$/.exec(ruta))) {
      if (m[1] !== 'zona1') return error(res, 'zona desconocida', 404)
      if (!m[2] && req.method === 'GET') return responder(res, Object.values(estado.dns).filter((d) => d.name === url.searchParams.get('name')))
      if (!m[2] && req.method === 'POST') {
        if (Object.values(estado.dns).some((d) => d.name === datos.name)) return error(res, 'ya existe ese registro DNS')
        const id = 'dns-' + randomUUID().slice(0, 8)
        estado.dns[id] = { id, ...datos }
        return responder(res, estado.dns[id])
      }
      if (m[2] && estado.dns[m[2]]) {
        if (req.method === 'PATCH') { Object.assign(estado.dns[m[2]], datos); return responder(res, estado.dns[m[2]]) }
        if (req.method === 'DELETE') { delete estado.dns[m[2]]; return responder(res, { id: m[2] }) }
      }
    }
    return error(res, `ruta no simulada: ${req.method} ${ruta}`, 404)
  })
}).listen(puerto, '127.0.0.1', () => console.log('cloudflare falso en', puerto))
