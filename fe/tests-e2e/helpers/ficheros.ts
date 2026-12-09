import { deflateSync } from 'node:zlib'

/**
 * Genera un PNG sólido en memoria (para la firma de la autorización, que
 * exige dimensiones mínimas de 100×50 píxeles). Sin dependencias extra.
 */
export function pngSolido(ancho: number, alto: number, color: [number, number, number] = [20, 20, 20]): Buffer {
  const firma = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const trozo = (tipo: string, datos: Buffer) => {
    const longitud = Buffer.alloc(4)
    longitud.writeUInt32BE(datos.length)
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(tipo), datos])))
    return Buffer.concat([longitud, Buffer.from(tipo), datos, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(ancho, 0)
  ihdr.writeUInt32BE(alto, 4)
  ihdr[8] = 8 // profundidad de bits
  ihdr[9] = 2 // tipo de color: RGB
  const fila = Buffer.alloc(1 + ancho * 3)
  for (let x = 0; x < ancho; x += 1) {
    fila[1 + x * 3] = color[0]
    fila[2 + x * 3] = color[1]
    fila[3 + x * 3] = color[2]
  }
  const idat = deflateSync(Buffer.concat(Array.from({ length: alto }, () => fila)))
  return Buffer.concat([firma, trozo('IHDR', ihdr), trozo('IDAT', idat), trozo('IEND', Buffer.alloc(0))])
}

const TABLA_CRC = (() => {
  const tabla = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    tabla[n] = c >>> 0
  }
  return tabla
})()

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff
  for (const byte of buffer) crc = TABLA_CRC[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}
