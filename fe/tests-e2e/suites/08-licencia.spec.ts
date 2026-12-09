import { expect, test } from '@playwright/test'
import { cedulaUnica, nuevaApi } from '../helpers/api'
import { ESTADO_ADMIN, esperarTexto } from '../helpers/ui'

/**
 * Suite H: licencia por suscripción y modo «solo consulta» (R12).
 *
 * Requiere el montaje especial de la auditoría:
 *   - Backend en :8000 con LICENCIA_EXIGIR=true y una licencia VENCIDA válida
 *     (firmada con una llave de prueba puesta en LICENCIA_CLAVE_PRUEBA).
 *   - QA_LICENCIA_VIGENTE con una clave vigente de la MISMA llave de prueba
 *     para verificar que al renovar las escrituras vuelven.
 * No usa la llave maestra real.
 */
test.use({ storageState: ESTADO_ADMIN })

test.describe('H. Licencia y solo consulta', () => {
  test('H1. Con licencia vencida: consultas permitidas y escrituras rechazadas con 402', async () => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const lectura = await api.pedir('/admin/dashboard')
    expect(lectura.status).toBe(200)

    const escritura = await api.pedir('/admin/customers', {
      metodo: 'POST',
      cuerpo: { name: 'Bloqueado H1', address: 'Calle QA h1', rt_id: 1, status: 'aktif', document_number: cedulaUnica() },
    })
    expect(escritura.status).toBe(402)
    expect(escritura.json.code).toBe('LICENSE_INACTIVE')
    await api.cerrar()
  })

  test('H2. La interfaz muestra el aviso de solo consulta y bloquea los registros', async ({ page }) => {
    await page.goto('/admin/inicio')
    const aviso = page.locator('[data-testid="license-banner"]')
    await expect(aviso).toBeVisible({ timeout: 15_000 })
    await expect(aviso).toContainText('solo consulta')

    // Intentar crear un suscriptor desde la interfaz: se rechaza con el aviso.
    await page.goto('/admin/suscriptores')
    await page.getByRole('button', { name: 'Agregar suscriptor' }).click()
    const modal = page.locator('form.customer-modal')
    await modal.getByPlaceholder('Nombre completo del suscriptor').fill('Bloqueado H2')
    await modal.getByPlaceholder('Ej.: 1.023.456.789').fill(cedulaUnica())
    await modal.getByRole('button', { name: 'Guardar suscriptor' }).click()
    await esperarTexto(page, /solo consulta|licencia/i)
  })

  test('H3. Instalar una clave vigente por Ajustes devuelve las escrituras', async ({ page }) => {
    const claveVigente = process.env.QA_LICENCIA_VIGENTE
    expect(claveVigente, 'Falta QA_LICENCIA_VIGENTE en el montaje de la suite H').toBeTruthy()

    await page.goto('/admin/ajustes')
    await esperarTexto(page, 'Licencia')
    // Corrección de la prueba: sin servidor de licencias la tarjeta ya muestra el cuadro de la
    // clave; con servidor, primero hay que pulsar «Tengo una clave de licencia».
    const conmutador = page.getByRole('button', { name: 'Tengo una clave de licencia' })
    if (await conmutador.isVisible().catch(() => false)) await conmutador.click()
    await page.getByPlaceholder('UNDREOCOL1.…').fill(claveVigente as string)
    await page.getByRole('button', { name: 'Guardar licencia' }).click()
    await esperarTexto(page, /Licencia instalada|vigente/i)

    const api = await nuevaApi()
    await api.loginAdmin()
    const escritura = await api.pedir('/admin/customers', {
      metodo: 'POST',
      cuerpo: { name: 'Permitido H3', address: 'Calle QA h3', status: 'aktif', document_number: cedulaUnica() },
    })
    expect(escritura.status).toBe(201)
    await api.cerrar()
  })

  test('H4. En solo consulta se permite imprimir recibos ya generados (excepción R12)', async () => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const pendientes = await api.pedir('/admin/receipts?status=queued')
    const recibos = (pendientes.json.data ?? []) as Record<string, any>[]
    expect(recibos.length, 'El montaje no dejó recibos por imprimir').toBeGreaterThan(0)
    const recibo = recibos[0]
    const respuesta = await api.pedir('/admin/receipts/batches', {
      metodo: 'POST',
      cuerpo: { officer_id: recibo.officer_id, period: recibo.period, receipt_ids: [recibo.id] },
    })
    expect(respuesta.status).toBe(201)
    await api.cerrar()
  })
})
