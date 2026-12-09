import { expect, test } from '@playwright/test'
import { cedulaUnica, nuevaApi } from '../helpers/api'
import { ESTADO_ADMIN, esperarTexto } from '../helpers/ui'

/**
 * Suite D: facturación e impresión (lo impreso no cambia, R4).
 */
test.use({ storageState: ESTADO_ADMIN })

async function prepararRecibo(sufijo: string) {
  const api = await nuevaApi()
  await api.loginAdmin()
  const zonas = await api.crearZonas(sufijo)
  const lector = await api.crearLector(sufijo, zonas.manzanaId)
  const suscriptor = await api.crearSuscriptor({
    name: `Casa D ${sufijo}`,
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
  return { api, lector, suscriptor, recibo, periodoTexto }
}

test.describe('D. Facturación e impresión', () => {
  test('D1. Imprimir un recibo desde la interfaz: lote creado con su PDF', async ({ page }) => {
    const { api, recibo, periodoTexto } = await prepararRecibo('d1')

    await page.goto('/admin/recibos')
    await esperarTexto(page, `Casa D d1`)
    // Marcar el recibo y pasar a la vista previa.
    await page.locator('input[type=checkbox]').first().check()
    await page.getByRole('button', { name: 'Preparar impresión' }).click()
    await esperarTexto(page, 'Recibos listos para imprimir')
    await page.getByRole('button', { name: 'Imprimir ahora' }).click()
    await esperarTexto(page, 'Impreso')

    // El recibo quedó impreso y con instantánea en el servidor.
    const lista = await api.recibos(periodoTexto)
    const impreso = lista.find((item) => item.id === recibo.id)
    expect(impreso.status).toBe('printed')
    expect(impreso.printed_at).toBeTruthy()
    expect(impreso.template_snapshot).toBeTruthy()
    await api.cerrar()
  })

  test('D2. Reimprimir un recibo impreso: sale igual a la primera vez (R4)', async ({ page }) => {
    const { api, lector, recibo, periodoTexto } = await prepararRecibo('d2')
    await api.imprimirRecibos(periodoTexto, [recibo.id], lector.id)
    const primera = (await api.recibos(periodoTexto)).find((item) => item.id === recibo.id)

    await page.goto('/admin/recibos')
    await esperarTexto(page, `Casa D d2`)
    await page.locator('input[type=checkbox]').first().check()
    await page.getByRole('button', { name: 'Preparar impresión' }).click()
    await esperarTexto(page, 'Recibos listos para imprimir')
    await page.getByRole('button', { name: 'Imprimir ahora' }).click()
    await esperarTexto(page, 'Impreso')

    const segunda = (await api.recibos(periodoTexto)).find((item) => item.id === recibo.id)
    expect(segunda.status).toBe('printed')
    expect(segunda.printed_at).toBe(primera.printed_at)
    // Corrección de la prueba: la instantánea es un objeto; se compara su contenido.
    expect(segunda.template_snapshot).toEqual(primera.template_snapshot)
    await api.cerrar()
  })

  test('D3. Anular la impresión de un recibo lo devuelve a pendiente', async ({ page }) => {
    const { api, lector, recibo, periodoTexto } = await prepararRecibo('d3')
    await api.imprimirRecibos(periodoTexto, [recibo.id], lector.id)

    await page.goto('/admin/recibos')
    await esperarTexto(page, `Casa D d3`)
    await page.getByRole('button', { name: 'Anular impresión' }).first().click()
    await esperarTexto(page, 'Recibo anulado; vuelve a estado sin imprimir.')

    // Corrección de la prueba: «Anular impresión» devuelve el recibo a «sin imprimir» (queued)
    // para corregir y volver a imprimir; «cancelled» es otra cosa (recibo anulado).
    const anulado = (await api.recibos(periodoTexto)).find((item) => item.id === recibo.id)
    expect(anulado.status).toBe('queued')
    expect(anulado.printed_at).toBeNull()
    await api.cerrar()
  })

  test('D4. El formato de 4 facturas por hoja queda guardado en el lote (R4)', async () => {
    const { api, lector, recibo, periodoTexto } = await prepararRecibo('d4')

    // Cambiar el formato desde Ajustes (facturas por hoja carta → 4).
    const ajustes = await api.ok('/admin/settings')
    const settings = ajustes.data.settings as Record<string, any>
    const layoutOriginal = settings.receipt_layout as Record<string, any>
    await api.ok('/admin/settings', {
      metodo: 'PATCH',
      // Corrección de la prueba: la clave real es per_page (ReceiptLayout::perPage).
      cuerpo: { settings: { ...settings, receipt_layout: { ...layoutOriginal, per_page: 4 } } },
    })

    const lote = await api.imprimirRecibos(periodoTexto, [recibo.id], lector.id)
    expect(Number(lote.data?.slots_per_page ?? lote.slots_per_page)).toBe(4)

    // Devolver el formato original para no afectar otras pruebas.
    await api.ok('/admin/settings', { metodo: 'PATCH', cuerpo: { settings: { ...settings, receipt_layout: layoutOriginal } } })
    await api.cerrar()
  })
})
