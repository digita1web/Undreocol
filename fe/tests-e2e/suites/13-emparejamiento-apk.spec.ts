import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { existsSync, renameSync } from 'node:fs'
import path from 'node:path'
import { expect, test, type Browser, type Page } from '@playwright/test'
import sharp from 'sharp'
import { nuevaApi, ADMIN_NEW_PASS } from '../helpers/api'
import { caddyDisponible, HUELLA_APK_FALSO, IP_RED, levantarRedLocal, APK_FALSO, URL_HTTP, URL_HTTPS, type RedLocal } from '../montaje/caddy-red-local'

// @zxing/library es CommonJS: se carga con require para tener sus clases por nombre.
const { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } = createRequire(import.meta.url)('@zxing/library')

/**
 * Suite M: conexión del celular por primera vez (app/APK del lector).
 *
 * Se prueba contra un Caddy REAL con la plantilla de producción y su CA interna, sobre la IP privada
 * de este equipo (HTTPS verdadero, HTTP/2, certificado con IP). El navegador hace de WebView del APK:
 * se le inyecta `window.Capacitor` con el plugin nativo «Confianza» simulado (el plugin de verdad está
 * en Java y se prueba aparte). Lo que se audita aquí es TODO lo demás: QR, código de un solo uso,
 * pantalla de emparejamiento, errores, límites y descargas.
 */
const RAIZ = process.env.QA_RAIZ ?? path.resolve(process.cwd(), '..')
const CA_BACKEND = process.env.QA_CA_ARCHIVO ?? '/tmp/undreocol-qa/UndreoCol-CA.crt'

test.skip(!caddyDisponible(), 'Sin Caddy o sin IP de red local en este equipo')
const PROXY_ENTORNO = process.env.https_proxy ?? process.env.HTTPS_PROXY ?? process.env.http_proxy ?? process.env.HTTP_PROXY ?? ''
// El proxy del equipo es solo para internet: la red local y el propio equipo van directos.
const PROXY = PROXY_ENTORNO ? { server: PROXY_ENTORNO, bypass: `localhost,127.0.0.1,${IP_RED}` } : undefined
test.use({ baseURL: URL_HTTPS, ignoreHTTPSErrors: true, ...(PROXY ? { proxy: PROXY } : {}) })

/** Contexto de «celular»: HTTPS con la CA de prueba, sin service worker y sin proxy hacia la red local. */
function contextoCelular(browser: Browser, base = URL_HTTPS) {
  return browser.newContext({ baseURL: base, ignoreHTTPSErrors: true, serviceWorkers: 'block', ...(PROXY ? { proxy: PROXY } : {}) })
}
test.describe.configure({ mode: 'serial' })

let red: RedLocal

test.beforeAll(async () => {
  test.setTimeout(120_000)
  red = await levantarRedLocal(RAIZ, CA_BACKEND)
})
test.afterAll(() => red?.parar())

/** Entra como administrador (ya con la contraseña cambiada) en ESTE origen HTTPS. */
async function entrarAdmin(page: Page) {
  await page.goto('/login')
  await page.locator('input[autocomplete=username]').fill('admin')
  await page.locator('#login-password').fill(ADMIN_NEW_PASS)
  await page.locator('form button[type=submit]').click()
  await expect(page).toHaveURL(/\/admin\/inicio/, { timeout: 20_000 })
}

/** Decodifica el PNG del QR con la misma librería que usa la app (zxing): prueba de que se puede LEER. */
async function leerQr(png: Buffer): Promise<string> {
  const { data, info } = await sharp(png).flatten({ background: '#ffffff' }).greyscale().raw().toBuffer({ resolveWithObject: true })
  const lum = new Uint8ClampedArray(data)
  const fuente = new RGBLuminanceSource(lum, info.width, info.height)
  return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(fuente))).getText()
}

