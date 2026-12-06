// PRUEBA DE CARGA con usuarios simulados: un día de trabajo con todos a la vez.
//
//  - 6 lectores en paralelo (uno por manzana, 50 suscriptores cada uno): entran, descargan su
//    ruta, envían sus lecturas por lotes (como la cola del celular), REENVÍAN un lote (señal que
//    se corta: debe dar «duplicate»), provocan un conflicto, suben fotos, toman autorizaciones
//    y registran recibos enviados por WhatsApp.
//  - 3 administradores al mismo tiempo navegando (inicio, suscriptores, lectores, recibos,
//    pagos, informe, transparencia).
//  - Después: impresión de recibos y 2 administradores registrando pagos a la vez, con un
//    comprobante repetido (debe rechazarse) y un doble clic (misma Idempotency-Key).
//  - Al final cuadra los datos DIRECTO en la base: sin lecturas perdidas ni duplicadas, fotos,
//    conflictos, autorizaciones, recibos enviados, pagos y caja Nequi = suma de pagos.
//
// Montaje parecido al PC de 4 GB: backend con 2 procesos PHP (PHP_CLI_SERVER_WORKERS=2) y SQLite
// en WAL, sobre una base LIMPIA (ver HARNESS §3). Uso:
//   ADMIN_PASS=Prueba-2026 E2E_DB=/ruta/base.sqlite node scripts/carga_usuarios.mjs   (sale con 1 si algo falla)

