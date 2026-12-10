// Siembra datos mínimos en la instancia de auditoría (zona, manzana, lector, suscriptor) y escribe un archivo JSON con el
// token de un lector, para que el escáner pueda atacar la API del lector YA INGRESADO (lo que sale por el túnel).
//   node auditoria_semilla.mjs <api-base> <contraseña-temporal-del-admin> <archivo-salida.json>
// Usa el flujo de fe/tests-e2e/montaje/preparar-licencia.mjs. Solo para instancias de prueba (php -S en 127.0.0.1).
import { writeFileSync } from 'node:fs'
const [API, TEMP, SALIDA] = process.argv.slice(2)
if (!API || !TEMP || !SALIDA || !/^http:\/\/127\.0\.0\.1[:/]/.test(API)) { console.error('Uso: auditoria_semilla.mjs http://127.0.0.1:PUERTO/api <clave-temporal> <salida.json>'); process.exit(2) }
let n = 0
async function api(ruta, { token, metodo = 'GET', cuerpo } = {}) {
  const r = await fetch(API + ruta, { method: metodo, headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'Idempotency-Key': `aud-${Date.now()}-${++n}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`${metodo} ${ruta} → ${r.status} ${JSON.stringify(j).slice(0, 200)}`)
  return j
}
const NUEVA = 'Admin-Auditoria-2026'
const l = await api('/auth/login', { metodo: 'POST', cuerpo: { login: 'admin', password: TEMP } })
await api('/auth/change-password', { token: l.token, metodo: 'POST', cuerpo: { current_password: TEMP, password: NUEVA, password_confirmation: NUEVA } })
const t = (await api('/auth/login', { metodo: 'POST', cuerpo: { login: 'admin', password: NUEVA } })).token
const sector = (await api('/admin/regions', { token: t, metodo: 'POST', cuerpo: { name: 'Sector A', type: 'dusun' } })).data.id
const zona = (await api('/admin/regions', { token: t, metodo: 'POST', cuerpo: { name: 'Zona A', code: 'Zona A', type: 'rw', parent_id: sector } })).data.id
const mz = (await api('/admin/regions', { token: t, metodo: 'POST', cuerpo: { name: 'Manzana A', code: 'Manzana A', kampung: 'Centro', type: 'rt', parent_id: zona } })).data.id
const lec = await api('/admin/officers', { token: t, metodo: 'POST', cuerpo: { name: 'Lector Auditoría', phone: '3008880000', username: 'lector_aud', status: 'aktif', region_ids: [mz] } })
const lt = (await api('/auth/login', { metodo: 'POST', cuerpo: { login: 'lector_aud', password: lec.temporary_password } })).token
const CLAVE_LECTOR = 'Lector-Auditoria-2026'
await api('/auth/change-password', { token: lt, metodo: 'POST', cuerpo: { current_password: lec.temporary_password, password: CLAVE_LECTOR, password_confirmation: CLAVE_LECTOR } })
const token = (await api('/auth/login', { metodo: 'POST', cuerpo: { login: 'lector_aud', password: CLAVE_LECTOR } })).token
const c = await api('/admin/customers', { token: t, metodo: 'POST', cuerpo: { name: 'Casa Auditoría', address: 'Calle A', rt_id: mz, dusun_id: sector, status: 'aktif', document_number: '70000001' } })
writeFileSync(SALIDA, JSON.stringify({ token, usuario: 'lector_aud', clave: CLAVE_LECTOR, customerId: c.id ?? c.data.id }), { mode: 0o600 })
console.log('semilla lista')
