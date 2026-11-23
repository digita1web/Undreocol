// Pruebas de las reglas del OCR (fe/src/app/ocr/meterImage.ts), sin dependencias:
//   node --experimental-strip-types --test scripts/pruebas_reglas_ocr.mjs
// Lo esencial: NUNCA proponer con seguridad un número equivocado; el lector confirma.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { combineReadings, suggestReading, findDrumCenters } from '../fe/src/app/ocr/meterImage.ts'

const d = (digit, confidence) => ({ confidence, digit })

test('las dos lecturas coinciden: dígito confiable', () => {
  assert.deepEqual(combineReadings(d('7', 50), d('7', 30)), { confidence: 80, digit: '7' })
})

test('no coinciden: gana la más confiable pero queda dudoso (≤ 40)', () => {
  const r = combineReadings(d('8', 61), d('6', 10))
  assert.equal(r.digit, '8')
  assert.ok(r.confidence <= 40)
})

test('solo una leyó: nunca pasa por confiable (< 60)', () => {
  assert.ok(combineReadings(d('5', 95), null).confidence < 60)
  assert.ok(combineReadings(d(null, 0), d('5', 99)).confidence < 60)
})

test('rodillo de la izquierda dudoso: se toma de la lectura anterior y queda marcado', () => {
  const s = suggestReading([d('9', 20), d('1', 90), d('4', 90), d('6', 90), d('8', 90)], 1460)
  assert.equal(s.value, 1468)
  assert.deepEqual(s.doubtful, [0])
})

test('el medidor solo avanza: un rodillo de la izquierda no puede saltar más de uno', () => {
  const s = suggestReading([d('6', 95), d('0', 95), d('0', 95), d('0', 95), d('0', 95)], 0)
  assert.equal(s.value, 0)
  assert.deepEqual(s.doubtful, [0])
  // Subir uno sí es posible (99 → 100): se respeta lo leído.
  const t = suggestReading([d('0', 95), d('0', 95), d('1', 95), d('0', 95), d('2', 95)], 98)
  assert.equal(t.value, 102)
  assert.deepEqual(t.doubtful, [])
})

test('menor que la lectura anterior: se marcan los últimos rodillos', () => {
  const s = suggestReading([d('0', 95), d('0', 95), d('0', 95), d('2', 95), d('2', 95)], 26)
  assert.equal(s.value, 22)
  assert.ok(s.doubtful.includes(3) && s.doubtful.includes(4))
})

test('sin lectura anterior y con un rodillo ilegible: no se sugiere nada', () => {
  assert.equal(suggestReading([d(null, 0), d('0', 90), d('0', 90), d('1', 90), d('6', 90)], null), null)
})

test('ubica los rodillos aunque el recuadro sea más ancho que ellos', () => {
  // 5 «dígitos» oscuros de 8 px cada 30 px, dentro de un recuadro de 200 px.
  const width = 200, height = 60
  const data = new Uint8ClampedArray(width * height).fill(230)
  for (let k = 0; k < 5; k++) for (let y = 12; y < 48; y++) for (let x = 20 + k * 30; x < 28 + k * 30; x++) data[y * width + x] = 30
  const r = findDrumCenters({ data, height, width }, 5)
  assert.ok(r)
  assert.ok(Math.abs(r.pitch - 30) < 2)
  assert.ok(Math.abs(r.centers[0] - 23.5) < 3)
})
