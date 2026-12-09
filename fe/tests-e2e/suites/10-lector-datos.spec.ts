import { randomUUID } from 'node:crypto'
import { expect, request as playwrightRequest, test } from '@playwright/test'
import { cedulaUnica, nuevaApi, unico } from '../helpers/api'
import { pngSolido } from '../helpers/ficheros'
import { ESTADO_ADMIN, esperarTexto } from '../helpers/ui'

/**
 * Suite J: datos personales del suscriptor (Ley 1581) y app del lector.
 * La autorización completa con firma ya tiene su e2e propia
 * (scripts/e2e_autorizacion.mjs); aquí se audita el contrato de la API y lo
 * que ve el administrador en la ficha.
 */
test.use({ storageState: ESTADO_ADMIN })

async function prepararLectorYSuscriptor(sufijo: string) {
  const api = await nuevaApi()
  await api.loginAdmin()
  const zonas = await api.crearZonas(sufijo)
  const lector = await api.crearLector(sufijo, zonas.manzanaId)
  const suscriptor = await api.crearSuscriptor({
    name: `Casa J ${sufijo}`,
    address: `Calle QA ${sufijo}`,
    rt_id: zonas.manzanaId,
    status: 'aktif',
    document_number: cedulaUnica(),
  })
  return { api, lector, suscriptor }
}

async function enviarConsentimiento(tokenLector: string, cuerpo: Record<string, unknown>, firma?: Buffer) {
  const contexto = await playwrightRequest.newContext()
  const respuesta = await contexto.post(`${process.env.QA_API_URL ?? 'http://127.0.0.1:8000/api'}/petugas/consents`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${tokenLector}`, 'Idempotency-Key': unico('j') },
    multipart: {
      ...cuerpo,
      ...(firma ? { signature: { name: 'firma.png', mimeType: 'image/png', buffer: firma } } : {}),
    },
  })
  const texto = await respuesta.text()
  let json: Record<string, any> = {}
  try {
    json = texto ? JSON.parse(texto) : {}
  } catch {
    json = { crudo: texto.slice(0, 200) }
  }
  await contexto.dispose()
  return { status: respuesta.status(), json }
}

test.describe('J. Lector y datos personales', () => {
  test('J1. Sin firma no se guarda la autorización', async () => {
    const { api, lector, suscriptor } = await prepararLectorYSuscriptor('j1')
    const respuesta = await enviarConsentimiento(lector.token, {
      client_uuid: randomUUID(),
      customer_id: suscriptor.id,
      method: 'signature',
      phone: '3001234001',
      text_version: 'v1',
    })
    expect(respuesta.status).toBe(422)
    expect(JSON.stringify(respuesta.json)).toContain('firma')
    await api.cerrar()
  })

  test('J2. Celular inválido: no se guarda', async () => {
    const { api, lector, suscriptor } = await prepararLectorYSuscriptor('j2')
    const respuesta = await enviarConsentimiento(lector.token, {
      client_uuid: randomUUID(),
      customer_id: suscriptor.id,
      method: 'verbal',
      witness_name: 'Testigo QA',
      phone: '123456',
      text_version: 'v1',
    })
    expect(respuesta.status).toBe(422)
    expect(JSON.stringify(respuesta.json)).toContain('10 dígitos')
    await api.cerrar()
  })

  test('J3. Autorización con firma válida: el administrador ve el celular en la ficha', async ({ page }) => {
    const { api, lector, suscriptor } = await prepararLectorYSuscriptor('j3')
    const respuesta = await enviarConsentimiento(
      lector.token,
      {
        client_uuid: randomUUID(),
        customer_id: suscriptor.id,
        method: 'signature',
        phone: '300 123 4003',
        text_version: 'v1',
      },
      pngSolido(120, 60),
    )
    expect(respuesta.status).toBe(201)

    await page.goto('/admin/suscriptores')
    await page.getByPlaceholder('Buscar por código, nombre, dirección o zona...').fill(`Casa J j3`)
    await esperarTexto(page, 'Casa J j3')
    await page.getByRole('button', { name: 'Ver detalle' }).first().click()
    await esperarTexto(page, 'Detalle del suscriptor')
    await esperarTexto(page, '3001234003')
    await api.cerrar()
  })

  test('J4. Retirar la autorización borra celular y correo', async () => {
    const { api, lector, suscriptor } = await prepararLectorYSuscriptor('j4')
    const respuesta = await enviarConsentimiento(
      lector.token,
      {
        client_uuid: randomUUID(),
        customer_id: suscriptor.id,
        method: 'signature',
        phone: '3001234004',
        email: 'casa@correo.local',
        text_version: 'v1',
      },
      pngSolido(120, 60),
    )
    expect(respuesta.status).toBe(201)

    // Corrección de la prueba: la ruta identifica al suscriptor por su código (getRouteKeyName).
    await api.retirarConsentimiento(suscriptor.customer_code as string)
    const detalle = await api.ok(`/admin/customers/${suscriptor.customer_code}`)
    const cliente = detalle.data.customer as Record<string, any>
    expect(cliente.contact_phone ?? null).toBeNull()
    expect(cliente.contact_email ?? null).toBeNull()
    await api.cerrar()
  })

  test('J5. Sin autorización vigente no se puede registrar el envío del recibo', async () => {
    const { api, lector, suscriptor } = await prepararLectorYSuscriptor('j5')
    // Primero hay factura del periodo (sin autorización de datos).
    const ajustes = await api.ok('/admin/settings')
    const periodo = ajustes.data.settings.billing_period as { month: number; year: number }
    await api.registrarLectura(lector.token, { customer_id: suscriptor.id, previous_meter: 100, current_meter: 112, period_month: periodo.month, period_year: periodo.year })
    const adminToken = api.token
    api.token = lector.token
    const intento = await api.pedir('/petugas/receipt-shares', {
      metodo: 'POST',
      cuerpo: { client_uuid: randomUUID(), customer_id: suscriptor.id, channel: 'whatsapp', period: `${periodo.year}-${String(periodo.month).padStart(2, '0')}` },
    })
    api.token = adminToken
    expect(intento.status).toBe(422)
    expect(JSON.stringify(intento.json)).toContain('autoriz')
    await api.cerrar()
  })
})
