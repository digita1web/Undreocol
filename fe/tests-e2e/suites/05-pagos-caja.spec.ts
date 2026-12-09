import { expect, test } from '@playwright/test'
import { cedulaUnica, diasDesdeHoy, nuevaApi, unico } from '../helpers/api'
import { ESTADO_ADMIN, esperarTexto, selectores } from '../helpers/ui'

/**
 * Suite E: pagos en la oficina y caja (R7).
 * Reglas: solo recibos impresos, comprobante único por medio, fecha no futura,
 * mora según la fecha en que se recibió el dinero, anulación con motivo.
 */
test.use({ storageState: ESTADO_ADMIN })

async function prepararFactura(sufijo: string, { dueDay }: { dueDay?: number } = {}) {
  const api = await nuevaApi()
  await api.loginAdmin()
  if (dueDay !== undefined) {
    const ajustes = await api.ok('/admin/settings')
    const settings = ajustes.data.settings as Record<string, any>
    settings.billing_period = { ...settings.billing_period, due_day: dueDay }
    await api.ok('/admin/settings', { metodo: 'PATCH', cuerpo: { settings } })
  }
  const zonas = await api.crearZonas(sufijo)
  const lector = await api.crearLector(sufijo, zonas.manzanaId)
  const suscriptor = await api.crearSuscriptor({
    name: `Casa E ${sufijo}`,
    address: `Calle QA ${sufijo}`,
    rt_id: zonas.manzanaId,
    status: 'aktif',
    document_number: cedulaUnica(),
  })
  const ajustes = await api.ok('/admin/settings')
  const periodo = ajustes.data.settings.billing_period as { month: number; year: number }
  await api.registrarLectura(lector.token, {
    customer_id: suscriptor.id,
    previous_meter: 100,
    current_meter: 112,
    period_month: periodo.month,
    period_year: periodo.year,
  })
  const periodoTexto = `${periodo.year}-${String(periodo.month).padStart(2, '0')}`
  const recibos = await api.recibos(periodoTexto)
  const recibo = recibos.find((item) => item.customer_id === suscriptor.id)
  await api.imprimirRecibos(periodoTexto, [recibo.id], lector.id)
  const pendientes = await api.facturasPendientes(recibo.customer_code as string)
  const factura = pendientes.find((item) => item.customer_code === recibo.customer_code)
  return { api, lector, suscriptor, recibo, factura, periodoTexto, ajustes: ajustes.data.settings as Record<string, any> }
}

/**
 * Busca al suscriptor y devuelve SU fila. Corrección de la prueba: antes tomaba el primer
 * botón «Registrar pago» de la página (había uno por cada factura pendiente). Se espera a que
 * la lista muestre la fila buscada y se usa el botón de esa fila.
 */
async function filaDelSuscriptor(page: import('@playwright/test').Page, codigo: string) {
  await page.goto('/admin/pagos')
  await page.getByPlaceholder('Buscar suscriptor por código, nombre o dirección...').fill(codigo)
  await page.getByRole('button', { name: 'Buscar' }).click()
  const fila = page.locator('tbody tr').filter({ has: page.getByRole('cell', { name: codigo, exact: true }) })
  await expect(fila).toHaveCount(1, { timeout: 15_000 })
  return fila
}

async function abrirModalDePago(page: import('@playwright/test').Page, codigo: string) {
  const fila = await filaDelSuscriptor(page, codigo)
  const boton = fila.getByRole('button', { name: 'Registrar pago' })
  await expect(boton).toBeEnabled({ timeout: 15_000 })
  await boton.click()
  await expect(page.locator(selectores.modalPago)).toBeVisible()
}

/** Botón de enviar DENTRO de la ventana de pago. */
const enviarPago = (page: import('@playwright/test').Page) => page.locator(selectores.modalPago).getByRole('button', { name: 'Registrar pago', exact: true })

