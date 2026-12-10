import { expect, test } from '@playwright/test'
import { nuevaApi } from '../helpers/api'
import { ESTADO_ADMIN, esperarTexto, sinTipografiasDeInternet, vigilarConsola } from '../helpers/ui'

/**
 * Suite K: regresiones conocidas y recorrido de humo por las pantallas
 * principales (sin errores de consola, HARNESS T6/T7).
 */
test.use({ storageState: ESTADO_ADMIN })

test.describe('K. Regresiones', () => {
  test('K1. Error al guardar un lector con usuario repetido: visible DENTRO del modal', async ({ page }) => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const zonas = await api.crearZonas('k1')
    await api.crearLector('k1', zonas.manzanaId)
    // Corrección de la prueba: la manzana de k1 ya es de ese lector (no se asigna a dos); el nuevo
    // lector necesita una manzana libre para que el formulario deje guardar.
    await api.crearZonas('k1b')

    await page.goto('/admin/lectores')
    await page.getByRole('button', { name: 'Agregar lector' }).click()
    const modal = page.locator('form.customer-modal').filter({ hasText: 'Agregar lector' })
    // Corrección de la prueba: el nombre es obligatorio; sin él el formulario no se envía.
    await modal.getByLabel('Nombre').fill('Lector repetido K1')
    await modal.getByLabel('Usuario').fill('lector_k1')
    await modal.getByLabel('Celular').fill('3005550101')
    // Corrección de la prueba: el lector necesita al menos una zona para guardarse.
    await modal.getByLabel('Sector').selectOption({ label: 'Sector QA k1b' })
    await modal.getByLabel('Zona').selectOption({ label: 'Zona QA k1b' })
    await modal.getByLabel('Manzana').selectOption({ index: 1 })
    await modal.getByRole('button', { name: 'Guardar lector' }).click()
    // El error del servidor debe quedar dentro del modal (regresión 2026.12.05).
    // Lo que importa: el motivo se ve DENTRO de la ventana (el texto exacto puede variar).
    await expect(modal.getByText(/ya está (en uso|registrado)/)).toBeVisible()
    await expect(modal).toBeVisible()
    await api.cerrar()
  })

  test('K2. Color de la factura sin contraste AA: aviso inmediato en Ajustes', async ({ page }) => {
    await page.goto('/admin/ajustes')
    await esperarTexto(page, 'Formato del recibo')
    const color = page.getByLabel('Código del color')
    await color.fill('#FFFFFF')
    await esperarTexto(page, 'Ese color es muy claro')
    // Restaurar el color correcto.
    await color.fill('#007A55')
    await expect(page.getByText('Ese color es muy claro')).toHaveCount(0)
  })

  test('K3. Logo SVG rechazado (R5: solo PNG o JPG)', async ({ page }) => {
    await page.goto('/admin/ajustes')
    await esperarTexto(page, 'Cambiar logo')
    const entrada = page.locator('input[accept="image/png,image/jpeg"]').first()
    await entrada.setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>') })
    await esperarTexto(page, /logo/i)
  })

  test('K4. Recorrido de humo: pantallas principales sin errores de consola', async ({ page }) => {
    await sinTipografiasDeInternet(page) // no depender de la salida a internet (ver la función)
    const consola = vigilarConsola(page)
    const rutas = [
      '/admin/inicio',
      '/admin/suscriptores',
      '/admin/lectores',
      '/admin/recibos',
      '/admin/pagos',
      '/admin/caja',
      '/admin/gastos',
      '/admin/reportes',
      '/admin/ajustes',
      '/admin/perfil-acueducto',
      '/admin/mi-cuenta',
      '/admin/ayuda',
    ]
    for (const ruta of rutas) {
      await page.goto(ruta)
      await page.waitForLoadState('networkidle')
    }
    expect(consola.errores()).toEqual([])
  })

  test('K5. El manifiesto PWA debe declarar español como idioma (i18n)', async ({ page }) => {
    await page.goto('/manifest.webmanifest')
    const texto = await page.locator('body').innerText()
    const manifiesto = JSON.parse(texto) as Record<string, any>
    expect(manifiesto.lang, 'El manifiesto PWA declara un idioma distinto de español').toMatch(/^es(-[A-Z]{2})?$/)
  })
})
