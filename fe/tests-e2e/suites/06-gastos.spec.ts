import { expect, test } from '@playwright/test'
import { hoyBogota, nuevaApi, unico } from '../helpers/api'
import { ESTADO_ADMIN, esperarTexto } from '../helpers/ui'

/**
 * Suite F: gastos y su efecto en caja.
 * Nota de auditoría: la creación por interfaz registra (postea) el gasto de una
 * vez; el estado «borrador» y la anulación existen solo por la API.
 */
test.use({ storageState: ESTADO_ADMIN })

test.describe('F. Gastos', () => {
  test('F1. Ciclo del gasto por API: borrador → registrado (baja la caja) → anulado (la caja vuelve)', async () => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const cuentas = await api.cuentasCaja()
    const cuenta = cuentas.find((item) => item.type === 'nequi') ?? cuentas[0]
    const antes = Number(cuenta.balance)

    const gasto = await api.crearGasto(Number(cuenta.id), 25000)
    expect(gasto.status ?? 'draft').toBe('draft')

    await api.registrarGasto(Number(gasto.id))
    const despues = (await api.cuentasCaja()).find((item) => item.id === cuenta.id)
    expect(Number(despues.balance)).toBe(antes - 25000)

    await api.anularGasto(Number(gasto.id), 'Gasto registrado por error en la auditoría')
    const final = (await api.cuentasCaja()).find((item) => item.id === cuenta.id)
    expect(Number(final.balance)).toBe(antes)
    await api.cerrar()
  })

  test('F2. Registrar un gasto por la interfaz: queda en el historial y la caja disminuye', async ({ page }) => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const cuentas = await api.cuentasCaja()
    const cuenta = cuentas.find((item) => item.type === 'nequi') ?? cuentas[0]
    const antes = Number(cuenta.balance)
    const descripcion = `Repuesto ${unico('g')}`

    await page.goto('/admin/gastos')
    await page.getByRole('button', { name: 'Registrar gasto' }).click()
    const modal = page.locator('form.compact-modal').filter({ hasText: 'Guardar gasto' })
    // Corrección de la prueba: se elige la caja que tiene saldo (Nequi). La caja que viene por
    // defecto puede estar en $0 y el servidor rechaza con «Saldo insuficiente» (correcto).
    // La fecha se fija a hoy en Colombia: la que propone la pantalla es el hallazgo H-6 (UTC).
    await modal.getByLabel(/Caja de origen/).selectOption({ value: String(cuenta.id) })
    await modal.getByLabel('Fecha').fill(hoyBogota())
    await modal.getByLabel('Descripción').fill(descripcion)
    await modal.getByLabel('Categoría').fill('Mantenimiento')
    await modal.getByLabel('Valor').fill('18000')
    await modal.getByRole('button', { name: 'Guardar gasto' }).click()
    await esperarTexto(page, 'Gasto guardado; el saldo y el resumen se actualizaron.')
    await esperarTexto(page, descripcion)

    const despues = (await api.cuentasCaja()).find((item) => item.id === cuenta.id)
    expect(Number(despues.balance)).toBe(antes - 18000)
    await api.cerrar()
  })

  test('F3. El modal de gasto no debe mostrar texto en indonesio (regresión i18n)', async ({ page }) => {
    await page.goto('/admin/gastos')
    await page.getByRole('button', { name: 'Registrar gasto' }).click()
    // Texto esperado en español (lo correcto); el texto indonesio es un fallo real.
    const indonesio = page.getByText(/Saldo Saat Ini|Saldo Setelah Diposting|Saldo Tersedia/)
    await expect(indonesio, 'El modal de gasto muestra texto en indonesio').toHaveCount(0)
    await esperarTexto(page, 'Saldo actual')
  })

  test('F4. Validaciones del gasto: valor mínimo 1 y categoría obligatoria', async () => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const cuentas = await api.cuentasCaja()
    const cuenta = cuentas[0]

    const sinCategoria = await api.pedir('/admin/expenses', {
      metodo: 'POST',
      cuerpo: { amount: 1000, cash_account_id: cuenta.id, description: 'Sin categoría', expense_date: '2026-12-08', payment_method: 'cash' },
    })
    expect(sinCategoria.status).toBe(422)

    const montoCero = await api.pedir('/admin/expenses', {
      metodo: 'POST',
      cuerpo: { amount: 0, cash_account_id: cuenta.id, category: 'Mantenimiento', description: 'Monto cero', expense_date: '2026-12-08', payment_method: 'cash' },
    })
    expect(montoCero.status).toBe(422)
    await api.cerrar()
  })
})