test.describe('E. Pagos y caja', () => {
  test('E1. Registrar pago Nequi por la interfaz: factura pagada y valor en la caja Nequi', async ({ page }) => {
    const { api, factura } = await prepararFactura('e1')
    const cajaAntes = (await api.cuentasCaja()).find((cuenta) => cuenta.type === 'nequi')

    await abrirModalDePago(page, factura.customer_code as string)
    await page.locator(selectores.tarjetaMedio).filter({ hasText: 'Nequi' }).click()
    const referencia = `NQ-E1-${unico('p')}`
    await page.locator(`${selectores.modalPago} input[maxlength="60"]`).fill(referencia)
    await enviarPago(page).click()
    // Corrección de la prueba: el mensaje real es «Pago de <nombre> por $ <valor> registrado.»
    await esperarTexto(page, /^Pago de .+ registrado\.$/)

    const pendientes = await api.facturasPendientes(factura.customer_code as string)
    expect(pendientes.some((item) => item.customer_code === factura.customer_code)).toBe(false)
    const cajaDespues = (await api.cuentasCaja()).find((cuenta) => cuenta.type === 'nequi')
    expect(Number(cajaDespues.balance)).toBe(Number(cajaAntes.balance) + Number(factura.amount_due))
    await api.cerrar()
  })

  test('E2. Sin comprobante no se guarda el pago: el formulario lo exige', async ({ page }) => {
    const { api, factura } = await prepararFactura('e2')

    await abrirModalDePago(page, factura.customer_code as string)
    await page.locator(selectores.tarjetaMedio).filter({ hasText: 'Nequi' }).click()
    await enviarPago(page).click()
    // Corrección de la prueba: el campo es obligatorio (required) y el propio navegador frena el
    // envío con su aviso; el mensaje del programa es la segunda barrera y no alcanza a salir.
    const comprobante = page.locator(`${selectores.modalPago} input[maxlength="60"]`)
    expect(await comprobante.evaluate((campo: HTMLInputElement) => campo.validity.valueMissing)).toBe(true)
    await expect(page.locator(selectores.modalPago)).toBeVisible()
    const pendientes = await api.facturasPendientes(factura.customer_code as string)
    expect(pendientes.some((item) => item.customer_code === factura.customer_code), 'Se registró un pago sin comprobante').toBe(true)
    await api.cerrar()
  })

  test('E3. Comprobante repetido en el mismo medio: error visible dentro del modal', async ({ page }) => {
    const { api, factura } = await prepararFactura('e3')
    const referencia = `NQ-E3-${unico('p')}`
    await api.registrarPago({ bill_id: factura.bill_id, method: 'nequi', reference: referencia })

    // Segunda factura (otro suscriptor) intenta usar el mismo comprobante.
    const zonas = await api.crearZonas('e3b')
    const lector2 = await api.crearLector('e3b', zonas.manzanaId)
    const suscriptor2 = await api.crearSuscriptor({ name: `Casa E e3b`, address: 'Calle QA e3b', rt_id: zonas.manzanaId, status: 'aktif', document_number: cedulaUnica() })
    const periodo = factura.period as string
    await api.registrarLectura(lector2.token, { customer_id: suscriptor2.id, previous_meter: 10, current_meter: 20, period_month: Number(periodo.slice(5)), period_year: Number(periodo.slice(0, 4)) })
    const recibos = await api.recibos(periodo)
    const recibo2 = recibos.find((item) => item.customer_id === suscriptor2.id)
    await api.imprimirRecibos(periodo, [recibo2.id], lector2.id)
    const pendientes = await api.facturasPendientes(recibo2.customer_code as string)
    const factura2 = pendientes.find((item) => item.customer_code === recibo2.customer_code)

    await abrirModalDePago(page, factura2.customer_code as string)
    await page.locator(selectores.tarjetaMedio).filter({ hasText: 'Nequi' }).click()
    await page.locator(`${selectores.modalPago} input[maxlength="60"]`).fill(referencia)
    await enviarPago(page).click()
    // El error queda DENTRO del modal (regresión de 2026.12.05: antes salía detrás).
    await esperarTexto(page, 'Ese número de comprobante ya fue registrado')
    await expect(page.locator(selectores.modalPago)).toBeVisible()
    await api.cerrar()
  })

  test('E4. La fecha en que se recibió el dinero no puede ser futura', async () => {
    const { api, factura } = await prepararFactura('e4')
    const respuesta = await api.pedir('/admin/payments', {
      metodo: 'POST',
      cuerpo: { bill_id: factura.bill_id, method: 'nequi', reference: `NQ-E4-${unico('p')}`, paid_at: diasDesdeHoy(1) },
    })
    expect(respuesta.status).toBe(422)
    expect(JSON.stringify(respuesta.json)).toContain('fecha')
    await api.cerrar()
  })

  test('E5. Recargo por mora con la fecha en que se recibió el dinero', async ({ page }) => {
    const { api, factura, ajustes } = await prepararFactura('e5', { dueDay: 1 })
    // Con vencimiento el día 1, pagar el día 5 debe sumar el recargo ($ 2.000 por defecto).
    const periodo = factura.period as string
    const fechaPago = `${periodo.slice(0, 4)}-${periodo.slice(5, 7)}-05`
    await abrirModalDePago(page, factura.customer_code as string)
    await page.locator(selectores.tarjetaMedio).filter({ hasText: 'Nequi' }).click()
    await page.locator(`${selectores.modalPago} input[type=date]`).fill(fechaPago)
    await esperarTexto(page, 'recargo')
    const referencia = `NQ-E5-${unico('p')}`
    await page.locator(`${selectores.modalPago} input[maxlength="60"]`).fill(referencia)
    await enviarPago(page).click()
    // Corrección de la prueba: el mensaje real es «Pago de <nombre> por $ <valor> registrado.»
    await esperarTexto(page, /^Pago de .+ registrado\.$/)

    const pagos = await api.ok('/admin/payments')
    const pago = (pagos.data as Record<string, any>[]).find((item) => item.reference === referencia)
    expect(Number(pago.amount)).toBe(Number(factura.base_amount) + 2000)

    // Restaurar el día de vencimiento original.
    const original = ajustes.billing_period as Record<string, any>
    const ajustesActuales = await api.ok('/admin/settings')
    const settings = ajustesActuales.data.settings as Record<string, any>
    settings.billing_period = original
    await api.ok('/admin/settings', { metodo: 'PATCH', cuerpo: { settings } })
    await api.cerrar()
  })

  test('E6. Anular un pago: factura reabierta, comprobante liberado e ingreso anulado', async ({ page }) => {
    const { api, factura } = await prepararFactura('e6')
    const referencia = `NQ-E6-${unico('p')}`
    // Corrección de la prueba: se toma el saldo ANTES del pago; al anularlo debe volver a ese valor.
    const cajaAntes = (await api.cuentasCaja()).find((cuenta) => cuenta.type === 'nequi')
    await api.registrarPago({ bill_id: factura.bill_id, method: 'nequi', reference: referencia })

    await page.goto('/admin/pagos')
    await page.getByPlaceholder('Buscar suscriptor por código, nombre o dirección...').fill(factura.customer_code as string)
    await page.getByRole('button', { name: 'Buscar' }).click()
    await esperarTexto(page, referencia)
    page.on('dialog', (dialog) => dialog.accept('Error de registro, se anula'))
    await page.locator('tr').filter({ hasText: referencia }).getByRole('button', { name: 'Anular' }).click()
    await esperarTexto(page, 'Pago anulado; la factura vuelve a estar pendiente.')

    // La factura quedó pendiente de nuevo.
    const pendientes = await api.facturasPendientes(factura.customer_code as string)
    expect(pendientes.some((item) => item.customer_code === factura.customer_code)).toBe(true)
    // El ingreso se anuló: la caja volvió a su valor.
    const cajaDespues = (await api.cuentasCaja()).find((cuenta) => cuenta.type === 'nequi')
    expect(Number(cajaDespues.balance)).toBe(Number(cajaAntes.balance))
    // El comprobante quedó libre: se puede registrar de nuevo.
    await api.registrarPago({ bill_id: factura.bill_id, method: 'nequi', reference: referencia })
    await api.cerrar()
  })

  test('E7. No se puede pagar una factura sin recibo impreso (R7)', async ({ page }) => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const zonas = await api.crearZonas('e7')
    const lector = await api.crearLector('e7', zonas.manzanaId)
    const suscriptor = await api.crearSuscriptor({ name: `Casa E e7`, address: 'Calle QA e7', rt_id: zonas.manzanaId, status: 'aktif', document_number: cedulaUnica() })
    const ajustes = await api.ok('/admin/settings')
    const periodo = ajustes.data.settings.billing_period as { month: number; year: number }
    await api.registrarLectura(lector.token, { customer_id: suscriptor.id, previous_meter: 10, current_meter: 20, period_month: periodo.month, period_year: periodo.year })
    const recibos = await api.recibos(`${periodo.year}-${String(periodo.month).padStart(2, '0')}`)
    const recibo = recibos.find((item) => item.customer_id === suscriptor.id)

    const fila = await filaDelSuscriptor(page, recibo.customer_code as string)
    const boton = fila.getByRole('button', { name: 'Registrar pago' })
    await expect(boton).toBeDisabled()
    await expect(boton).toHaveAttribute('title', /Imprima primero el recibo/)
    await api.cerrar()
  })

  test('E8. Efectivo desactivado por defecto y disponible solo si el acueducto lo activa', async ({ page }) => {
    const { api, factura } = await prepararFactura('e8')

    await abrirModalDePago(page, factura.customer_code as string)
    await expect(page.locator(selectores.tarjetaMedio).filter({ hasText: 'Efectivo' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Cancelar' }).click()

    // Activar efectivo en Ajustes (solo por la API para esta prueba).
    const ajustes = await api.ok('/admin/settings')
    const settings = ajustes.data.settings as Record<string, any>
    settings.payment_methods = { nequi: true, daviplata: true, transferencia: true, tunai: true }
    await api.ok('/admin/settings', { metodo: 'PATCH', cuerpo: { settings } })
    await page.reload()
    await abrirModalDePago(page, factura.customer_code as string)
    await expect(page.locator(selectores.tarjetaMedio).filter({ hasText: 'Efectivo' })).toBeVisible()

    // Restaurar.
    settings.payment_methods = { nequi: true, daviplata: true, transferencia: true, tunai: false }
    await api.ok('/admin/settings', { metodo: 'PATCH', cuerpo: { settings } })
    await api.cerrar()
  })

  test('E9. Dos pagos a la vez de facturas distintas: ambos quedan y la caja cuadra (T45)', async () => {
    const { api, factura } = await prepararFactura('e9')
    const zonas = await api.crearZonas('e9b')
    const lector2 = await api.crearLector('e9b', zonas.manzanaId)
    const suscriptor2 = await api.crearSuscriptor({ name: `Casa E e9b`, address: 'Calle QA e9b', rt_id: zonas.manzanaId, status: 'aktif', document_number: cedulaUnica() })
    const periodo = factura.period as string
    await api.registrarLectura(lector2.token, { customer_id: suscriptor2.id, previous_meter: 5, current_meter: 15, period_month: Number(periodo.slice(5)), period_year: Number(periodo.slice(0, 4)) })
    const recibos = await api.recibos(periodo)
    const recibo2 = recibos.find((item) => item.customer_id === suscriptor2.id)
    await api.imprimirRecibos(periodo, [recibo2.id], lector2.id)
    const pendientes = await api.facturasPendientes(recibo2.customer_code as string)
    const factura2 = pendientes.find((item) => item.customer_code === recibo2.customer_code)
    const cajaAntes = (await api.cuentasCaja()).find((cuenta) => cuenta.type === 'nequi')

    const [pago1, pago2] = await Promise.all([
      api.registrarPago({ bill_id: factura.bill_id, method: 'nequi', reference: `NQ-E9A-${unico('p')}` }),
      api.registrarPago({ bill_id: factura2.bill_id, method: 'nequi', reference: `NQ-E9B-${unico('p')}` }),
    ])
    expect(Number(pago1.amount)).toBeGreaterThan(0)
    expect(Number(pago2.amount)).toBeGreaterThan(0)

    const cajaDespues = (await api.cuentasCaja()).find((cuenta) => cuenta.type === 'nequi')
    expect(Number(cajaDespues.balance)).toBe(Number(cajaAntes.balance) + Number(pago1.amount) + Number(pago2.amount))
    await api.cerrar()
  })
})
