import { expect, test } from '@playwright/test'
import { nuevaApi } from '../helpers/api'
import { esperarTexto, selectores } from '../helpers/ui'

/**
 * Suite A: autenticación y permisos.
 * Corre sin sesión previa (contextos limpios) para probar los flujos reales
 * de entrada. La suite de administrador usa la sesión del global-setup.
 */
test.use({ storageState: { cookies: [], origins: [] } })

test.describe('A. Autenticación y permisos', () => {
  test('A1. Contraseña incorrecta: error claro y se queda en el ingreso', async ({ page }) => {
    await page.goto('/login')
    await page.locator(selectores.loginUsuario).fill('admin')
    await page.locator(selectores.loginContrasena).fill('Contrasena-Mala-1')
    await page.locator(selectores.loginEnviar).click()
    await esperarTexto(page, 'Usuario/correo o contraseña incorrectos.')
    expect(new URL(page.url()).pathname).toBe('/login')
  })

  test('A2. Lector con contraseña temporal: cambio obligatorio, política de contraseña y entrada', async ({ page }) => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const zonas = await api.crearZonas('a2')
    const creado = await api.ok('/admin/officers', {
      metodo: 'POST',
      cuerpo: { name: 'Lector A2 QA', phone: '3005550001', username: 'lector_a2_qa', status: 'aktif', region_ids: [zonas.manzanaId] },
    })
    const temporal = creado.temporary_password as string
    expect(temporal).toBeTruthy()

    await page.goto('/login')
    await page.locator(selectores.loginUsuario).fill('lector_a2_qa')
    await page.locator(selectores.loginContrasena).fill(temporal)
    await page.locator(selectores.loginEnviar).click()

    // El servidor responde 423 y la app muestra solo la pantalla de cambio.
    await esperarTexto(page, 'Cambie su contraseña')

    // Política local: sin letras y números no pasa.
    const campos = page.locator(selectores.cambioContrasena)
    await campos.nth(0).fill(temporal)
    await campos.nth(1).fill('sololetras')
    await campos.nth(2).fill('sololetras')
    await page.getByRole('button', { name: 'Guardar y continuar' }).click()
    await esperarTexto(page, 'Use letras y números.')

    // Contraseña válida: entra al panel del lector.
    await campos.nth(1).fill('Lector-QA-2026')
    await campos.nth(2).fill('Lector-QA-2026')
    await page.getByRole('button', { name: 'Guardar y continuar' }).click()
    await expect(page).toHaveURL(/\/lector\//, { timeout: 20_000 })
    await esperarTexto(page, 'Suscriptores')
    await api.cerrar()
  })

  test('A3. Un lector no puede abrir pantallas del administrador (y viceversa)', async ({ page }) => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const zonas = await api.crearZonas('a3')
    await api.crearLector('a3', zonas.manzanaId)

    // Lector → pantalla de administrador: acceso denegado.
    await page.goto('/login')
    await page.locator(selectores.loginUsuario).fill('lector_a3')
    await page.locator(selectores.loginContrasena).fill('Lector-QA-2026')
    await page.locator(selectores.loginEnviar).click()
    await expect(page).toHaveURL(/\/lector\//, { timeout: 20_000 })
    await page.goto('/admin/inicio')
    await esperarTexto(page, 'Acceso no disponible')

    // Administrador → pantalla del lector: acceso denegado.
    await page.goto('/login')
    await page.locator(selectores.loginUsuario).fill('admin')
    await page.locator(selectores.loginContrasena).fill('Admin-QA-2026')
    await page.locator(selectores.loginEnviar).click()
    await expect(page).toHaveURL(/\/admin\/inicio/, { timeout: 20_000 })
    await page.goto('/lector/inicio')
    await esperarTexto(page, 'Acceso no disponible')
    await api.cerrar()
  })

  test('A4. Cerrar sesión vuelve a la pantalla de ingreso', async ({ page }) => {
    await page.goto('/login')
    await page.locator(selectores.loginUsuario).fill('admin')
    await page.locator(selectores.loginContrasena).fill('Admin-QA-2026')
    await page.locator(selectores.loginEnviar).click()
    await expect(page).toHaveURL(/\/admin\/inicio/, { timeout: 20_000 })
    await page.getByRole('button', { name: 'Cerrar sesión' }).click()
    await esperarTexto(page, 'Ingresar al sistema')
    expect(new URL(page.url()).pathname).toBe('/login')
  })

  test('A5. El celular del lector NO sirve como contraseña (R8)', async () => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const zonas = await api.crearZonas('a5')
    await api.ok('/admin/officers', {
      metodo: 'POST',
      cuerpo: { name: 'Lector A5 QA', phone: '3005550005', username: 'lector_a5_qa', status: 'aktif', region_ids: [zonas.manzanaId] },
    })
    const intento = await api.pedir('/auth/login', { metodo: 'POST', cuerpo: { login: 'lector_a5_qa', password: '3005550005' } })
    expect(intento.status).toBe(422)
    await api.cerrar()
  })

  test('A6. «¿Olvidó su contraseña?» sin servidor de licencias: mensaje claro, sin error 500', async ({ page }) => {
    await page.goto('/login')
    await page.getByRole('button', { name: '¿Olvidó su contraseña?' }).click()
    await esperarTexto(page, 'Recuperar contraseña')
    const modal = page.locator('form').filter({ hasText: 'Recuperar acceso' })
    await modal.locator('input[type=email]').fill('acueducto@prueba.local')
    await modal.locator('input[autocomplete=one-time-code]').fill('xxxx-xxxx-xxxx')
    await modal.getByRole('button', { name: 'Recuperar acceso' }).click()
    await esperarTexto(page, 'no está conectado al servidor de licencias')
  })
})
