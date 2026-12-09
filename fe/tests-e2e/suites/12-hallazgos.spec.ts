import { expect, test, type Page } from '@playwright/test'
import { cedulaUnica, nuevaApi, unico, type Api } from '../helpers/api'
import { pngSolido } from '../helpers/ficheros'
import { ESTADO_ADMIN, esperarTexto, iniciarSesionAdmin } from '../helpers/ui'
import { randomUUID } from 'node:crypto'
import { request as playwrightRequest } from '@playwright/test'

/**
 * Suite L: reproducción de los hallazgos de la auditoría (2026-12-08).
 * Cada prueba describe lo que DEBERÍA pasar. Si falla, el defecto sigue presente.
 * No se modificó código de producción para que pasen.
 */
test.use({ storageState: ESTADO_ADMIN })

/** Factura impresa y lista para pagar de un suscriptor nuevo. */
async function facturaImpresa(api: Api, sufijo: string) {
  const zonas = await api.crearZonas(sufijo)
  const lector = await api.crearLector(sufijo, zonas.manzanaId)
  const suscriptor = await api.crearSuscriptor({ name: `Casa L ${sufijo}`, address: `Calle QA ${sufijo}`, rt_id: zonas.manzanaId, dusun_id: zonas.sectorId, status: 'aktif', document_number: cedulaUnica() })
  const periodo = (await api.ok('/admin/settings')).data.settings.billing_period as { month: number; year: number }
  await api.registrarLectura(lector.token, { customer_id: suscriptor.id, previous_meter: 10, current_meter: 22, period_month: periodo.month, period_year: periodo.year })
  const periodoTexto = `${periodo.year}-${String(periodo.month).padStart(2, '0')}`
  const recibo = (await api.recibos(periodoTexto, lector.id)).find((item) => item.customer_id === suscriptor.id)
  await api.imprimirRecibos(periodoTexto, [recibo.id], lector.id)
  return { suscriptor, codigo: recibo.customer_code as string, lector, periodoTexto }
}

const filasConPago = (page: Page) => page.locator('tbody tr').filter({ has: page.getByRole('button', { name: 'Registrar pago' }) })

