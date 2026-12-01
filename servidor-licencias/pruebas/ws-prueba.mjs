// Cliente de prueba del WebSocket del panel: uso  node ws-prueba.mjs <url-ws> <cookie> <origen|-> <segundos> <archivo-de-salida>
// Guarda en el archivo cada mensaje recibido (una línea de JSON) y el código de cierre.
import { appendFileSync, writeFileSync } from 'node:fs'
const [, , url, cookie, origen, segundos, salida] = process.argv
writeFileSync(salida, '')
const cabeceras = { cookie }
if (origen !== '-') cabeceras.origin = origen
const ws = new WebSocket(url, { headers: cabeceras })
ws.onopen = () => appendFileSync(salida, JSON.stringify({ abierto: true }) + '\n')
ws.onmessage = (ev) => appendFileSync(salida, String(ev.data) + '\n')
ws.onerror = () => appendFileSync(salida, JSON.stringify({ error: true }) + '\n')
ws.onclose = (ev) => appendFileSync(salida, JSON.stringify({ cerrado: ev.code }) + '\n')
setTimeout(() => { try { ws.close() } catch {} setTimeout(() => process.exit(0), 300) }, Number(segundos) * 1000)
