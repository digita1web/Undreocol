import { expect, test } from '@playwright/test'
import { cedulaUnica, nuevaApi, unico } from '../helpers/api'
import { ESTADO_ADMIN, esperarTexto } from '../helpers/ui'

/**
 * Suite G: informes y reportes.
 * Se verifica que el informe mensual cuadre con los pagos registrados y que la
 * pantalla permita imprimirlo y exportarlo.
 */
test.use({ storageState: ESTADO_ADMIN })

test.describe('G. Reportes', () => {
  test('G1. El informe mensual cuadra con los pagos del mes', async () => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const zonas = await api.crearZonas('g1')
    const lector = await api.crearLector('g1', zonas.manzanaId)
    const suscriptor = await api.crearSuscriptor({ name: `Casa G g1`, address: 'Calle QA g1', rt_id: zonas.manzanaId, status: 'aktif', document_number: cedulaUnica() })
    const ajustes = await api.ok('/admin/settings')
    const periodo = ajustes.data.settings.billing_period as { month: number; year: number }
    await api.registrarLectura(lector.token, { customer_id: suscriptor.id, previous_meter: 100, current_meter: 112, period_month: periodo.month, period_year: periodo.year })
    const periodoTexto = `${periodo.year}-${String(periodo.month).padStart(2, '0')}`
    const recibos = await api.recibos(periodoTexto)
    const recibo = recibos.find((item) => item.customer_id === suscriptor.id)
    await api.imprimirRecibos(periodoTexto, [recibo.id], lector.id)
    const pendientes = await api.facturasPendientes(recibo.customer_code as string)
    const factura = pendientes.find((item) => item.customer_code === recibo.customer_code)
    const pago = await api.registrarPago({ bill_id: factura.bill_id, method: 'nequi', reference: `NQ-G1-${unico('p')}` })

    const informe = await api.informeMensual(periodoTexto)
    const caja = informe.cash as Record<string, any>
    const recaudo = informe.collection as Record<string, any>
    expect(Number(recaudo.payments_amount)).toBeGreaterThanOrEqual(Number(pago.amount))
    // Corrección de la prueba: el saldo final suma también los AJUSTES (p. ej. la devolución de
    // un gasto anulado). income_rows trae ingresos + ajustes; expense_amount, los gastos de caja.
    const ingresosYAjustes = (informe.income_rows as Record<string, any>[]).reduce((suma, fila) => suma + Number(fila.amount), 0)
    expect(Number(caja.closing_balance)).toBe(Number(caja.opening_balance) + ingresosYAjustes - Number(caja.expense_amount))
    await api.cerrar()
  })

  test('G2. La pantalla de informes muestra el periodo y permite imprimir y exportar PDF', async ({ page }) => {
    const api = await nuevaApi()
    await api.loginAdmin()

    await page.goto('/admin/reportes')
    await esperarTexto(page, 'Informe mensual')
    await esperarTexto(page, 'Imprimir informe')

    // La vista de impresión abre sin errores.
    await page.getByRole('button', { name: 'Imprimir informe' }).click()
    await expect(page).toHaveURL(/\/admin\/reportes\/imprimir/, { timeout: 15_000 })
    await esperarTexto(page, 'Informe')

    // La exportación PDF descarga un archivo.
    await page.goBack()
    await esperarTexto(page, 'Informe mensual')
    // Corrección de la prueba: se espera a que el informe cargue sus movimientos. Si se pulsa
    // «PDF» antes, la pantalla aún no tiene filas y responde «No hay movimientos» (riesgo R-6).
    await esperarTexto(page, 'TOTAL MOVIMIENTOS', 20_000)
    const descarga = page.waitForEvent('download', { timeout: 20_000 })
    await page.getByRole('button', { name: 'PDF' }).click()
    const archivo = await descarga
    expect(archivo.suggestedFilename()).toContain('.pdf')
    await api.cerrar()
  })

  test('G3. Guardar el informe mensual deja la instantánea en el servidor', async () => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const ajustes = await api.ok('/admin/settings')
    const periodo = ajustes.data.settings.billing_period as { month: number; year: number }
    const periodoTexto = `${periodo.year}-${String(periodo.month).padStart(2, '0')}`
    await api.guardarInforme(periodoTexto)
    const informe = await api.informeMensual(periodoTexto)
    expect(informe).toBeTruthy()
    await api.cerrar()
  })
})
