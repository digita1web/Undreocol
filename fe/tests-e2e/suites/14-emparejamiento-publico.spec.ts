import { spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'
import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test'
import { ADMIN_NEW_PASS, nuevaApi } from '../helpers/api'

/**
 * Suite N: emparejamiento con DIRECCIÓN PÚBLICA (Camino B: <acueducto>.undreocol.com con certificado público).
 *
 * Un segundo backend corre en modo público (UNDREOCOL_URL_PUBLICA=https://prueba.undreocol.com) sobre la
 * MISMA base de la suite (así los tokens sirven en los dos). El «celular» navega de verdad a
 * https://prueba.undreocol.com: Playwright intercepta ese nombre y lo sirve con el frontend compilado y ese
 * backend, como haría el túnel. El túnel real de Cloudflare se prueba aparte (scripts/cloudflare/probar_tunel.sh).
 */
const RAIZ = process.env.QA_RAIZ ?? path.resolve(process.cwd(), '..')
const DB = process.env.QA_DB ?? '/tmp/undreocol-qa/qa.sqlite'
const FRONT = process.env.QA_BASE_URL ?? 'http://127.0.0.1:4174'
const PUBLICA = 'https://prueba.undreocol.com'
const PUERTO = 8017
const BACK = `http://127.0.0.1:${PUERTO}`

test.describe.configure({ mode: 'serial' })
let backend: ChildProcess

test.beforeAll(async () => {
  backend = spawn('php', ['-S', `127.0.0.1:${PUERTO}`, '../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php'], {
    cwd: path.join(RAIZ, 'be', 'public'),
    env: { ...process.env, DB_CONNECTION: 'sqlite', DB_DATABASE: DB, BROADCAST_CONNECTION: 'log', LICENCIA_EXIGIR: 'false', LICENCIA_SERVIDOR: '', UNDREOCOL_CA_ARCHIVO: '', UNDREOCOL_URL_PUBLICA: PUBLICA,
      // Caché propia: el límite de intentos que la suite M agota A PROPÓSITO (M14, desde 127.0.0.1) no debe
      // contaminar esta suite. El límite por visitante se prueba en ClientIpFromCloudflareTest.
      CACHE_DRIVER: 'array' },
    stdio: 'ignore',
  })
  for (let i = 0; i < 40; i += 1) {
    try { if ((await fetch(`${BACK}/api/health`)).ok) return } catch { /* aún arrancando */ }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error('El backend en modo público no arrancó')
})
test.afterAll(() => { backend?.kill() })

/** Lo que haría el túnel: el nombre público sirve el frontend y su /api va al backend en modo público. */
async function servirComoTunel(contexto: BrowserContext, registro: string[] = []) {
  await contexto.route(`${PUBLICA}/**`, async (route: Route) => {
    const url = new URL(route.request().url())
    registro.push(url.pathname)
    const destino = url.pathname.startsWith('/api/') ? `${BACK}${url.pathname}${url.search}` : `${FRONT}${url.pathname}${url.search}`
    await route.fulfill({ response: await route.fetch({ url: destino }) })
  })
}

/** Cierra el «celular» sin carreras: la app sigue pidiendo datos mientras se cierra (es lo normal). */
async function cerrar(contexto: BrowserContext) {
  await contexto.unrouteAll({ behavior: 'ignoreErrors' })
  await contexto.close()
}

/** «Celular» con la app nativa simulada: registra cada llamada al plugin de confianza. */
async function celular(browser: import('@playwright/test').Browser, servidorPrevio?: string) {
  const contexto = await browser.newContext({ baseURL: PUBLICA, serviceWorkers: 'block' })
  const registro: string[] = []
  await servirComoTunel(contexto, registro)
  await contexto.addInitScript((previo) => {
    ;(window as any).__llamadas = []
    if (previo && !sessionStorage.getItem('qa-inicio')) { localStorage.setItem('undreocol.servidor.v1', previo); sessionStorage.setItem('qa-inicio', '1') }
    ;(window as any).Capacitor = { isNativePlatform: () => true, Plugins: { Confianza: {
      emparejar: async (o: unknown) => { (window as any).__llamadas.push({ metodo: 'emparejar', datos: o }); return { huella: '' } },
      olvidar: async () => { (window as any).__llamadas.push({ metodo: 'olvidar' }) },
    } } }
  }, servidorPrevio ?? null)
  return { contexto, registro, pagina: await contexto.newPage() }
}

/** Administrador en la dirección PLANA de la suite (http, no es de red local): en modo público igual debe funcionar. */
async function qrDelAdministrador(page: Page, nombreLector: string): Promise<string> {
  // La pantalla del administrador habla con el backend en modo público.
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    await route.fulfill({ response: await route.fetch({ url: `${BACK}${url.pathname}${url.search}` }) })
  })
  await page.goto('/login')
  await page.locator('input[autocomplete=username]').fill('admin')
  await page.locator('#login-password').fill(ADMIN_NEW_PASS)
  await page.locator('form button[type=submit]').click()
  await expect(page).toHaveURL(/\/admin\/inicio/, { timeout: 20_000 })
  await page.goto('/admin/lectores')
  await page.getByPlaceholder(/Buscar lector/).fill(nombreLector)
  await page.getByRole('row').filter({ hasText: nombreLector }).getByRole('button', { name: 'Detalle' }).click()
  await page.getByRole('button', { name: 'Conectar celular (QR)' }).click()
  const modal = page.locator('section[aria-label="Conectar celular"]')
  await expect(modal.getByRole('img', { name: 'Código QR de emparejamiento' })).toBeVisible()
  await modal.locator('summary').click()
  return modal.getByLabel('Texto del código').inputValue()
}