import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const API = process.env.API_BASE ?? 'http://127.0.0.1:8000/api'
const ADMIN_PASS = process.env.ADMIN_PASS ?? ''
const E2E_DB = process.env.E2E_DB ?? ''
const LECTORES = Number(process.env.LECTORES ?? 6)
const POR_MANZANA = Number(process.env.SUSCRIPTORES ?? 50)
const FOTOS_POR_LECTOR = 10
const AUTORIZACIONES_POR_LECTOR = 10
const PAGOS = 60
const AQUI = dirname(fileURLToPath(import.meta.url))
const FOTO = readFileSync(join(AQUI, 'fixtures/medidor_rain_lxsg13d1.jpg'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const pausa = () => sleep(Math.random() * 80)   // un poco de «tiempo humano» entre acciones

// ---------- medición ----------
const tiempos = new Map()   // grupo -> [ms]
const inesperados = []      // 5xx, errores de red o respuestas que no esperaba la prueba
let peticiones = 0
async function llamar(grupo, path, { token, method = 'GET', body, form, esperado = [200, 201], clave } = {}) {
  const t0 = performance.now()
  let res
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: { Accept: 'application/json', ...(form ? {} : { 'Content-Type': 'application/json' }), 'Idempotency-Key': clave ?? randomUUID(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: form ?? (body ? JSON.stringify(body) : undefined),
    })
  } catch (error) {
    inesperados.push({ grupo, path, error: String(error) })
    return { status: 0, json: {} }
  }
  const json = await res.json().catch(() => ({}))
  const ms = performance.now() - t0
  peticiones++
  if (!tiempos.has(grupo)) tiempos.set(grupo, [])
  tiempos.get(grupo).push(ms)
  if (!esperado.includes(res.status)) inesperados.push({ grupo, path, status: res.status, mensaje: json.message ?? JSON.stringify(json).slice(0, 160) })
  return { status: res.status, json }
}
const percentil = (lista, p) => { const o = [...lista].sort((a, b) => a - b); return o.length ? Math.round(o[Math.min(o.length - 1, Math.floor((p / 100) * o.length))]) : 0 }

// ---------- 1. Preparación (como el administrador el primer día) ----------
const NUEVA = 'Admin-Carga-2026'
let login = await llamar('preparación', '/auth/login', { method: 'POST', body: { login: 'admin', password: ADMIN_PASS } })
if (login.status !== 200) login = await llamar('preparación', '/auth/login', { method: 'POST', body: { login: 'admin', password: NUEVA } })
const admin = login.json.token
if (!admin) { console.log(JSON.stringify({ ok: false, error: 'El administrador no pudo entrar', login: login.json })); process.exit(1) }
if (login.json.must_change_password) await llamar('preparación', '/auth/change-password', { token: admin, method: 'POST', body: { current_password: ADMIN_PASS, password: NUEVA, password_confirmation: NUEVA } })
const { month, year } = (await llamar('preparación', '/admin/settings', { token: admin })).json.data.settings.billing_period
const periodo = `${year}-${String(month).padStart(2, '0')}`
const sector = (await llamar('preparación', '/admin/regions', { token: admin, method: 'POST', body: { name: 'Sector Carga', type: 'dusun' } })).json.data.id
const lectores = []
for (let z = 0; z < LECTORES; z++) {
  const zona = (await llamar('preparación', '/admin/regions', { token: admin, method: 'POST', body: { name: `Zona C${z}`, code: `Zona C${z}`, type: 'rw', parent_id: sector } })).json.data.id
  const manzana = (await llamar('preparación', '/admin/regions', { token: admin, method: 'POST', body: { name: `Manzana C${z}`, code: `Manzana C${z}`, kampung: `Barrio C${z}`, type: 'rt', parent_id: zona } })).json.data.id
  const creado = (await llamar('preparación', '/admin/officers', { token: admin, method: 'POST', body: { name: `Lector Carga ${z}`, phone: `30055500${String(z).padStart(2, '0')}`, username: `lector_carga_${z}`, status: 'aktif', region_ids: [manzana] } })).json
  for (let i = 0; i < POR_MANZANA; i++) {
    await llamar('preparación', '/admin/customers', { token: admin, method: 'POST', body: { name: `Suscriptor ${z}-${i}`, address: `Calle ${z} # ${i}-10`, rt_id: manzana, status: 'aktif', document_number: String(10000000 + (Date.now() % 80000000) + (globalThis.__cc = (globalThis.__cc ?? 0) + 1)) } })
  }
  lectores.push({ usuario: `lector_carga_${z}`, clave: creado.temporary_password })
}
const tPreparacion = performance.now()
console.log(`Preparado: ${LECTORES} lectores, ${LECTORES * POR_MANZANA} suscriptores, periodo ${periodo}`)

// ---------- 2. Un lector en su jornada ----------
const resumenLectores = []
async function jornadaLector({ usuario, clave }, n) {
  const r = await llamar('lector: entrar', '/auth/login', { method: 'POST', body: { login: usuario, password: clave } })
  const token = r.json.token
  if (!token) return
  await llamar('lector: cambiar contraseña', '/auth/change-password', { token, method: 'POST', body: { current_password: clave, password: `Lector-Carga-${n}x`, password_confirmation: `Lector-Carga-${n}x` } })
  await llamar('lector: tablero', '/petugas/dashboard', { token })
  await llamar('lector: cuenta', '/petugas/account', { token })
  const ruta = []
  for (let page = 1; ; page++) {
    const p = await llamar('lector: descargar ruta', `/petugas/customers?per_page=100&page=${page}`, { token })
    ruta.push(...(p.json.data ?? []))
    if (!p.json.meta || page >= p.json.meta.last_page) break
  }
  const lecturas = ruta.map((c) => ({ client_uuid: randomUUID(), current_meter: 100 + Math.floor(Math.random() * 30), customer_id: c.backendId, period_month: month, period_year: year, previous_meter: null, recorded_at: new Date().toISOString() }))
  const estados = { created: 0, duplicate: 0, conflict: 0, rejected: 0 }
  for (let i = 0; i < lecturas.length; i += 10) {
    await pausa()
    const s = await llamar('lector: sincronizar 10 lecturas', '/petugas/meter-readings/sync', { token, method: 'POST', body: { readings: lecturas.slice(i, i + 10) } })
    for (const x of s.json.results ?? []) estados[x.status]++
  }
  // Señal que se cortó: el celular reenvía el primer lote con los mismos UUID.
  const re = await llamar('lector: reenviar lote', '/petugas/meter-readings/sync', { token, method: 'POST', body: { readings: lecturas.slice(0, 10) } })
  const reenviados = (re.json.results ?? []).filter((x) => x.status === 'duplicate').length
  // Otro celular leyó al mismo suscriptor: UUID nuevo, mismo mes → conflicto (no se sobrescribe).
  const otro = { ...lecturas[0], client_uuid: randomUUID(), current_meter: lecturas[0].current_meter + 5 }
  const conflicto = (await llamar('lector: conflicto', '/petugas/meter-readings/sync', { token, method: 'POST', body: { readings: [otro] } })).json.results?.[0]?.status
  // Fotos de las primeras lecturas.
  let fotos = 0
  for (const l of lecturas.slice(0, FOTOS_POR_LECTOR)) {
    const form = new FormData()
    form.append('client_uuid', l.client_uuid)
    form.append('photo', new Blob([FOTO], { type: 'image/jpeg' }), `${l.client_uuid}.jpg`)
    const f = await llamar('lector: subir foto', '/petugas/meter-readings/photo', { token, method: 'POST', form })
    if (f.status === 201) fotos++
  }
  // Autorizaciones (de palabra con testigo) y recibos enviados por WhatsApp.
  let autorizaciones = 0
  let recibos = 0
  for (const c of ruta.slice(0, AUTORIZACIONES_POR_LECTOR)) {
    await pausa()
    const a = await llamar('lector: autorización', '/petugas/consents', { token, method: 'POST', body: { client_uuid: randomUUID(), customer_id: c.backendId, method: 'verbal', witness_name: 'Testigo', phone: `310${String(n).padStart(2, '0')}${String(c.backendId).padStart(5, '0')}`.slice(0, 10), text_version: 'v1' } })
    if (a.status === 201) autorizaciones++
    const s = await llamar('lector: recibo por WhatsApp', '/petugas/receipt-shares', { token, method: 'POST', body: { amount: 30000, channel: 'whatsapp', client_uuid: randomUUID(), customer_id: c.backendId, period: periodo, shared_at: new Date().toISOString() } })
    if (s.status === 201) recibos++
  }
  await llamar('lector: ruta actualizada', '/petugas/customers?per_page=100&page=1', { token })
  resumenLectores.push({ usuario, ruta: ruta.length, ...estados, reenviados, conflicto, fotos, autorizaciones, recibos })
}

// ---------- 3. Administradores navegando mientras tanto ----------
let trabajando = true
async function administrador(n) {
  let vueltas = 0
  while (trabajando) {
    for (const [grupo, path] of [
      ['admin: inicio', '/admin/dashboard'],
      ['admin: suscriptores', `/admin/customers?page=${1 + (vueltas % 3)}`],
      ['admin: buscar suscriptor', `/admin/customers?search=${encodeURIComponent(`Suscriptor ${n}-`)}`],
      ['admin: lectores', '/admin/officers'],
      ['admin: recibos', `/admin/receipts?period=${periodo}`],
      ['admin: por cobrar', '/admin/payments/payable'],
      ['admin: informe mensual', `/admin/reports/monthly?period=${periodo}`],
      ['admin: transparencia', `/admin/transparency?month=${month}&year=${year}&include_customers=1`],
      ['admin: caja', '/admin/cash-accounts'],
    ]) {
      await llamar(grupo, path, { token: admin, esperado: [200] })
      await pausa()
    }
    vueltas++
  }
  return vueltas
}

const t0 = performance.now()
const admins = [0, 1, 2].map(administrador)
await Promise.all(lectores.map(jornadaLector))
trabajando = false
const vueltasAdmin = await Promise.all(admins)
const tJornada = performance.now() - t0
console.log(`Jornada de lectores: ${(tJornada / 1000).toFixed(1)} s; vueltas de los administradores: ${vueltasAdmin.join(', ')}`)

// ---------- 4. Imprimir recibos y cobrar en la oficina (2 administradores a la vez) ----------
const recibos = []
for (let page = 1; ; page++) {
  const p = await llamar('admin: recibos', `/admin/receipts?period=${periodo}&per_page=100&page=${page}`, { token: admin })
  recibos.push(...(p.json.data ?? []))
  if (!p.json.meta || page >= (p.json.meta.last_page ?? 1)) break
}
const porLector = new Map()
for (const r of recibos) porLector.set(r.officer_id, [...(porLector.get(r.officer_id) ?? []), r.id])
for (const [officerId, ids] of porLector) {
  await llamar('admin: imprimir lote de recibos', '/admin/receipts/batches', { token: admin, method: 'POST', body: { officer_id: officerId, period: periodo, receipt_ids: ids } })
}
const porCobrar = []
for (let z = 0; z < LECTORES && porCobrar.length < PAGOS; z++) {
  const p = await llamar('admin: por cobrar', `/admin/payments/payable?search=${encodeURIComponent(`Suscriptor ${z}-`)}`, { token: admin })
  porCobrar.push(...(p.json.data ?? []).filter((b) => b.receipt_printed))
}
const aCobrar = porCobrar.slice(0, PAGOS)
const pagos = { registrados: 0, repetidoRechazado: false, dobleClicSinDuplicar: false, monto: 0 }
await Promise.all([0, 1].map(async (cajero) => {
  for (let i = cajero; i < aCobrar.length; i += 2) {
    await pausa()
    const b = aCobrar[i]
    const clave = randomUUID()
    const cuerpo = { bill_id: b.bill_id, method: 'nequi', reference: `NQ-CARGA-${b.bill_id}` }
    const p = await llamar('admin: registrar pago', '/admin/payments', { token: admin, method: 'POST', body: cuerpo, clave })
    if (p.status === 201) { pagos.registrados++; pagos.monto += p.json.data?.amount ?? 0 }
    if (i === cajero) {
      // Doble clic: la misma petición con la misma Idempotency-Key no debe cobrar dos veces.
      const otra = await llamar('admin: doble clic en pagar', '/admin/payments', { token: admin, method: 'POST', body: cuerpo, clave, esperado: [200, 201, 409, 422] })
      if (otra.status !== 201 || otra.json.data?.id === p.json.data?.id) pagos.dobleClicSinDuplicar = true
    }
  }
}))
// Mismo comprobante Nequi en otra factura: debe rechazarse.
const otraFactura = porCobrar[PAGOS]
if (otraFactura) {
  const rep = await llamar('admin: comprobante repetido', '/admin/payments', { token: admin, method: 'POST', body: { bill_id: otraFactura.bill_id, method: 'nequi', reference: `NQ-CARGA-${aCobrar[0].bill_id}` }, esperado: [422] })
  pagos.repetidoRechazado = rep.status === 422
}

// ---------- 5. Cuadre directo en la base ----------
const sql = (q) => execFileSync('python3', ['-I', '-c', 'import sqlite3,sys,json; c=sqlite3.connect(sys.argv[1]); print(json.dumps(c.execute(sys.argv[2]).fetchall()))', E2E_DB, q], { encoding: 'utf8' })
const uno = (q) => JSON.parse(sql(q))[0][0]
const total = LECTORES * POR_MANZANA
const cuadre = {
  lecturas: uno(`select count(*) from meter_readings where period_month=${month} and period_year=${year}`),
  lecturasDuplicadas: uno(`select count(*) from (select customer_id from meter_readings where period_month=${month} and period_year=${year} group by customer_id having count(*)>1)`),
  facturas: uno(`select count(*) from bills where period_month=${month} and period_year=${year}`),
  conflictos: uno('select count(*) from meter_reading_conflicts'),
  fotos: uno('select count(*) from meter_readings where photo_path is not null'),
  autorizaciones: uno('select count(*) from customer_consents'),
  recibosEnviados: uno('select count(*) from receipt_shares'),
  pagos: uno("select count(*) from payments where method='nequi'"),
  sumaPagos: uno("select coalesce(sum(amount),0) from payments where method='nequi'"),
  cajaNequi: uno("select coalesce(sum(case when t.type in ('income','transfer_in') then t.amount else -t.amount end),0) from cash_transactions t join cash_accounts a on a.id=t.cash_account_id where a.type='nequi'"),
}
const esperado = { lecturas: total, lecturasDuplicadas: 0, facturas: total, conflictos: LECTORES, fotos: LECTORES * FOTOS_POR_LECTOR, autorizaciones: LECTORES * AUTORIZACIONES_POR_LECTOR, recibosEnviados: LECTORES * AUTORIZACIONES_POR_LECTOR, pagos: aCobrar.length }
const diferencias = Object.entries(esperado).filter(([k, v]) => cuadre[k] !== v).map(([k, v]) => `${k}: esperado ${v}, hay ${cuadre[k]}`)
if (Math.round(cuadre.sumaPagos) !== Math.round(cuadre.cajaNequi)) diferencias.push(`caja Nequi ${cuadre.cajaNequi} ≠ suma de pagos ${cuadre.sumaPagos}`)
for (const l of resumenLectores) {
  if (l.created !== POR_MANZANA) diferencias.push(`${l.usuario}: ${l.created} lecturas creadas de ${POR_MANZANA}`)
  if (l.reenviados !== 10) diferencias.push(`${l.usuario}: el reenvío no dio 10 «duplicate» (${l.reenviados})`)
  if (l.conflicto !== 'conflict') diferencias.push(`${l.usuario}: no se marcó el conflicto (${l.conflicto})`)
}
if (!pagos.repetidoRechazado) diferencias.push('el comprobante repetido no se rechazó')
if (!pagos.dobleClicSinDuplicar) diferencias.push('el doble clic cobró dos veces')

const latencias = Object.fromEntries([...tiempos].sort().map(([g, l]) => [g, { veces: l.length, p50_ms: percentil(l, 50), p95_ms: percentil(l, 95), max_ms: Math.round(Math.max(...l)) }]))
const errores5xx = inesperados.filter((e) => !e.status || e.status >= 500)
const resultado = {
  ok: diferencias.length === 0 && inesperados.length === 0,
  peticiones,
  segundosJornada: +(tJornada / 1000).toFixed(1),
  peticionesPorSegundo: +(peticiones / ((performance.now() - tPreparacion) / 1000)).toFixed(1),
  lectores: resumenLectores,
  pagos,
  cuadre,
  diferencias,
  inesperados: inesperados.slice(0, 15),
  errores5xx: errores5xx.length,
  latencias,
}
console.log(JSON.stringify(resultado, null, 2))
process.exit(resultado.ok ? 0 : 1)
