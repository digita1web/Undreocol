import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { defineConfig } from '@playwright/test'

/**
 * Auditoría QA de UndreoCol (Playwright + TypeScript).
 *
 * Requiere el entorno de HARNESS §3 ya levantado:
 *   - Backend  : php -S 127.0.0.1:8000 desde be/public (base limpia, LICENCIA_EXIGIR=false)
 *   - Frontend : npm run build && vite preview --port 4173
 *
 * Variables opcionales:
 *   QA_BASE_URL   (por defecto http://127.0.0.1:4173)
 *   QA_API_URL    (por defecto http://127.0.0.1:8000/api)
 *   QA_ADMIN_PASS (contraseña temporal del administrador; por defecto Prueba-2026)
 */
const proxyEntorno = process.env.https_proxy ?? process.env.HTTPS_PROXY ?? process.env.http_proxy ?? process.env.HTTP_PROXY ?? ''

/**
 * Binario de Chromium. Se prefiere el de la revisión que pide esta versión de
 * Playwright; si no está (la descarga puede fallar por el proxy, T25), se usa
 * el Chromium que ya estaba en la caché (chrome 1243) que usan los scripts e2e.
 */
function chromiumEjecutable(): string | undefined {
  if (process.env.QA_CHROME_BIN) return process.env.QA_CHROME_BIN
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? path.join(os.homedir(), '.cache', 'ms-playwright')
  const esperado = path.join(cache, 'chromium-1255', 'chrome-linux64', 'chrome')
  if (existsSync(esperado)) return esperado
  const alterno = path.join(cache, 'chromium-1243', 'chrome-linux64', 'chrome')
  return existsSync(alterno) ? alterno : undefined
}

export default defineConfig({
  testDir: './tests-e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  outputDir: './tests-e2e/artefactos',
  reporter: [
    ['list'],
    ['html', { outputFolder: './tests-e2e/reportes/html', open: 'never' }],
    ['json', { outputFile: './tests-e2e/reportes/resultados.json' }],
  ],
  globalSetup: './tests-e2e/global-setup.ts',
  use: {
    baseURL: process.env.QA_BASE_URL ?? 'http://127.0.0.1:4173',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'off',
    // El service worker se bloquea para que la cola de IndexedDB y las cachés
    // de una prueba no interfieran con la siguiente (determinismo).
    serviceWorkers: 'block',
    launchOptions: {
      args: ['--no-sandbox'],
      ...(chromiumEjecutable() ? { executablePath: chromiumEjecutable() } : {}),
    },
    // T25: en este equipo hay un proxy de salida. Se usa solo para internet y
    // se evita para 127.0.0.1/localhost (la app y la API corren localmente).
    ...(proxyEntorno
      ? {
          proxy: {
            server: proxyEntorno,
            bypass: 'localhost,127.0.0.1',
          },
        }
      : {}),
  },
})
