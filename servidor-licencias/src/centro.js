// «Centro de control» en vivo del panel: un único Durable Object (con SQLite, gratis).
//
// Recibe el latido de cada PC (POST /latido), guarda el último estado en MEMORIA y lo reparte por
// WebSocket a los paneles abiertos. Así el panel se actualiza solo y la base D1 casi no se escribe
// (el Worker solo escribe en D1 cuando el estado cambió o cada 6 horas: ver «persistir»).
//
// Ahorro del plan gratis:
//  - WebSocket «hibernable»: sin paneles abiertos y sin latidos, el objeto duerme y no cuesta nada.
//  - El «ping» de los navegadores se responde sin despertar el objeto (setWebSocketAutoResponse).
//  - El estado se guarda en el disco del objeto como mucho cada 5 minutos (una sola escritura).
import { DurableObject } from 'cloudflare:workers'

const GUARDAR_CADA_MS = 5 * 60 * 1000
const D1_CADA_MS = 6 * 3600 * 1000
const OLVIDAR_A_LOS_MS = 45 * 24 * 3600 * 1000
const EN_LINEA_MS = 25 * 60 * 1000   // 2 latidos de 10 minutos + margen

/** Huella del estado «técnico»: si no cambia, no hace falta escribir en D1. */
function huella(e) {
  return JSON.stringify([e.v, e.uc, e.cp, Math.round((e.d ?? -1) * 2) / 2, e.u])
}

export class Centro extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.vivo = null
    this.guardado = 0
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  async cargar() {
    if (this.vivo) return
    this.vivo = (await this.ctx.storage.get('vivo')) ?? {}
    this.guardado = Date.now()
  }

  async guardarSiToca(forzar = false) {
    if (!forzar && Date.now() - this.guardado < GUARDAR_CADA_MS) return
    const limite = Date.now() - OLVIDAR_A_LOS_MS
    for (const [k, e] of Object.entries(this.vivo)) if (e.ts < limite) delete this.vivo[k]
    await this.ctx.storage.put('vivo', this.vivo)
    this.guardado = Date.now()
  }

  difundir(mensaje) {
    const texto = JSON.stringify(mensaje)
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(texto) } catch { /* el navegador ya se fue */ }
    }
  }

  async fetch(request) {
    const url = new URL(request.url)
    await this.cargar()

    if (url.pathname === '/ws' || url.pathname === '/panel/vivo') {
      if (request.headers.get('upgrade') !== 'websocket') return new Response('Se esperaba un WebSocket.', { status: 426 })
      const par = new WebSocketPair()
      this.ctx.acceptWebSocket(par[1])
      par[1].send(JSON.stringify({ t: 'estado', vivo: this.vivo, ahora: Date.now() }))
      return new Response(null, { status: 101, webSocket: par[0] })
    }

    if (url.pathname === '/instantanea') {
      return Response.json({ vivo: this.vivo, ahora: Date.now() })
    }

    if (url.pathname === '/latido' && request.method === 'POST') {
      const { inst, acueducto, estado } = await request.json()
      const ahora = Date.now()
      const previo = this.vivo[inst]
      const nuevo = { a: acueducto, ts: ahora, v: estado.v, uc: estado.uc, cp: estado.cp, d: estado.d, u: estado.u, d1: previo?.d1 ?? 0 }
      const cambio = !previo || huella(previo) !== huella(nuevo)
      const persistir = cambio || ahora - nuevo.d1 > D1_CADA_MS
      if (persistir) nuevo.d1 = ahora
      const volvio = previo && ahora - previo.ts > EN_LINEA_MS
      this.vivo[inst] = nuevo
      this.difundir({ t: 'latido', inst, ...nuevo })
      if (!previo || volvio) this.difundir({ t: 'evento', tipo: previo ? 'volvio' : 'primer-latido', a: acueducto, ts: ahora })
      await this.guardarSiToca(!previo)
      return Response.json({ persistir })
    }

    if (url.pathname === '/evento' && request.method === 'POST') {
      const evento = await request.json()
      this.difundir({ t: 'evento', ...evento, ts: Date.now() })
      return Response.json({ ok: true })
    }

    return new Response('No encontrado.', { status: 404 })
  }

  // Los paneles no envían nada (el «ping» lo contesta solo la plataforma): se ignora.
  async webSocketMessage() {}

  async webSocketClose(ws, codigo) {
    try { ws.close(codigo === 1005 ? 1000 : codigo, 'adiós') } catch { /* ya cerrado */ }
  }
}