async function lectorNuevo(sufijo: string) {
  const api = await nuevaApi()
  await api.loginAdmin()
  const zonas = await api.crearZonas(sufijo)
  const lector = await api.crearLector(sufijo, zonas.manzanaId)
  return { api, lector }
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

/** Abre la ficha del lector desde la lista (botón «Detalle» de su fila). */
async function abrirFicha(page: Page, nombreLector: string) {
  await page.goto('/admin/lectores')
  // Con las demás suites ya corridas hay muchos lectores y la lista es paginada: se busca por nombre.
  await page.getByPlaceholder(/Buscar lector/).fill(nombreLector)
  await page.getByRole('row').filter({ hasText: nombreLector }).getByRole('button', { name: 'Detalle' }).click()
  await expect(page.getByRole('button', { name: 'Conectar celular (QR)' })).toBeVisible()
}

test.describe('M. Conexión del celular (APK)', () => {
  test('M1. Descargas por la red local: guía, certificado y APK salen bien y con los tipos correctos', async ({ request }) => {
    const guia = await request.get(`${URL_HTTP}/conectar`)
    expect(guia.status()).toBe(200)
    expect(await guia.text()).toContain('Lo más fácil: la app UndreoCol')

    const datos = await request.get(`${URL_HTTP}/conectar/datos.js`)
    expect(await datos.text()).toContain(`https://${IP_RED}:8443`)

    const apk = await request.get(`${URL_HTTP}/app.apk`)
    expect(apk.status()).toBe(200)
    expect(apk.headers()['content-type']).toContain('application/vnd.android.package-archive')
    expect(apk.headers()['content-disposition']).toContain('UndreoCol-Lector.apk')
    expect((await apk.body()).equals(APK_FALSO)).toBe(true)

    // El certificado también por HTTPS (lo baja el APK al emparejar) y es EL MISMO que por HTTP.
    const caHttps = await request.get(`${URL_HTTPS}/ca.crt`)
    const caHttp = await request.get(`${URL_HTTP}/ca.crt`)
    expect(caHttps.status()).toBe(200)
    expect(caHttps.headers()['content-type']).toContain('x509-ca-cert')
    expect((await caHttps.body()).equals(await caHttp.body())).toBe(true)
    // APK también por HTTPS.
    expect((await (await request.get(`${URL_HTTPS}/app.apk`)).body()).equals(APK_FALSO)).toBe(true)
  })

  test('M2. Seguridad de las descargas: no hay listado de carpetas ni salida de la raíz', async ({ request }) => {
    for (const ruta of ['/app/', '/app/../../etc/passwd', '/ca.crt/../../etc/passwd', '/conectar/../.env']) {
      const r = await request.get(`${URL_HTTP}${ruta}`, { maxRedirects: 0 })
      const texto = await r.text()
      expect(texto, ruta).not.toContain('root:')
      expect(texto, ruta).not.toContain('APP_KEY')
    }
    // HEAD y métodos raros no rompen el servidor.
    expect((await request.fetch(`${URL_HTTP}/app.apk`, { method: 'HEAD' })).status()).toBe(200)
    expect((await request.post(`${URL_HTTP}/app.apk`, { data: 'x' })).status()).toBeLessThan(500)
  })

  test('M3. La huella que da el servidor es la del certificado que sirve Caddy (de punta a punta)', async ({ request }) => {
    const { api, lector } = await lectorNuevo('m3')
    const r = await request.post(`${URL_HTTPS}/api/admin/officers/${lector.id}/pairing-code`, { headers: { Authorization: `Bearer ${api.token}` } })
    expect(r.status()).toBe(200)
    const json = await r.json()
    // Lo que verá la app: baja /ca.crt por HTTPS y calcula SHA-256 del DER.
    const pem = (await (await request.get(`${URL_HTTPS}/ca.crt`)).text())
    const der = Buffer.from(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''), 'base64')
    expect(createHash('sha256').update(der).digest('hex').toUpperCase()).toBe(json.ca_fingerprint)
    expect(json.ca_fingerprint).toBe(red.huellaCa)
    expect(json.code).toMatch(/^[A-Z2-7]{20}$/)
    await api.cerrar()
  })

  test('M4. Sin certificado en el servidor no se emite código (409) y el mensaje es claro', async ({ request }) => {
    const { api, lector } = await lectorNuevo('m4')
    renameSync(CA_BACKEND, `${CA_BACKEND}.oculto`)
    try {
      const r = await request.post(`${URL_HTTPS}/api/admin/officers/${lector.id}/pairing-code`, { headers: { Authorization: `Bearer ${api.token}` } })
      expect(r.status()).toBe(409)
      expect((await r.json()).message).toContain('certificado')
    } finally {
      renameSync(`${CA_BACKEND}.oculto`, CA_BACKEND)
    }
    await api.cerrar()
  })

  test('M5. Administrador: el QR se genera, se puede LEER y lleva exactamente lo que dice el texto de respaldo', async ({ page }) => {
    const { api, lector } = await lectorNuevo('m5')
    await entrarAdmin(page)
    await abrirFicha(page, 'Lector QA m5')
    await page.getByRole('button', { name: 'Conectar celular (QR)' }).click()
    const modal = page.locator('section[aria-label="Conectar celular"]')
    const imagen = modal.getByRole('img', { name: 'Código QR de emparejamiento' })
    await expect(imagen).toBeVisible()
    await expect(modal.getByText(/Vale \d+:\d\d más/)).toBeVisible()
    await expect(modal.getByText(/Huella del certificado: [0-9A-F]{8}…[0-9A-F]{8}/)).toBeVisible()

    await modal.locator('summary').click()
    const texto = await modal.getByLabel('Texto del código').inputValue()
    expect(texto).toMatch(new RegExp(`^undreocol://emparejar\\?u=${encodeURIComponent(URL_HTTPS)}&f=${red.huellaCa}&c=[A-Z2-7]{20}$`))
    expect(texto).not.toMatch(/pass|contras/i) // el QR no lleva contraseñas

    // El QR de pantalla decodifica a ese mismo texto.
    const png = await imagen.screenshot()
    expect(await leerQr(png)).toBe(texto)
    // La guía de instalación de la app aparece con la dirección correcta.
    await expect(modal.getByText(`http://${IP_RED}/app.apk`)).toBeVisible()
    void lector; await api.cerrar()
  })

  test('M6. Generar otro código anula el anterior (el viejo ya no entra)', async ({ page, request }) => {
    const { api } = await lectorNuevo('m6')
    await entrarAdmin(page)
    await abrirFicha(page, 'Lector QA m6')
    await page.getByRole('button', { name: 'Conectar celular (QR)' }).click()
    const modal = page.locator('section[aria-label="Conectar celular"]')
    await modal.locator('summary').click()
    const primero = await modal.getByLabel('Texto del código').inputValue()
    await modal.getByRole('button', { name: 'Generar otro código' }).click()
    await expect(async () => { expect(await modal.getByLabel('Texto del código').inputValue()).not.toBe(primero) }).toPass()
    const codigoViejo = new URL(primero).searchParams.get('c')!
    const r = await request.post(`${URL_HTTPS}/api/auth/emparejar`, { data: { codigo: codigoViejo } })
    expect(r.status()).toBe(422)
    await api.cerrar()
  })

  test('M7. Con «localhost» o http el modal NO emite código y avisa por qué', async ({ browser }) => {
    const { api } = await lectorNuevo('m7')
    // Origen http de la suite (127.0.0.1:4174): no es una dirección de red local con HTTPS.
    const contexto = await contextoCelular(browser, process.env.QA_BASE_URL ?? 'http://127.0.0.1:4174')
    const page = await contexto.newPage()
    const pedidos: string[] = []
    page.on('request', (rq) => { if (rq.url().includes('pairing-code')) pedidos.push(rq.url()) })
    await page.goto('/login')
    await page.locator('input[autocomplete=username]').fill('admin')
    await page.locator('#login-password').fill(ADMIN_NEW_PASS)
    await page.locator('form button[type=submit]').click()
    await expect(page).toHaveURL(/\/admin\/inicio/)
    await abrirFicha(page, 'Lector QA m7')
    await page.getByRole('button', { name: 'Conectar celular (QR)' }).click()
    await expect(page.getByText(/no con «localhost»/)).toBeVisible()
    await page.waitForTimeout(800)
    expect(pedidos, 'no debe pedir un código que no se podría usar').toHaveLength(0)
    await contexto.close(); await api.cerrar()
  })

  test('M8. APK (simulado): pegar el texto del código empareja, guarda el servidor y entra al lector', async ({ page }) => {
    const { api } = await lectorNuevo('m8')
    // El administrador (otra pestaña) genera el código.
    const admin = page
    await entrarAdmin(admin)
    await abrirFicha(admin, 'Lector QA m8')
    await admin.getByRole('button', { name: 'Conectar celular (QR)' }).click()
    const modal = admin.locator('section[aria-label="Conectar celular"]')
    await modal.locator('summary').click()
    const texto = await modal.getByLabel('Texto del código').inputValue()
    // Sesión del administrador fuera del «celular»: el celular no comparte almacenamiento con ella.
    const celular = await contextoCelular(page.context().browser()!)
    await celular.addInitScript((huellaEsperada) => {
      ;(window as any).__llamadas = []
      ;(window as any).Capacitor = {
        isNativePlatform: () => true,
        Plugins: { Confianza: {
          emparejar: async (o: unknown) => { (window as any).__llamadas.push({ metodo: 'emparejar', datos: o }); return { huella: huellaEsperada } },
          olvidar: async () => { (window as any).__llamadas.push({ metodo: 'olvidar' }) },
        } },
      }
    }, red.huellaCa)
    const tel = await celular.newPage()
    await tel.goto('/')
    // Sin servidor guardado: solo se ve el emparejamiento (no el login ni el sitio público).
    await expect(tel.getByRole('heading', { name: 'Conectar este celular' })).toBeVisible()
    await expect(tel.getByText('Ingresar al sistema')).toHaveCount(0)
    await tel.locator('details').evaluate((d: HTMLDetailsElement) => { d.open = true }) // abierto, haya o no fallado ya la cámara
    await tel.getByPlaceholder('undreocol://emparejar?u=https://…').fill(texto)
    await tel.getByRole('button', { name: 'Conectar' }).click()
    await esperarEmparejado(tel)

    const guardado = await tel.evaluate(() => window.localStorage.getItem('undreocol.servidor.v1'))
    expect(guardado).toBe(URL_HTTPS)
    const registro = await tel.evaluate(() => (window as any).__llamadas)
    expect(registro).toEqual([{ metodo: 'emparejar', datos: { huella: red.huellaCa, url: URL_HTTPS } }])
    // Reabrir la app: ya no pide emparejar y sigue en el lector.
    await tel.goto('/')
    await expect(tel).toHaveURL(/\/lector\//)
    await expect(tel.getByRole('heading', { name: 'Conectar este celular' })).toHaveCount(0)
    await celular.close(); await api.cerrar()
  })

  test('M9. Código usado: error claro, el servidor se olvida y el certificado guardado se borra', async ({ browser, request }) => {
    const { api, lector } = await lectorNuevo('m9')
    const r = await request.post(`${URL_HTTPS}/api/admin/officers/${lector.id}/pairing-code`, { headers: { Authorization: `Bearer ${api.token}` } })
    const j = await r.json()
    const texto = `undreocol://emparejar?u=${encodeURIComponent(URL_HTTPS)}&f=${j.ca_fingerprint}&c=${j.code}`
    expect((await request.post(`${URL_HTTPS}/api/auth/emparejar`, { data: { codigo: j.code } })).status()).toBe(200) // gasta el código

    const celular = await contextoCelular(browser)
    await celular.addInitScript((h) => {
      ;(window as any).__llamadas = []
      ;(window as any).Capacitor = { isNativePlatform: () => true, Plugins: { Confianza: {
        emparejar: async () => ({ huella: h }), olvidar: async () => { (window as any).__llamadas.push('olvidar') } } } }
    }, j.ca_fingerprint)
    const tel = await celular.newPage()
    await tel.goto('/')
    await tel.locator('details').evaluate((d: HTMLDetailsElement) => { d.open = true }) // abierto, haya o no fallado ya la cámara
    await tel.getByPlaceholder('undreocol://emparejar?u=https://…').fill(texto)
    await tel.getByRole('button', { name: 'Conectar' }).click()
    await expect(tel.getByRole('alert')).toContainText(/venció o ya se usó/)
    expect(await tel.evaluate(() => window.localStorage.getItem('undreocol.servidor.v1'))).toBeNull()
    expect(await tel.evaluate(() => (window as any).__llamadas)).toContain('olvidar')
    await expect(tel.getByRole('heading', { name: 'Conectar este celular' })).toBeVisible() // puede reintentar
    await celular.close(); await api.cerrar()
  })

  test('M10. Huella que no coincide (certificado cambiado/falso): NO se conecta y el código NO se gasta', async ({ browser, request }) => {
    const { api, lector } = await lectorNuevo('m10')
    const r = await request.post(`${URL_HTTPS}/api/admin/officers/${lector.id}/pairing-code`, { headers: { Authorization: `Bearer ${api.token}` } })
    const j = await r.json()
    const texto = `undreocol://emparejar?u=${encodeURIComponent(URL_HTTPS)}&f=${j.ca_fingerprint}&c=${j.code}`
    const celular = await contextoCelular(browser)
    // El plugin nativo rechaza: simula que el certificado del PC no es el del QR.
    await celular.addInitScript(() => {
      ;(window as any).Capacitor = { isNativePlatform: () => true, Plugins: { Confianza: {
        emparejar: async () => { throw new Error('El certificado del PC no coincide con el del código. No se conectó: pídale al administrador un código nuevo.') },
        olvidar: async () => undefined } } }
    })
    const tel = await celular.newPage()
    const pedidosApi: string[] = []
    tel.on('request', (rq) => { if (rq.url().includes('/api/')) pedidosApi.push(rq.url()) })
    await tel.goto('/')
    await tel.locator('details').evaluate((d: HTMLDetailsElement) => { d.open = true }) // abierto, haya o no fallado ya la cámara
    await tel.getByPlaceholder('undreocol://emparejar?u=https://…').fill(texto)
    await tel.getByRole('button', { name: 'Conectar' }).click()
    await expect(tel.getByRole('alert')).toContainText('no coincide')
    expect(pedidosApi.filter((u) => u.includes('emparejar')), 'no debe canjear el código si el certificado no coincide').toHaveLength(0)
    expect(await tel.evaluate(() => window.localStorage.getItem('undreocol.servidor.v1'))).toBeNull()
    expect(await tel.evaluate(() => window.localStorage.getItem('pamsimas.auth.session.v1'))).toBeNull()
    // El código sigue valiendo: se puede usar bien después.
    expect((await request.post(`${URL_HTTPS}/api/auth/emparejar`, { data: { codigo: j.code } })).status()).toBe(200)
    await celular.close(); await api.cerrar()
  })

  test('M11. Textos que NO son un código de UndreoCol se rechazan sin tocar la red ni el plugin', async ({ browser }) => {
    const celular = await contextoCelular(browser)
    await celular.addInitScript(() => {
      ;(window as any).__llamadas = []
      ;(window as any).Capacitor = { isNativePlatform: () => true, Plugins: { Confianza: {
        emparejar: async (o: unknown) => { (window as any).__llamadas.push(o); return { huella: '' } }, olvidar: async () => undefined } } }
    })
    const tel = await celular.newPage()
    const pedidos: string[] = []
    tel.on('request', (rq) => { if (rq.url().includes('/api/')) pedidos.push(rq.url()) })
    await tel.goto('/')
    await tel.locator('details').evaluate((d: HTMLDetailsElement) => { d.open = true }) // abierto, haya o no fallado ya la cámara
    const F = 'AB'.repeat(32), C = 'ABCDEFGHIJKLMNOPQRST'
    const malos = [
      'hola', 'https://192.168.0.5/', `undreocol://emparejar?u=${encodeURIComponent('https://evil.example.com')}&f=${F}&c=${C}`,
      `undreocol://emparejar?u=${encodeURIComponent('https://8.8.8.8')}&f=${F}&c=${C}`,
      `undreocol://emparejar?u=${encodeURIComponent('http://192.168.0.5')}&f=${F}&c=${C}`,
      `undreocol://emparejar?u=${encodeURIComponent('https://user:pw@192.168.0.5')}&f=${F}&c=${C}`,
      `undreocol://emparejar?u=${encodeURIComponent('https://192.168.0.5')}&f=${F.slice(2)}&c=${C}`,
      `undreocol://emparejar?u=${encodeURIComponent('https://192.168.0.5')}&f=${F}&c=CORTO`,
    ]
    for (const malo of malos) {
      await tel.getByPlaceholder('undreocol://emparejar?u=https://…').fill(malo)
      await tel.getByRole('button', { name: 'Conectar' }).click()
      await expect(tel.getByRole('alert'), malo).toContainText('Ese no es un código de UndreoCol')
    }
    expect(pedidos).toHaveLength(0)
    expect(await tel.evaluate(() => (window as any).__llamadas)).toHaveLength(0)
    await celular.close()
  })

  test('M12. El navegador normal (PWA) no cambia: sin Capacitor no hay pantalla de emparejar ni servidor guardado', async ({ page }) => {
    await page.goto('/login')
    await expect(page.getByText('Ingresar al sistema')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Conectar este celular' })).toHaveCount(0)
    await expect(page.getByText('Conectar de nuevo con un código QR')).toHaveCount(0)
    expect(await page.evaluate(() => window.localStorage.getItem('undreocol.servidor.v1'))).toBeNull()
  })

  test('M13. Guía del celular: el botón de la app apunta al APK y la comprobación del certificado es AUTOMÁTICA', async ({ browser }) => {
    // a) Celular que YA confía en el certificado: el ✔ aparece solo, sin tocar «Comprobar».
    const confia = await contextoCelular(browser, URL_HTTP) // ignoreHTTPSErrors = confía
    const pagina = await confia.newPage()
    await pagina.goto(`${URL_HTTP}/conectar`)
    await expect(pagina.getByRole('link', { name: 'Descargar la app (APK)' })).toHaveAttribute('href', '/app.apk')
    await expect(pagina.locator('#estado')).toHaveClass(/ok/, { timeout: 15_000 })
    await expect(pagina.locator('#estado')).toContainText('El certificado quedó instalado')
    await confia.close()

    // b) Celular que NO confía (certificado de la oficina sin instalar): nunca debe marcar ✔ y debe intentarlo solo.
    const noConfia = await browser.newContext({ baseURL: URL_HTTP, ignoreHTTPSErrors: false, serviceWorkers: 'block', ...(PROXY ? { proxy: PROXY } : {}) })
    const otra = await noConfia.newPage()
    const intentos: string[] = []
    otra.on('requestfailed', (rq) => { if (rq.url().includes('/api/health')) intentos.push(rq.url()) })
    await otra.goto(`${URL_HTTP}/conectar`)
    await expect.poll(() => intentos.length, { timeout: 15_000, message: 'debe reintentar la comprobación sola' }).toBeGreaterThanOrEqual(2)
    await expect(otra.locator('#estado')).not.toHaveClass(/ok/)
    // Y el botón manual da el aviso claro.
    await otra.getByRole('button', { name: 'Comprobar que quedó instalado' }).click()
    await expect(otra.locator('#estado')).toContainText('Todavía no', { timeout: 15_000 })
    await noConfia.close()
  })

  test('M14. Límite de intentos: 10 códigos malos por 10 minutos y luego 429 (no se puede adivinar)', async ({ request }) => {
    let ultimo = 0
    for (let i = 0; i < 14; i += 1) {
      ultimo = (await request.post(`${URL_HTTPS}/api/auth/emparejar`, { data: { codigo: 'AAAAAAAAAAAAAAAAAAAA' } })).status()
      if (ultimo === 429) break
    }
    expect(ultimo).toBe(429)
  })

  test('M15. Hoja del QR del administrador: avisa del error de «sin acceso» y ofrece APK y wifi', async ({ page }) => {
    await entrarAdmin(page)
    await page.goto('/admin/conectar-celular')
    await expect(page.getByText('Opción recomendada: la app UndreoCol')).toBeVisible()
    await expect(page.getByText(`http://${IP_RED}/app.apk`).first()).toBeVisible()
    await expect(page.getByText('ERR_ADDRESS_UNREACHABLE')).toBeVisible()
    // La huella del APK que sirve este PC se muestra completa (para compararla con la de la página).
    await expect(page.getByText(HUELLA_APK_FALSO)).toBeVisible()
    // QR del wifi: escribe red y clave y debe decodificar al formato estándar, con caracteres escapados.
    await page.getByLabel('Nombre de la red (SSID)').fill('Acue;ducto:1')
    await page.getByLabel('Contraseña del Wi‑Fi').fill('cla,ve"x\\y')
    const img = page.getByRole('img', { name: 'Código QR para unirse al Wi‑Fi de la oficina' })
    await expect(img).toBeVisible()
    const decodificado = await leerQr(await img.screenshot())
    expect(decodificado).toBe('WIFI:T:WPA;S:Acue\\;ducto\\:1;P:cla\\,ve\\"x\\\\y;H:false;;')
  })

  test('M16. Archivos del servidor al cierre', async () => {
    expect(existsSync(CA_BACKEND)).toBe(true)
  })
})
