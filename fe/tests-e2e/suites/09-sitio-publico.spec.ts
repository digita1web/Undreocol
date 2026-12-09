import { expect, test } from '@playwright/test'
import { cedulaUnica, nuevaApi, unico } from '../helpers/api'
import { esperarTexto, vigilarConsola } from '../helpers/ui'

/**
 * Suite I: página pública de transparencia (/sitio).
 * Regla: nunca muestra datos personales de los suscriptores (R15).
 */
test.use({ storageState: { cookies: [], origins: [] } })

test.describe('I. Sitio público', () => {
  test('I1. La portada pública carga con sus secciones y sin errores de consola', async ({ page }) => {
    const consola = vigilarConsola(page)
    await page.goto('/sitio')
    await esperarTexto(page, 'Preguntas frecuentes')
    await esperarTexto(page, 'Red de agua')
    await esperarTexto(page, 'Nosotros')
    expect(consola.errores()).toEqual([])
  })

  test('I2. La transparencia muestra recaudo y gastos SIN datos personales', async ({ page }) => {
    // Preparar datos reales: suscriptor con pago y un gasto público.
    const api = await nuevaApi()
    await api.loginAdmin()
    const zonas = await api.crearZonas('i2')
    const lector = await api.crearLector('i2', zonas.manzanaId)
    const cedula = cedulaUnica()
    const nombre = `Privada ${unico('i2')}`
    const suscriptor = await api.crearSuscriptor({ name: nombre, address: 'Calle Privada 1', rt_id: zonas.manzanaId, status: 'aktif', document_number: cedula })
    const ajustes = await api.ok('/admin/settings')
    const periodo = ajustes.data.settings.billing_period as { month: number; year: number }
    await api.registrarLectura(lector.token, { customer_id: suscriptor.id, previous_meter: 100, current_meter: 112, period_month: periodo.month, period_year: periodo.year })
    const periodoTexto = `${periodo.year}-${String(periodo.month).padStart(2, '0')}`
    const recibos = await api.recibos(periodoTexto)
    const recibo = recibos.find((item) => item.customer_id === suscriptor.id)
    await api.imprimirRecibos(periodoTexto, [recibo.id], lector.id)
    const pendientes = await api.facturasPendientes(recibo.customer_code as string)
    const factura = pendientes.find((item) => item.customer_code === recibo.customer_code)
    await api.registrarPago({ bill_id: factura.bill_id, method: 'nequi', reference: `NQ-I2-${unico('p')}` })
    const cuentas = await api.cuentasCaja()
    await api.crearGasto(Number(cuentas[0].id), 5000)
    await api.cerrar()

    await page.goto('/sitio')
    await esperarTexto(page, 'Recaudo')
    await esperarTexto(page, 'Gastos')
    const texto = await page.locator('body').innerText()
    expect(texto).not.toContain(nombre)
    expect(texto).not.toContain(cedula)
    expect(texto).not.toContain('Calle Privada')
  })

  test('I3. Las respuestas públicas de la API no exponen datos personales', async () => {
    const api = await nuevaApi()
    const resumen = await api.resumenPublico()
    const transparencia = await api.transparenciaPublica()
    const texto = JSON.stringify({ resumen, transparencia })
    for (const palabra of ['document_number', 'contact_phone', 'contact_email', 'customer_code']) {
      expect(texto).not.toContain(palabra)
    }
    await api.cerrar()
  })
})
