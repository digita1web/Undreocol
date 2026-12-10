import path from 'node:path'
import { expect, type Page } from '@playwright/test'
import { ADMIN_NEW_PASS, LECTOR_NEW_PASS } from './api'

/** Sesión de administrador que deja el global-setup (cambio obligatorio ya hecho). */
export const ESTADO_ADMIN = path.resolve(process.cwd(), 'tests-e2e/.state/admin.json')

/** Selectores estables usados por las suites. */
export const selectores = {
  loginUsuario: 'input[autocomplete=username]',
  loginContrasena: '#login-password',
  loginEnviar: 'form button[type=submit]',
  cambioContrasena: 'input[type=password]',
  modalPago: 'form.payment-modal',
  tarjetaMedio: 'form.payment-modal .method-card',
  modalCliente: 'form.customer-modal',
  modalCompacta: 'form.compact-modal',
}

export async function irA(page: Page, ruta: string): Promise<void> {
  await page.goto(ruta)
}

/** Entra como administrador con la contraseña ya cambiada por el global-setup. */
export async function iniciarSesionAdmin(page: Page): Promise<void> {
  await page.goto('/login')
  await page.locator(selectores.loginUsuario).fill('admin')
  await page.locator(selectores.loginContrasena).fill(ADMIN_NEW_PASS)
  await page.locator(selectores.loginEnviar).click()
  await expect(page).toHaveURL(/\/admin\/inicio/, { timeout: 20_000 })
}

/** Entra como lector; si está en la pantalla de cambio obligatorio, la completa. */
export async function iniciarSesionLector(page: Page, usuario: string, contrasenaTemporal: string): Promise<void> {
  await page.goto('/login')
  await page.locator(selectores.loginUsuario).fill(usuario)
  await page.locator(selectores.loginContrasena).fill(contrasenaTemporal)
  await page.locator(selectores.loginEnviar).click()
  const cambio = page.getByText('Cambie su contraseña', { exact: false })
  try {
    await expect(cambio).toBeVisible({ timeout: 5_000 })
  } catch {
    // Ya tenía la contraseña cambiada: debe haber entrado directo.
  }
  if (await cambio.isVisible().catch(() => false)) {
    const campos = page.locator(selectores.cambioContrasena)
    await campos.nth(0).fill(contrasenaTemporal)
    await campos.nth(1).fill(LECTOR_NEW_PASS)
    await campos.nth(2).fill(LECTOR_NEW_PASS)
    await page.getByRole('button', { name: 'Guardar y continuar' }).click()
  }
  await expect(page).toHaveURL(/\/lector\//, { timeout: 20_000 })
}

/** Espera un texto visible en la página y falla con el texto del cuerpo si no aparece. */
export async function esperarTexto(page: Page, texto: string | RegExp, tiempo = 10_000): Promise<void> {
  await expect(page.getByText(texto).first(), `Texto esperado: «${texto}»`).toBeVisible({ timeout: tiempo })
}

/** Texto completo visible de la página (para diagnósticos). */
export async function textoPagina(page: Page): Promise<string> {
  return (await page.locator('body').innerText()).slice(0, 2_000)
}

/**
 * Errores de consola y excepciones capturados durante la prueba.
 * Útil para detectar regresiones silenciosas (HARNESS T6/T7).
 */
/**
 * Las tipografías de Google se piden por internet. En este equipo la salida es intermitente: una vez
 * tardaron ~90 s y K4 se quedó esperando «networkidle» (2026-12-09). Se responden con una hoja VACÍA
 * (no se cortan: un corte dejaría un error de consola) y la app usa su tipografía de respaldo. Así la
 * prueba no depende de internet y sigue viendo cualquier error real de consola.
 */
export async function sinTipografiasDeInternet(page: Page): Promise<void> {
  await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (ruta) =>
    ruta.fulfill({ status: 200, contentType: ruta.request().url().includes('googleapis') ? 'text/css' : 'font/woff2', body: '' }))
}

export function vigilarConsola(page: Page): { errores: () => string[] } {
  const errores: string[] = []
  page.on('console', (mensaje) => {
    if (mensaje.type() === 'error') errores.push(mensaje.text())
  })
  page.on('pageerror', (error) => errores.push(error.message))
  return { errores: () => [...errores] }
}
