import { expect, test } from '@playwright/test'
import { nuevaApi } from '../helpers/api'

/**
 * Prueba aislada del límite de intentos de ingreso (throttle 10 por minuto).
 * Corre al final (99-*) para no agotar el límite de las demás suites (T15).
 */
test.use({ storageState: { cookies: [], origins: [] } })

test('A7. Límite de intentos de ingreso: tras varios seguidos responde 429', async () => {
  const api = await nuevaApi()
  let vio429 = false
  for (let intento = 1; intento <= 12; intento += 1) {
    const respuesta = await api.pedir('/auth/login', { metodo: 'POST', cuerpo: { login: 'admin', password: `Mala-${intento}` }, sinEsperarLimite: true })
    if (respuesta.status === 429) {
      vio429 = true
      break
    }
    expect([401, 422]).toContain(respuesta.status)
  }
  expect(vio429, 'El límite de intentos no respondió 429 tras 12 intentos seguidos').toBe(true)
  await api.cerrar()
})
