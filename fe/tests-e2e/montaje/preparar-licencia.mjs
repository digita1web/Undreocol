// Datos previos de la suite H (la usa scripts/qa_playwright.sh --licencia). Corre con la licencia
// todavía NO exigida: deja al administrador con su contraseña cambiada y un recibo por imprimir,
// para probar después que en «solo consulta» igual se puede imprimir.
const API = 'http://127.0.0.1:8000/api'
let n = 0
async function api(ruta, { token, metodo = 'GET', cuerpo } = {}) {
  const r = await fetch(API + ruta, { method: metodo, headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'Idempotency-Key': `h-${Date.now()}-${++n}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`${metodo} ${ruta} → ${r.status} ${JSON.stringify(j).slice(0, 200)}`)
  return j
}
const l = await api('/auth/login', { metodo: 'POST', cuerpo: { login: 'admin', password: 'Prueba-2026' } })
await api('/auth/change-password', { token: l.token, metodo: 'POST', cuerpo: { current_password: 'Prueba-2026', password: 'Admin-QA-2026', password_confirmation: 'Admin-QA-2026' } })
const t = (await api('/auth/login', { metodo: 'POST', cuerpo: { login: 'admin', password: 'Admin-QA-2026' } })).token
const sector = (await api('/admin/regions', { token: t, metodo: 'POST', cuerpo: { name: 'Sector H', type: 'dusun' } })).data.id
const zona = (await api('/admin/regions', { token: t, metodo: 'POST', cuerpo: { name: 'Zona H', code: 'Zona H', type: 'rw', parent_id: sector } })).data.id
const mz = (await api('/admin/regions', { token: t, metodo: 'POST', cuerpo: { name: 'Manzana H', code: 'Manzana H', kampung: 'Centro', type: 'rt', parent_id: zona } })).data.id
const lec = await api('/admin/officers', { token: t, metodo: 'POST', cuerpo: { name: 'Lector H', phone: '3009990000', username: 'lector_h', status: 'aktif', region_ids: [mz] } })
const lt = (await api('/auth/login', { metodo: 'POST', cuerpo: { login: 'lector_h', password: lec.temporary_password } })).token
await api('/auth/change-password', { token: lt, metodo: 'POST', cuerpo: { current_password: lec.temporary_password, password: 'Lector-QA-2026', password_confirmation: 'Lector-QA-2026' } })
const lt2 = (await api('/auth/login', { metodo: 'POST', cuerpo: { login: 'lector_h', password: 'Lector-QA-2026' } })).token
const c = await api('/admin/customers', { token: t, metodo: 'POST', cuerpo: { name: 'Casa H', address: 'Calle H', rt_id: mz, dusun_id: sector, status: 'aktif', document_number: '74444444' } })
const { month, year } = (await api('/admin/settings', { token: t })).data.settings.billing_period
await api('/petugas/meter-readings', { token: lt2, metodo: 'POST', cuerpo: { customer_id: c.id ?? c.data.id, previous_meter: 1, current_meter: 9, period_month: month, period_year: year } })
console.log('datos H listos')
