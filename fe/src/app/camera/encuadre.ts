/**
 * «Semáforo» de la cámara: revisa cada cuadro del video y dice si la foto del medidor va a salir bien.
 * Trabaja sobre un recorte cuadrado de 96×96 del círculo guía (barato: cabe en un celular de gama baja).
 * Los umbrales salieron de fotos reales de medidores (nítidas, borrosas, oscuras y tomadas de lejos).
 */
export type Nivel = 'rojo' | 'amarillo' | 'verde'
export type Encuadre = { nivel: Nivel; mensaje: string }
export type Medidas = { luz: number; blanco: number; reflejo: number; nitidez: number; movimiento: number }

export const LADO = 96
const RADIO = 0.85 // parte del círculo guía que se evalúa (el borde suele tener el aro del medidor)

/** Calcula las medidas. `anterior` es la luminancia del cuadro previo (para saber si se mueve). */
export function medir(pixeles: Uint8ClampedArray, anterior: Float32Array | null): { medidas: Medidas; luminancia: Float32Array } {
  const lum = new Float32Array(LADO * LADO)
  let n = 0, suma = 0, blanco = 0, brillo = 0, mov = 0
  const centro = (LADO - 1) / 2
  const dentro = (x: number, y: number) => {
    const dx = (x - centro) / (LADO / 2), dy = (y - centro) / (LADO / 2)
    return dx * dx + dy * dy < RADIO * RADIO
  }
  for (let y = 0; y < LADO; y++) {
    for (let x = 0; x < LADO; x++) {
      const i = y * LADO + x
      const r = pixeles[i * 4], g = pixeles[i * 4 + 1], b = pixeles[i * 4 + 2]
      const L = 0.299 * r + 0.587 * g + 0.114 * b
      lum[i] = L
      if (!dentro(x, y)) continue
      n++
      suma += L
      if (L > 150 && Math.max(r, g, b) - Math.min(r, g, b) < 45) blanco++
      if (L > 250) brillo++
      if (anterior) mov += Math.abs(L - anterior[i])
    }
  }
  // Nitidez: varianza del laplaciano (bordes finos de los números = valor alto).
  let lsum = 0, lsum2 = 0, ln = 0
  for (let y = 1; y < LADO - 1; y++) {
    for (let x = 1; x < LADO - 1; x++) {
      if (!dentro(x, y)) continue
      const i = y * LADO + x
      const v = 4 * lum[i] - lum[i - 1] - lum[i + 1] - lum[i - LADO] - lum[i + LADO]
      lsum += v; lsum2 += v * v; ln++
    }
  }
  const media = lsum / ln
  return {
    luminancia: lum,
    medidas: {
      blanco: blanco / n,
      luz: suma / n,
      movimiento: anterior ? mov / n : 0,
      nitidez: lsum2 / ln - media * media,
      reflejo: brillo / n,
    },
  }
}

/** Convierte las medidas en color y en un consejo corto (lo más urgente primero). */
export function evaluar(m: Medidas): Encuadre {
  if (m.luz < 60) return { mensaje: 'Muy oscuro: encienda la linterna', nivel: 'rojo' }
  if (m.blanco < 0.25) return { mensaje: 'Acérquese: el medidor debe llenar el círculo', nivel: 'rojo' }
  if (m.movimiento > 14) return { mensaje: 'Está moviendo el celular: quédese quieto', nivel: 'rojo' }
  if (m.nitidez < 600) return { mensaje: 'Borroso: limpie el vidrio o aléjese un poco', nivel: 'rojo' }
  if (m.luz < 85) return { mensaje: 'Poca luz: mejor con la linterna', nivel: 'amarillo' }
  if (m.blanco < 0.4) return { mensaje: 'Un poco más cerca', nivel: 'amarillo' }
  // Brillo: una esfera blanca al sol sale «quemada» pero con los números nítidos (sirve). Un reflejo
  // es una mancha brillante sobre un medidor con luz normal: tapa números. Por eso se mira también la luz media.
  if (m.reflejo > 0.5) return { mensaje: 'Demasiada luz: haga sombra con la mano', nivel: 'amarillo' }
  if (m.reflejo > 0.06 && m.luz < 185) return { mensaje: 'Hay reflejo: incline un poco el celular', nivel: 'amarillo' }
  if (m.movimiento > 7) return { mensaje: 'Quieto…', nivel: 'amarillo' }
  if (m.nitidez < 1100) return { mensaje: 'Casi: espere que enfoque', nivel: 'amarillo' }
  return { mensaje: '¡Listo! Quédese quieto', nivel: 'verde' }
}
