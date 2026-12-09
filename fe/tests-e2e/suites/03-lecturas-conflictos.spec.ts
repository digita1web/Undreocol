import { expect, test } from '@playwright/test'
import { cedulaUnica, nuevaApi, unico } from '../helpers/api'
import { ESTADO_ADMIN, esperarTexto } from '../helpers/ui'

/**
 * Suite C: lecturas y conflictos (oficina).
 * Las lecturas se preparan por la API (la foto obligatoria y el OCR ya tienen
 * su prueba e2e propia en scripts/e2e_sin_conexion.mjs); aquí se audita lo que
 * ve y decide el administrador.
 */
test.use({ storageState: ESTADO_ADMIN })

async function prepararPeriodo(sufijo: string) {
  const api = await nuevaApi()
  await api.loginAdmin()
  const zonas = await api.crearZonas(sufijo)
  const lector = await api.crearLector(sufijo, zonas.manzanaId)
  const suscriptor = await api.crearSuscriptor({
    name: `Casa ${sufijo}`,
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
  return { api, lector, suscriptor, periodo, periodoTexto: `${periodo.year}-${String(periodo.month).padStart(2, '0')}` }
}

test.describe('C. Lecturas y conflictos', () => {
  test('C1. Dos lecturas del mismo mes: conflicto visible y «Conservar registrada» no sobrescribe', async ({ page }) => {
    const { api, lector, suscriptor, periodo, periodoTexto } = await prepararPeriodo('c1')

    // Segunda lectura del mismo suscriptor en el mismo periodo, llegada por la sincronización
    // del celular (otro dispositivo, sin señal): queda como conflicto, no reemplaza.
    const envio = await api.sincronizarLectura(lector.token, {
      customer_id: suscriptor.id,
      previous_meter: 100,
      current_meter: 999,
      period_month: periodo.month,
      period_year: periodo.year,
    })
    expect(envio.status).toBe('conflict')
    const conflictos = await api.conflictos()
    // Corrección de la prueba: la API de conflictos identifica al suscriptor por su código.
    const conflicto = conflictos.find((item) => item.customer_code === suscriptor.customer_code)
    expect(conflicto, 'No se guardó el conflicto de lecturas').toBeTruthy()

    await page.goto('/admin/conflictos-lecturas')
    await esperarTexto(page, `Casa c1`)
    await esperarTexto(page, '112 m³')
    await esperarTexto(page, '999 m³')

    // El administrador conserva la lectura registrada (la pantalla pide nota con window.prompt).
    page.on('dialog', (dialog) => dialog.accept('Nota de la auditoría'))
    await page.getByRole('button', { name: 'Conservar registrada' }).first().click()
    await esperarTexto(page, 'Se conservó la lectura registrada.')

    const recibos = await api.recibos(periodoTexto)
    const recibo = recibos.find((item) => item.customer_id === suscriptor.id)
    expect(Number(recibo.meter_end)).toBe(112)
    await api.cerrar()
  })

  test('C2. Conflicto resuelto con «Usar la del celular»: la lectura del celular queda y el recibo se actualiza', async ({ page }) => {
    const { api, lector, suscriptor, periodo, periodoTexto } = await prepararPeriodo('c2')

    const envio = await api.sincronizarLectura(lector.token, {
      customer_id: suscriptor.id,
      previous_meter: 100,
      current_meter: 130,
      period_month: periodo.month,
      period_year: periodo.year,
    })
    expect(envio.status).toBe('conflict')

    await page.goto('/admin/conflictos-lecturas')
    await esperarTexto(page, `Casa c2`)
    page.on('dialog', (dialog) => dialog.accept('Nota de la auditoría'))
    await page.getByRole('button', { name: 'Usar la del celular' }).first().click()
    await esperarTexto(page, 'Se aplicó la lectura del celular.')

    const recibos = await api.recibos(periodoTexto)
    const recibo = recibos.find((item) => item.customer_id === suscriptor.id)
    expect(Number(recibo.meter_end)).toBe(130)
    await api.cerrar()
  })

  test('C3. Corregir una lectura desde Facturación deja el recibo sin imprimir', async ({ page }) => {
    const { api, suscriptor, periodoTexto } = await prepararPeriodo('c3')

    await page.goto('/admin/recibos')
    await esperarTexto(page, `Casa c3`)
    await page.getByRole('button', { name: 'Corregir lectura' }).first().click()
    await page.getByLabel('Lectura anterior').fill('100')
    await page.getByLabel('Lectura actual').fill('115')
    await page.getByRole('button', { name: 'Guardar corrección' }).click()
    await esperarTexto(page, 'Lectura corregida')

    const recibos = await api.recibos(periodoTexto)
    const recibo = recibos.find((item) => item.customer_id === suscriptor.id)
    expect(Number(recibo.meter_end)).toBe(115)
    await api.cerrar()
  })

  test('C4. No se puede corregir una lectura cuya factura ya está pagada (R9)', async () => {
    const { api, lector, suscriptor, periodoTexto } = await prepararPeriodo('c4')

    // Imprimir y pagar la factura.
    const recibos = await api.recibos(periodoTexto)
    const recibo = recibos.find((item) => item.customer_id === suscriptor.id)
    await api.imprimirRecibos(periodoTexto, [recibo.id], lector.id)
    const pendientes = await api.facturasPendientes(recibo.customer_code as string)
    const factura = pendientes.find((item) => item.customer_code === recibo.customer_code)
    await api.registrarPago({ bill_id: factura.bill_id, method: 'nequi', reference: `NQ-${unico('c4')}` })

    // Corregir la lectura ya pagada debe rechazarse con un mensaje claro.
    const intento = await api.pedir(`/admin/meter-readings/${recibo.meter_reading_id}`, {
      metodo: 'PATCH',
      cuerpo: { current_meter: 140, previous_meter: 100 },
    })
    expect(intento.status).toBe(422)
    expect(JSON.stringify(intento.json)).toContain('Anule el pago antes de corregir la lectura')
    await api.cerrar()
  })
})