test.describe('L. Hallazgos reproducibles', () => {
  test('L1. Pagos: la carga inicial lenta NO debe reemplazar el resultado de la búsqueda', async ({ page }) => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const buscado = await facturaImpresa(api, 'l1a')
    await facturaImpresa(api, 'l1b')   // otra factura pendiente: la lista completa tiene más de una fila

    // PC lento: la lista inicial (sin búsqueda) tarda 4 s en llegar.
    await page.route('**/api/admin/payments/payable**', async (ruta) => {
      const url = new URL(ruta.request().url())
      if (!url.searchParams.get('search')) await new Promise((listo) => setTimeout(listo, 4_000))
      await ruta.continue()
    })
    await page.goto('/admin/pagos')
    await page.getByPlaceholder('Buscar suscriptor por código, nombre o dirección...').fill(buscado.codigo)
    await page.getByRole('button', { name: 'Buscar' }).click()
    await expect(filasConPago(page)).toHaveCount(1, { timeout: 15_000 })

    // Llega la lista inicial atrasada: la búsqueda del administrador debe seguir en pantalla.
    await page.waitForTimeout(5_000)
    await expect(filasConPago(page), 'La lista inicial atrasada reemplazó el resultado de la búsqueda: el administrador podría registrar el pago en la fila de otro suscriptor').toHaveCount(1)
    await expect(filasConPago(page).first()).toContainText(buscado.codigo)
    await api.cerrar()
  })

  test.describe('Fechas a las 8:30 p. m. del 31 de diciembre (hora de Colombia)', () => {
    // Con el reloj adelantado, la sesión guardada se ve vencida (correcto): se entra de nuevo.
    test.use({ timezoneId: 'America/Bogota', storageState: { cookies: [], origins: [] } })

    test('L2. Gastos: la fecha propuesta debe ser HOY en Colombia, no mañana (UTC)', async ({ page }) => {
      await page.clock.setFixedTime(new Date('2026-12-31T20:30:00-05:00'))
      await iniciarSesionAdmin(page)
      await page.goto('/admin/gastos')
      await page.getByRole('button', { name: 'Registrar gasto' }).click()
      const fecha = page.locator('form.compact-modal').filter({ hasText: 'Guardar gasto' }).getByLabel('Fecha')
      await expect(fecha, 'El gasto quedaría con fecha 2027-01-01 y saldría en el informe de enero').toHaveValue('2026-12-31')
    })

    test('L3. Caja: la fecha propuesta del ingreso debe ser HOY en Colombia, no mañana (UTC)', async ({ page }) => {
      await page.clock.setFixedTime(new Date('2026-12-31T20:30:00-05:00'))
      await iniciarSesionAdmin(page)
      await page.goto('/admin/caja')
      await page.getByRole('button', { name: 'Registrar ingreso' }).click()
      const fecha = page.locator('form').filter({ hasText: 'Guardar ingreso' }).locator('input[type=date]')
      await expect(fecha, 'El ingreso quedaría con fecha 2027-01-01 y saldría en el informe de enero').toHaveValue('2026-12-31')
    })
  })

  test('L4. Gastos y caja: el servidor no debe aceptar fechas futuras', async () => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const cuenta = (await api.cuentasCaja())[0]
    const manana = new Date(Date.now() + 2 * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })
    const gasto = await api.pedir('/admin/expenses', {
      metodo: 'POST',
      cuerpo: { amount: 1000, cash_account_id: cuenta.id, category: 'Prueba', description: `Futuro ${unico('l4')}`, expense_date: manana, payment_method: 'cash' },
    })
    expect(gasto.status, `Se aceptó un gasto con fecha futura (${manana})`).toBe(422)
    await api.cerrar()
  })

  test('L5. Informe mensual: las filas deben sumar lo mismo que los totales aunque se anule un gasto', async ({ page }) => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const cuentas = await api.cuentasCaja()
    const nequi = cuentas.find((item) => item.type === 'nequi') ?? cuentas[0]
    // Dinero en caja (un pago) y un gasto que se registra y luego se anula.
    await facturaImpresa(api, 'l5').then(async ({ codigo }) => {
      const factura = (await api.facturasPendientes(codigo)).find((item) => item.customer_code === codigo)
      await api.registrarPago({ bill_id: factura.bill_id, method: 'nequi', reference: `NQ-L5-${unico('p')}` })
    })
    const gasto = await api.crearGasto(Number(nequi.id), 7000)
    await api.registrarGasto(Number(gasto.id))
    await api.anularGasto(Number(gasto.id), 'Anulado en la auditoría L5')

    await page.goto('/admin/reportes')
    await esperarTexto(page, 'TOTAL MOVIMIENTOS')
    // «$ 41.000» → 41000; «-» (celda vacía) → 0.
    const pesos = (texto: string) => { const n = Number(texto.replace(/[^\d]/g, '')); return Number.isFinite(n) ? n : 0 }
    const filas = page.locator('tbody tr').filter({ hasNot: page.getByText('TOTAL MOVIMIENTOS') }).filter({ hasNot: page.getByText('Saldo final') })
    let ingresos = 0
    let gastos = 0
    for (const fila of await filas.all()) {
      const celdas = await fila.locator('td').allInnerTexts()
      if (celdas.length < 5) continue
      ingresos += pesos(celdas[3])
      gastos += pesos(celdas[4])
    }
    const total = await page.locator('tr').filter({ hasText: 'TOTAL MOVIMIENTOS' }).locator('td').allInnerTexts()
    expect(ingresos, 'La suma de las filas de ingresos no coincide con el total del informe').toBe(pesos(total[1]))
    expect(gastos, 'La suma de las filas de gastos no coincide con el total del informe').toBe(pesos(total[2]))
    await api.cerrar()
  })

  test('L6. Ley 1581: la oficina debe poder retirar la autorización desde el detalle del suscriptor', async ({ page }) => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const zonas = await api.crearZonas('l6')
    const lector = await api.crearLector('l6', zonas.manzanaId)
    const nombre = `Casa L l6 ${unico('n')}`
    const suscriptor = await api.crearSuscriptor({ name: nombre, address: 'Calle QA l6', rt_id: zonas.manzanaId, dusun_id: zonas.sectorId, status: 'aktif', document_number: cedulaUnica() })
    const contexto = await playwrightRequest.newContext()
    const respuesta = await contexto.post(`${process.env.QA_API_URL ?? 'http://127.0.0.1:8000/api'}/petugas/consents`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${lector.token}` },
      multipart: { client_uuid: randomUUID(), customer_id: String(suscriptor.id), method: 'signature', phone: '3001234006', text_version: 'v1', signature: { name: 'firma.png', mimeType: 'image/png', buffer: pngSolido(120, 60) } },
    })
    expect(respuesta.status()).toBe(201)
    await contexto.dispose()

    await page.goto('/admin/suscriptores')
    await page.getByPlaceholder('Buscar por código, nombre, dirección o zona...').fill(nombre)
    await esperarTexto(page, nombre)
    await page.getByRole('button', { name: 'Ver detalle' }).first().click()
    await esperarTexto(page, '3001234006')
    await expect(page.getByRole('button', { name: /Retirar (la )?autorización/i }), 'No hay cómo retirar la autorización desde la oficina (la Ayuda dice que se puede)').toBeVisible()
    // Y funciona de verdad: pide confirmar, borra celular y correo en el servidor y lo dice.
    await page.getByRole('button', { name: /Retirar (la )?autorización/i }).click()
    await page.getByRole('button', { name: 'Sí, retirar la autorización' }).click()
    await esperarTexto(page, 'Autorización retirada')
    const detalle = await api.ok(`/admin/customers/${suscriptor.customer_code}`)
    expect(detalle.data.customer.contact_phone ?? null).toBeNull()
    await expect(page.getByText('3001234006')).toHaveCount(0)
    await api.cerrar()
  })

  test('L7. Mensajes del servidor en español: fecha de pago futura', async () => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const { codigo } = await facturaImpresa(api, 'l7')
    const factura = (await api.facturasPendientes(codigo)).find((item) => item.customer_code === codigo)
    const manana = new Date(Date.now() + 2 * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })
    const respuesta = await api.pedir('/admin/payments', { metodo: 'POST', cuerpo: { bill_id: factura.bill_id, method: 'nequi', reference: `NQ-L7-${unico('p')}`, paid_at: manana } })
    expect(respuesta.status).toBe(422)
    const mensaje = JSON.stringify(respuesta.json.errors ?? {})
    expect(mensaje, `Mensaje en inglés: ${mensaje}`).not.toMatch(/must be|field|before or equal/i)
    await api.cerrar()
  })
})