/**
 * Emparejado DE VERDAD. Ojo: en la app la dirección ya es /lector/… aunque NO esté emparejada (la app
 * arranca ahí), así que mirar la URL no prueba nada: se exige que se vaya la pantalla de emparejar y
 * que haya sesión guardada.
 */
async function esperarEmparejado(p: Page) {
  await expect(p.getByRole('heading', { name: 'Conectar este celular' })).toHaveCount(0, { timeout: 20_000 })
  await expect.poll(() => p.evaluate(() => localStorage.getItem('pamsimas.auth.session.v1')), { timeout: 10_000 }).not.toBeNull()
  await expect(p).toHaveURL(/\/lector\//)
}

async function pegarCodigo(pagina: Page, texto: string) {
  await pagina.locator('details').evaluate((d: HTMLDetailsElement) => { d.open = true })
  await pagina.getByPlaceholder('undreocol://emparejar?u=https://…').fill(texto)
  await pagina.getByRole('button', { name: 'Conectar' }).click()
}

test.describe('N. Emparejamiento con dirección pública (undreocol.com)', () => {
  test('N1. El servidor informa el modo público y su dirección normalizada', async ({ request }) => {
    const api = await nuevaApi(); await api.loginAdmin()
    const r = await request.get(`${BACK}/api/admin/emparejamiento`, { headers: { Authorization: `Bearer ${api.token}` } })
    expect(await r.json()).toEqual({ modo: 'publico', url_publica: PUBLICA })
    await api.cerrar()
  })

  test('N2. Administrador: QR sin huella con la dirección pública, aunque abra la pantalla desde una dirección que no es de red local', async ({ page }) => {
    const api = await nuevaApi(); await api.loginAdmin()
    const zonas = await api.crearZonas('n2'); await api.crearLector('n2', zonas.manzanaId)
    const texto = await qrDelAdministrador(page, 'Lector QA n2')
    expect(texto).toMatch(new RegExp(`^undreocol://emparejar\\?u=${encodeURIComponent(PUBLICA)}&c=[A-Z2-7]{20}$`))
    expect(texto, 'en modo público el QR NO lleva huella').not.toContain('&f=')
    const modal = page.locator('section[aria-label="Conectar celular"]')
    await expect(modal.getByText(`Dirección: ${PUBLICA}`)).toBeVisible()
    await expect(modal.getByText(/Huella del certificado/)).toHaveCount(0)
    await expect(modal.getByText(/no con «localhost»/)).toHaveCount(0)
    await expect(modal.getByText(`${PUBLICA}/app.apk`)).toBeVisible()
    await api.cerrar()
  })

  test('N3. Celular: el QR público empareja SIN fijar certificado, suelta cualquier CA previa y todo va a la dirección pública', async ({ page, browser }) => {
    const api = await nuevaApi(); await api.loginAdmin()
    const zonas = await api.crearZonas('n3'); await api.crearLector('n3', zonas.manzanaId)
    const texto = await qrDelAdministrador(page, 'Lector QA n3')
    const { contexto, registro, pagina } = await celular(browser)
    await pagina.goto('/')
    await expect(pagina.getByRole('heading', { name: 'Conectar este celular' })).toBeVisible()
    await pegarCodigo(pagina, texto)
    await esperarEmparejado(pagina)
    expect(await pagina.evaluate(() => localStorage.getItem('undreocol.servidor.v1'))).toBe(PUBLICA)
    const llamadas = await pagina.evaluate(() => (window as any).__llamadas)
    expect(llamadas, 'no se fija ninguna CA; solo se suelta la anterior').toEqual([{ metodo: 'olvidar' }])
    expect(registro).toContain('/api/auth/emparejar')
    // Después de emparejar, la app del lector pide sus datos a la dirección pública.
    await expect.poll(() => registro.filter((r) => r.startsWith('/api/petugas/')).length, {
      timeout: 30_000, message: `peticiones vistas en ${PUBLICA}: ${registro.filter((r) => r.startsWith('/api/')).join(', ')}`,
    }).toBeGreaterThan(0)
    await cerrar(contexto); await api.cerrar()
  })

  test('N4. Celular emparejado antes en RED LOCAL pasa a la dirección pública con «Conectar de nuevo» (sin quedar atado a la CA vieja)', async ({ page, browser }) => {
    const api = await nuevaApi(); await api.loginAdmin()
    const zonas = await api.crearZonas('n4'); await api.crearLector('n4', zonas.manzanaId)
    const texto = await qrDelAdministrador(page, 'Lector QA n4')
    // Celular con un servidor de red local guardado (de antes) y sin sesión: la app muestra el ingreso.
    const { contexto, pagina } = await celular(browser, 'https://192.168.0.200')
    await pagina.goto('/')
    const boton = pagina.getByRole('button', { name: 'Conectar de nuevo con un código QR' })
    await expect(boton).toBeVisible({ timeout: 15_000 })
    await boton.click()
    await expect(pagina.getByRole('heading', { name: 'Conectar este celular' })).toBeVisible({ timeout: 15_000 })
    expect(await pagina.evaluate(() => localStorage.getItem('undreocol.servidor.v1')), 'el servidor viejo se olvidó').toBeNull()
    await pegarCodigo(pagina, texto)
    await esperarEmparejado(pagina)
    expect(await pagina.evaluate(() => localStorage.getItem('undreocol.servidor.v1'))).toBe(PUBLICA)
    expect(await pagina.evaluate(() => (window as any).__llamadas.filter((l: any) => l.metodo === 'emparejar'))).toHaveLength(0)
    await cerrar(contexto); await api.cerrar()
  })

  test('N5. QR públicos alterados se rechazan en pantalla sin tocar la red ni el plugin', async ({ browser }) => {
    const { contexto, registro, pagina } = await celular(browser)
    await pagina.goto('/')
    const antes = registro.length
    const C = 'ABCDEFGHIJKLMNOPQRST'
    const malos = [
      `undreocol://emparejar?u=${encodeURIComponent(PUBLICA)}&f=${'AB'.repeat(32)}&c=${C}`, // pública CON huella
      `undreocol://emparejar?u=${encodeURIComponent('https://prueba.undreocol.com.evil.com')}&c=${C}`,
      `undreocol://emparejar?u=${encodeURIComponent('https://a.b.undreocol.com')}&c=${C}`,
      `undreocol://emparejar?u=${encodeURIComponent('https://prueba.undreocol.com:8443')}&c=${C}`,
      `undreocol://emparejar?u=${encodeURIComponent('https://evil.com')}&c=${C}`,
      `undreocol://emparejar?u=${encodeURIComponent('http://prueba.undreocol.com')}&c=${C}`,
    ]
    for (const malo of malos) {
      await pegarCodigo(pagina, malo)
      await expect(pagina.getByRole('alert'), malo).toContainText('Ese no es un código de UndreoCol')
    }
    expect(registro.slice(antes).filter((r) => r.startsWith('/api/')), 'ninguna llamada a la API').toHaveLength(0)
    expect(await pagina.evaluate(() => (window as any).__llamadas)).toHaveLength(0)
    await cerrar(contexto)
  })

  test('N6. En modo público, un código usado o vencido da el mismo error claro y deja reintentar', async ({ page, browser, request }) => {
    const api = await nuevaApi(); await api.loginAdmin()
    const zonas = await api.crearZonas('n6'); await api.crearLector('n6', zonas.manzanaId)
    const texto = await qrDelAdministrador(page, 'Lector QA n6')
    const codigo = new URL(texto).searchParams.get('c')!
    expect((await request.post(`${BACK}/api/auth/emparejar`, { data: { codigo } })).status()).toBe(200) // se gasta
    const { contexto, pagina } = await celular(browser)
    await pagina.goto('/')
    await pegarCodigo(pagina, texto)
    await expect(pagina.getByRole('alert')).toContainText(/venció o ya se usó/)
    expect(await pagina.evaluate(() => localStorage.getItem('undreocol.servidor.v1'))).toBeNull()
    await expect(pagina.getByRole('heading', { name: 'Conectar este celular' })).toBeVisible()
    await cerrar(contexto); await api.cerrar()
  })
})
