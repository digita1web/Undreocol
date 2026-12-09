import { expect, test } from '@playwright/test'
import { cedulaUnica, nuevaApi, unico } from '../helpers/api'
import { ESTADO_ADMIN, esperarTexto, selectores } from '../helpers/ui'

/**
 * Suite B: suscriptores y zonas (módulo de oficina).
 * Usa la sesión de administrador del global-setup y prepara datos por la API.
 */
test.use({ storageState: ESTADO_ADMIN })

test.describe('B. Suscriptores y zonas', () => {
  test('B1. Crear suscriptor con cédula por la interfaz y encontrarlo por búsqueda', async ({ page }) => {
    const api = await nuevaApi()
    await api.loginAdmin()
    await api.crearZonas('b1')
    const nombre = `Suscriptora B1 ${unico('s')}`
    const cedula = cedulaUnica()

    await page.goto('/admin/suscriptores')
    await page.getByRole('button', { name: /Agregar suscriptor/i }).click()
    const modal = page.locator(selectores.modalCliente)
    await modal.getByPlaceholder('Nombre completo del suscriptor').fill(nombre)
    await modal.getByPlaceholder('Ej.: 1.023.456.789').fill(cedula)
    await modal.getByPlaceholder('Número de casa / referencia').fill('Calle QA 1 # 1-1')
    await modal.getByLabel('Sector').selectOption({ label: `Sector QA ${'b1'}` })
    await modal.getByLabel('Zona').selectOption({ label: `Zona QA ${'b1'}` })
    await modal.getByLabel('Manzana / barrio').selectOption({ index: 1 })
    await modal.getByPlaceholder('Ej.: 7').fill('7')
    await modal.getByRole('button', { name: 'Guardar suscriptor' }).click()
    // Corrección de la prueba: el mensaje real al crear es «Suscriptor agregado.» (App.tsx).
    await esperarTexto(page, 'Suscriptor agregado.')

    // Búsqueda por cédula en la tabla.
    await page.getByPlaceholder('Buscar por código, nombre, dirección o zona...').fill(cedula)
    await esperarTexto(page, nombre)

    // El servidor guardó el código y la cédula.
    const apiLista = await api.ok(`/admin/customers?search=${encodeURIComponent(cedula)}`)
    const creado = (apiLista.data as Record<string, any>[]).find((item) => item.name === nombre)
    expect(creado).toBeTruthy()
    expect(String(creado.customer_code)).toMatch(/^SUS-/)
    expect(String(creado.document_number)).toBe(cedula)
    await api.cerrar()
  })

  test('B2. Cédula obligatoria: sin ella no se guarda el suscriptor nuevo', async ({ page }) => {
    const api = await nuevaApi()
    await api.loginAdmin()
    await api.crearZonas('b2')

    await page.goto('/admin/suscriptores')
    await page.getByRole('button', { name: /Agregar suscriptor/i }).click()
    const modal = page.locator(selectores.modalCliente)
    await modal.getByPlaceholder('Nombre completo del suscriptor').fill(`Sin cedula ${unico('b2')}`)
    // No se llena la cédula; el formulario la exige (required + patrón).
    const cedula = modal.getByPlaceholder('Ej.: 1.023.456.789')
    expect(await cedula.evaluate((campo: HTMLInputElement) => campo.required)).toBe(true)
    await modal.getByRole('button', { name: 'Guardar suscriptor' }).click()
    // Sigue abierto: no guardó.
    await expect(modal).toBeVisible()
    await api.cerrar()
  })

  test('B3. Cédula repetida: se rechaza y dice quién es el dueño', async ({ page }) => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const zonas = await api.crearZonas('b3')
    const cedula = cedulaUnica()
    await api.crearSuscriptor({ name: `Dueña original ${unico('b3')}`, address: 'Calle QA 3', rt_id: zonas.manzanaId, status: 'aktif', document_number: cedula })

    await page.goto('/admin/suscriptores')
    await page.getByRole('button', { name: /Agregar suscriptor/i }).click()
    const modal = page.locator(selectores.modalCliente)
    await modal.getByPlaceholder('Nombre completo del suscriptor').fill(`Duplicada ${unico('b3')}`)
    await modal.getByPlaceholder('Ej.: 1.023.456.789').fill(cedula)
    // Corrección de la prueba: sin zona, la pantalla frena antes de llegar al servidor.
    await modal.getByPlaceholder('Número de casa / referencia').fill('Calle QA b3')
    await modal.getByLabel('Sector').selectOption({ label: 'Sector QA b3' })
    await modal.getByLabel('Zona').selectOption({ label: 'Zona QA b3' })
    await modal.getByLabel('Manzana / barrio').selectOption({ index: 1 })
    await modal.getByRole('button', { name: 'Guardar suscriptor' }).click()
    // El administrador debe VER el motivo donde está trabajando: dentro de la ventana (con la
    // ventana abierta, lo que queda detrás no se puede leer). Misma regla que Lectores (2026.12.05).
    await expect(modal.getByText('Esa cédula ya es de otro suscriptor.'), 'El motivo del rechazo no aparece dentro de la ventana del formulario').toBeVisible()
    await api.cerrar()
  })

  test('B4. Serie de medidor repetida: se rechaza', async ({ page }) => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const zonas = await api.crearZonas('b4')
    const serie = `26${String(Date.now()).slice(-6)}`
    await api.crearSuscriptor({ name: `Serie original ${unico('b4')}`, address: 'Calle QA 4', rt_id: zonas.manzanaId, status: 'aktif', document_number: cedulaUnica(), meter_serial: serie })

    await page.goto('/admin/suscriptores')
    await page.getByRole('button', { name: /Agregar suscriptor/i }).click()
    const modal = page.locator(selectores.modalCliente)
    await modal.getByPlaceholder('Nombre completo del suscriptor').fill(`Serie duplicada ${unico('b4')}`)
    await modal.getByPlaceholder('Ej.: 1.023.456.789').fill(cedulaUnica())
    await modal.getByPlaceholder('Ej.: 26 012680').fill(serie)
    await modal.getByPlaceholder('Número de casa / referencia').fill('Calle QA b4')
    await modal.getByLabel('Sector').selectOption({ label: 'Sector QA b4' })
    await modal.getByLabel('Zona').selectOption({ label: 'Zona QA b4' })
    await modal.getByLabel('Manzana / barrio').selectOption({ index: 1 })
    await modal.getByRole('button', { name: 'Guardar suscriptor' }).click()
    await expect(modal.getByText('Ese medidor ya es de otro suscriptor.'), 'El motivo del rechazo no aparece dentro de la ventana del formulario').toBeVisible()
    await api.cerrar()
  })

  test('B5. Editar un suscriptor: el cambio queda en la tabla', async ({ page }) => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const zonas = await api.crearZonas('b5')
    const original = `Editable ${unico('b5')}`
    const nuevo = `Editada ${unico('b5')}`
    // Corrección de la prueba: la oficina siempre guarda el sector (dusun_id); sin él, el
    // formulario de edición no puede reconstruir sector y zona (ver riesgo R-3 del informe).
    const suscriptor = await api.crearSuscriptor({ name: original, address: 'Calle QA 5', rt_id: zonas.manzanaId, dusun_id: zonas.sectorId, status: 'aktif', document_number: cedulaUnica() })

    await page.goto('/admin/suscriptores')
    await esperarTexto(page, original)
    await page.getByRole('button', { name: `Editar ${original}` }).click()
    const modal = page.locator(selectores.modalCliente)
    await modal.getByPlaceholder('Nombre completo del suscriptor').fill(nuevo)
    await modal.getByRole('button', { name: 'Guardar suscriptor' }).click()
    await esperarTexto(page, 'Datos del suscriptor actualizados')
    await esperarTexto(page, nuevo)

    // Corrección de la prueba: la ruta identifica al suscriptor por su código.
    const detalle = await api.ok(`/admin/customers/${suscriptor.customer_code}`)
    // Corrección de la prueba: el detalle trae el suscriptor dentro de data.customer.
    expect(detalle.data.customer.name).toBe(nuevo)
    await api.cerrar()
  })

  test('B6. Crear una zona nueva desde el formulario de suscriptor y usarla', async ({ page }) => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const sufijo = unico('b6')
    const sector = `Sector nuevo ${sufijo}`
    const zona = `Zona nueva ${sufijo}`
    const manzana = `Manzana nueva ${sufijo}`
    const barrio = `Barrio nuevo ${sufijo}`

    await page.goto('/admin/suscriptores')
    // Crear la zona desde el botón «Zonas» (modal independiente).
    await page.getByRole('button', { name: 'Zonas' }).click()
    const modalZona = page.locator('form.modal').filter({ hasText: 'Guardar zona' })
    await modalZona.getByPlaceholder(/Ejemplo: Limonar/).fill(sector)
    await modalZona.getByPlaceholder('Ejemplo: Zona 1').fill(zona)
    await modalZona.getByPlaceholder('Ejemplo: Manzana 1').fill(manzana)
    await modalZona.getByPlaceholder('Nombre del barrio').fill(barrio)
    await modalZona.getByRole('button', { name: 'Guardar zona' }).click()
    await expect(modalZona).toBeHidden()

    // La zona nueva queda disponible para el formulario de suscriptor.
    await page.getByRole('button', { name: /Agregar suscriptor/i }).click()
    const modal = page.locator(selectores.modalCliente)
    await modal.getByLabel('Sector').selectOption({ label: sector })
    await modal.getByLabel('Zona').selectOption({ label: zona })
    await modal.getByLabel('Manzana / barrio').selectOption({ index: 1 })

    await modal.getByPlaceholder('Nombre completo del suscriptor').fill(`Suscriptor B6 ${sufijo}`)
    // Corrección de la prueba: la dirección es obligatoria.
    await modal.getByPlaceholder('Número de casa / referencia').fill('Calle QA 6')
    await modal.getByPlaceholder('Ej.: 1.023.456.789').fill(cedulaUnica())
    await modal.getByRole('button', { name: 'Guardar suscriptor' }).click()
    await esperarTexto(page, 'Suscriptor agregado.')
    await esperarTexto(page, `Suscriptor B6 ${sufijo}`)

    // La zona quedó en el servidor con su barrio.
    const regiones = await api.ok('/admin/regions')
    const lista = regiones.data as Record<string, any>[]
    expect(lista.some((item) => item.name === manzana && item.kampung === barrio)).toBe(true)
    await api.cerrar()
  })

  test('B7. El detalle del suscriptor muestra cédula, lote y serie del medidor', async ({ page }) => {
    const api = await nuevaApi()
    await api.loginAdmin()
    const zonas = await api.crearZonas('b7')
    const cedula = cedulaUnica()
    const serie = `26${String(Date.now() + 11).slice(-6)}`
    const nombre = `Detalle ${unico('b7')}`
    await api.crearSuscriptor({ name: nombre, address: 'Calle QA 7', rt_id: zonas.manzanaId, status: 'aktif', document_number: cedula, lote: '12', meter_serial: serie })

    await page.goto('/admin/suscriptores')
    await esperarTexto(page, nombre)
    await page.getByRole('button', { name: 'Ver detalle' }).first().click()
    await esperarTexto(page, 'Detalle del suscriptor')
    // Corrección de la prueba: la cédula se muestra con puntos (1.234.567.890) y la serie con
    // su espacio (26 012680), como en el medidor.
    await esperarTexto(page, Number(cedula).toLocaleString('es-CO'))
    await esperarTexto(page, `${serie.slice(0, 2)} ${serie.slice(2)}`)
    await esperarTexto(page, '12')
    await api.cerrar()
  })
})
