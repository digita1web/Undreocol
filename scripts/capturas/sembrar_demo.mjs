// Siembra una oficina de DEMOSTRACIÓN con datos INVENTADOS (nombres, cédulas, direcciones y pagos de ejemplo) para tomar
// las capturas del README y de la página. Nunca usar datos reales: el repositorio es público.
//
//   node scripts/capturas/sembrar_demo.mjs <clave-temporal-del-admin> [api-base] [archivo-de-salida.json]
//
// Necesita un backend recién instalado (base LIMPIA) en 127.0.0.1:8000 (ver README → «Correrlo en el computador»).
// Crea: perfil y formato de recibo del «Acueducto Comunitario Aguas Claras», sector/zonas/manzanas, 2 lectores, 24 suscriptores,
// 3 meses de lecturas (octubre a diciembre), recibos impresos, pagos (Nequi, Daviplata, transferencia) y gastos.
import { writeFileSync } from 'node:fs'

const [TEMP, API = 'http://127.0.0.1:8000/api', SALIDA = '/tmp/demo-semilla.json'] = process.argv.slice(2)
if (!TEMP || !/^http:\/\/127\.0\.0\.1[:/]/.test(API)) { console.error('Uso: sembrar_demo.mjs <clave-temporal> [http://127.0.0.1:8000/api] [salida.json]'); process.exit(2) }
const dormir = (ms) => new Promise((r) => setTimeout(r, ms))
let n = 0
async function api(ruta, { token, metodo = 'GET', cuerpo } = {}) {
  for (let intento = 0; intento < 8; intento++) {
    const r = await fetch(API + ruta, { method: metodo, headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'Idempotency-Key': `demo-${Date.now()}-${++n}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined })
    if (r.status === 429) { await dormir((Number(r.headers.get('retry-after')) || 5) * 1000); continue }
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(`${metodo} ${ruta} → ${r.status} ${JSON.stringify(j).slice(0, 300)}`)
    return j
  }
  throw new Error(`${metodo} ${ruta}: demasiados intentos`)
}
const entrar = async (usuario, clave) => (await api('/auth/login', { metodo: 'POST', cuerpo: { login: usuario, password: clave } })).token
// Números repetibles: la misma demostración sale igual cada vez.
let semilla = 20261210
const azar = () => { semilla = (semilla * 1664525 + 1013904223) % 4294967296; return semilla / 4294967296 }
const entre = (a, b) => a + Math.floor(azar() * (b - a + 1))

// ---------------------------------------------------------------- administrador
const CLAVE_ADMIN = 'Demo-Admin-2026'
const l0 = await api('/auth/login', { metodo: 'POST', cuerpo: { login: 'admin', password: TEMP } })
await api('/auth/change-password', { token: l0.token, metodo: 'POST', cuerpo: { current_password: TEMP, password: CLAVE_ADMIN, password_confirmation: CLAVE_ADMIN } })
const admin = await entrar('admin', CLAVE_ADMIN)

// ---------------------------------------------------------------- perfil, tarifa y recibo
const perfil = (await api('/admin/profile', { token: admin })).data
await api('/admin/profile', { token: admin, metodo: 'PATCH', cuerpo: { ...perfil,
  name: 'Acueducto Comunitario Aguas Claras', title: 'Sobre el acueducto', address: 'Vereda Las Palmas, Municipio de Ejemplo, Cundinamarca',
  description: 'Acueducto administrado por sus usuarios desde 1998. Cada mes publicamos el recaudo y los gastos para que todos los vecinos puedan verlos.',
  established: '1998', contact_whatsapp: '573001234567', office_hours_days: 'Lunes a viernes', office_hours_time: '08:00 - 16:00' } })
const ajustes = (await api('/admin/settings', { token: admin })).data.settings
const periodo = async (mes, anio) => {
  ajustes.billing_period = { ...ajustes.billing_period, month: mes, year: anio }
  await api('/admin/settings', { token: admin, metodo: 'PATCH', cuerpo: { settings: ajustes } })
}
ajustes.base_tariff = { water_rate_per_m3: 3200, admin_fee: 5000 }
ajustes.late_fee = 2000
ajustes.receipt_signatory = { name: 'María Fernanda Ruiz', title: 'Presidenta de la junta' }
ajustes.receipt_layout = { ...ajustes.receipt_layout, org_name: 'ACUEDUCTO COMUNITARIO AGUAS CLARAS', org_line1: 'Asociación de usuarios del acueducto de la vereda Las Palmas', org_line2: 'NIT: 900.123.456-7', org_phone: '300 123 4567', org_email: 'aguasclaras@ejemplo.co', city: 'Municipio de Ejemplo' }

// ---------------------------------------------------------------- territorio y lectores
const sector = (await api('/admin/regions', { token: admin, metodo: 'POST', cuerpo: { name: 'Vereda Las Palmas', type: 'dusun' } })).data.id
const zonas = []
for (const z of ['Zona Alta', 'Zona Baja']) zonas.push((await api('/admin/regions', { token: admin, metodo: 'POST', cuerpo: { name: z, code: z, type: 'rw', parent_id: sector } })).data.id)
const manzanas = []
for (const [i, [nombre, barrio]] of [['Manzana 1', 'Barrio Centro'], ['Manzana 2', 'Barrio Centro'], ['Manzana 3', 'Barrio La Loma'], ['Manzana 4', 'Barrio La Loma']].entries()) {
  manzanas.push((await api('/admin/regions', { token: admin, metodo: 'POST', cuerpo: { name: nombre, code: nombre, kampung: barrio, type: 'rt', parent_id: zonas[i < 2 ? 0 : 1] } })).data.id)
}
const CLAVE_LECTOR = 'Demo-Lector-2026'
const lectores = []
for (const [nombre, cel, usuario, mzs] of [['Carlos Andrés Peña', '3101112233', 'lector_carlos', [manzanas[0], manzanas[1]]], ['Luz Marina Torres', '3102223344', 'lector_luz', [manzanas[2], manzanas[3]]]]) {
  const c = await api('/admin/officers', { token: admin, metodo: 'POST', cuerpo: { name: nombre, phone: cel, username: usuario, status: 'aktif', region_ids: mzs } })
  const t1 = await entrar(usuario, c.temporary_password)
  await api('/auth/change-password', { token: t1, metodo: 'POST', cuerpo: { current_password: c.temporary_password, password: CLAVE_LECTOR, password_confirmation: CLAVE_LECTOR } })
  lectores.push({ nombre, usuario, id: c.data?.id ?? c.id, token: await entrar(usuario, CLAVE_LECTOR), manzanas: mzs })
}

// ---------------------------------------------------------------- 24 suscriptores inventados
const NOMBRES = ['Ana María Rodríguez', 'Pedro Pablo Gómez', 'Luz Dary Martínez', 'José Alirio Castro', 'Marta Lucía Herrera', 'Jorge Enrique Ruiz', 'Rosa Elena Vargas', 'Luis Fernando Mora', 'Gloria Inés Ortiz', 'Hernán Darío Pardo', 'Blanca Nubia Cruz', 'Édgar Alfonso Silva',
  'Claudia Patricia León', 'Wilson Andrés Rojas', 'Sandra Milena Díaz', 'Álvaro José Nieto', 'Yolanda Beltrán', 'Mauricio Ramírez', 'Diana Carolina Pinto', 'Fabio Nelson Cárdenas', 'Teresa de Jesús Aguilar', 'Rafael Antonio Salazar', 'Nancy Stella Medina', 'Óscar Iván Parra']
const clientes = []
for (const [i, nombre] of NOMBRES.entries()) {
  const mz = manzanas[i % 4]
  const r = await api('/admin/customers', { token: admin, metodo: 'POST', cuerpo: { name: nombre, address: `Calle ${3 + (i % 9)} # ${2 + (i % 7)}-${10 + i}`, rt_id: mz, dusun_id: sector, status: 'aktif', document_number: String(90000001 + i), meter_serial: String(26012601 + i), lote: String(1 + (i % 12)) } })
  const d = r.data ?? r
  clientes.push({ id: d.id, codigo: d.customer_code ?? d.code, nombre, manzana: mz, lector: lectores.find((x) => x.manzanas.includes(mz)), anterior: entre(40, 600) })
}

// ---------------------------------------------------------------- tres meses: lecturas, recibos impresos y pagos
const MEDIOS = ['nequi', 'daviplata', 'transferencia']
const REFS = new Set()
const referencia = () => { let x; do { x = String(entre(100000, 999999)) } while (REFS.has(x)); REFS.add(x); return x }
const MESES = [[10, 2026, 0.92], [11, 2026, 0.84], [12, 2026, 0.58]]
for (const [mes, anio, proporcionPagada] of MESES) {
  await periodo(mes, anio)
  // En el mes en curso quedan 6 suscriptores sin leer, para que la app del lector muestre trabajo pendiente.
  const conLectura = mes === 12 ? clientes.slice(0, 18) : clientes
  for (const c of conLectura) {
    const consumo = entre(8, 34)
    await api('/petugas/meter-readings', { token: c.lector.token, metodo: 'POST', cuerpo: { customer_id: c.id, previous_meter: c.anterior, current_meter: c.anterior + consumo, period_month: mes, period_year: anio } })
    c.anterior += consumo
  }
  const periodoTxt = `${anio}-${String(mes).padStart(2, '0')}`
  const recibos = (await api(`/admin/receipts?period=${periodoTxt}`, { token: admin })).data
  for (const l of lectores) {
    const ids = recibos.filter((x) => x.officer_id === l.id).map((x) => x.id)
    if (ids.length) await api('/admin/receipts/batches', { token: admin, metodo: 'POST', cuerpo: { officer_id: l.id, period: periodoTxt, receipt_ids: ids } })
  }
  const aPagar = conLectura.slice(0, Math.round(clientes.length * proporcionPagada))
  for (const [k, c] of aPagar.entries()) {
    const pendientes = (await api(`/admin/payments/payable?search=${encodeURIComponent(c.codigo)}`, { token: admin })).data
    const factura = pendientes.find((p) => p.period === periodoTxt || p.period_month === mes) ?? pendientes[0]
    if (!factura) throw new Error(`Sin factura por pagar para ${c.codigo} en ${periodoTxt}`)
    const dia = Math.min(27, 3 + k)
    const hoy = new Date().toISOString().slice(0, 10)
    const fecha = `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
    await api('/admin/payments', { token: admin, metodo: 'POST', cuerpo: { bill_id: factura.bill_id, method: MEDIOS[k % 3], reference: referencia(), paid_at: fecha > hoy ? hoy : fecha } })
  }
  console.log(`  ${periodoTxt}: ${conLectura.length} lecturas, recibos impresos, ${aPagar.length} pagos`)
}

// ---------------------------------------------------------------- gastos
const cajas = (await api('/admin/cash-accounts', { token: admin })).data
const caja = cajas.find((a) => a.type === 'nequi') ?? cajas[0]
for (const [cat, desc, monto, dia, prov] of [['Mantenimiento', 'Reparación de la bomba del tanque', 180000, 6, 'Ferretería El Tornillo'], ['Insumos', 'Cloro para el tratamiento del agua', 95000, 9, 'Químicos del Sur'], ['Servicios', 'Energía eléctrica del bombeo', 142000, 14, 'Empresa de Energía']]) {
  const f = new Date(); f.setDate(Math.min(dia, f.getDate()))
  await api('/admin/expenses', { token: admin, metodo: 'POST', cuerpo: { amount: monto, cash_account_id: caja.id, category: cat, description: desc, expense_date: f.toISOString().slice(0, 10), is_public: true, register_now: true, payment_method: 'bank', vendor: prov } }).catch((e) => console.log('gasto (se sigue):', e.message.slice(0, 140)))
}

writeFileSync(SALIDA, JSON.stringify({ admin: { usuario: 'admin', clave: CLAVE_ADMIN }, lector: { usuario: lectores[0].usuario, clave: CLAVE_LECTOR, nombre: lectores[0].nombre }, clientes: clientes.length }, null, 2), { mode: 0o600 })
console.log('Demostración lista.')
