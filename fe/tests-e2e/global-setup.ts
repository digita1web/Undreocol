import { existsSync, mkdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium, type FullConfig } from '@playwright/test'
import { ADMIN_NEW_PASS, ADMIN_TEMP_PASS } from './helpers/api'
import { ESTADO_ADMIN } from './helpers/ui'

/**
 * Preparación global: entra con la contraseña temporal de la instalación
 * limpia, completa el cambio obligatorio de contraseña y guarda la sesión
 * para que las suites de administrador no repitan ese paso en cada prueba.
 */
export default async function globalSetup(_config: FullConfig): Promise<void> {
  const baseURL = process.env.QA_BASE_URL ?? 'http://127.0.0.1:4173'
  const proxyEntorno = process.env.https_proxy ?? process.env.HTTPS_PROXY ?? process.env.http_proxy ?? process.env.HTTP_PROXY ?? ''

  // Mismo binario que el playwright.config.ts: el esperado o el de la caché (T25).
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? path.join(os.homedir(), '.cache', 'ms-playwright')
  const ejecutables = [
    process.env.QA_CHROME_BIN,
    path.join(cache, 'chromium-1255', 'chrome-linux64', 'chrome'),
    path.join(cache, 'chromium-1243', 'chrome-linux64', 'chrome'),
  ].filter((ruta): ruta is string => Boolean(ruta))
  const ejecutable = ejecutables.find((ruta) => existsSync(ruta))

  mkdirSync(path.dirname(ESTADO_ADMIN), { recursive: true })

  const navegador = await chromium.launch({
    args: ['--no-sandbox'],
    ...(ejecutable ? { executablePath: ejecutable } : {}),
    ...(proxyEntorno ? { proxy: { server: proxyEntorno, bypass: 'localhost,127.0.0.1' } } : {}),
  })
  const contexto = await navegador.newContext({ serviceWorkers: 'block' })
  const pagina = await contexto.newPage()

  try {
    await pagina.goto(`${baseURL}/login`)
    await pagina.locator('input[autocomplete=username]').fill('admin')
    await pagina.locator('#login-password').fill(ADMIN_TEMP_PASS)
    await pagina.locator('form button[type=submit]').click()

    // En la primera corrida entra con la contraseña temporal; en corridas
    // repetidas (misma base) la contraseña ya se cambió y toca usar la nueva.
    const cambio = pagina.getByText('Cambie su contraseña', { exact: false })
    const panelListo = pagina.getByText('Inicio', { exact: true }).first()
    const entroConTemporal = await Promise.race([
      cambio.waitFor({ state: 'visible', timeout: 10_000 }).then(() => 'cambio' as const),
      panelListo.waitFor({ state: 'visible', timeout: 10_000 }).then(() => 'panel' as const),
      pagina.getByText('Usuario/correo o contraseña incorrectos.', { exact: false }).waitFor({ state: 'visible', timeout: 10_000 }).then(() => 'error' as const),
    ]).catch(() => 'indefinido' as const)

    if (entroConTemporal === 'error') {
      await pagina.locator('#login-password').fill(ADMIN_NEW_PASS)
      await pagina.locator('form button[type=submit]').click()
    }

    // Instalación limpia: el administrador debe cambiar la contraseña temporal.
    // Se espera el estado final explícito (HARNESS T13).
    const debeCambiar = await cambio
      .waitFor({ state: 'visible', timeout: entroConTemporal === 'cambio' ? 5_000 : 15_000 })
      .then(() => true)
      .catch(() => false)

    if (debeCambiar) {
      const campos = pagina.locator('input[type=password]')
      await campos.nth(0).fill(ADMIN_TEMP_PASS)
      await campos.nth(1).fill(ADMIN_NEW_PASS)
      await campos.nth(2).fill(ADMIN_NEW_PASS)
      await pagina.getByRole('button', { name: 'Guardar y continuar' }).click()
      // Si el cambio falló, la pantalla de cambio sigue visible: fallar aquí
      // con el mensaje de error en vez de guardar una sesión a medias.
      await cambio.waitFor({ state: 'hidden', timeout: 20_000 }).catch(async () => {
        const texto = (await pagina.locator('body').innerText()).slice(0, 300)
        throw new Error(`El cambio obligatorio de contraseña no se completó: ${texto}`)
      })
    }

    // Estado final: el panel del administrador cargado (la URL ya puede estar
    // en /admin/inicio desde el login; se espera además el contenido).
    await pagina.waitForURL(/\/admin\/inicio/, { timeout: 25_000 })
    await panelListo.waitFor({ state: 'visible', timeout: 20_000 })
    await contexto.storageState({ path: ESTADO_ADMIN })
    console.log(`global-setup: sesión de administrador guardada en ${ESTADO_ADMIN}`)
  } finally {
    await navegador.close()
  }
}
