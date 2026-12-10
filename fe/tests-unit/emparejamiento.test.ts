/**
 * Lector del QR de emparejamiento (src/app/native/servidor.ts). Sin dependencias: node:test.
 *   npm run test:unit
 * Cada caso de rechazo es un ataque o un error real que la app debe frenar ANTES de tocar la red.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { esDireccionLocal, esDireccionPublica, leerQrEmparejamiento as leer } from '../src/app/native/servidor.ts'

const F = 'AB'.repeat(32)
const C = 'ABCDEFGHIJKLMNOPQRST'
const qr = (u: string, extra = `&c=${C}`, huella: string | null = F) =>
  `undreocol://emparejar?u=${encodeURIComponent(u)}${huella === null ? '' : `&f=${huella}`}${extra}`

test('red local: dirección privada con huella', () => {
  assert.deepEqual(leer(qr('https://192.168.0.102')), { codigo: C, huella: F, url: 'https://192.168.0.102' })
  assert.equal(leer(qr('https://10.0.0.5:8443'))?.url, 'https://10.0.0.5:8443', 'el puerto se permite en la red local')
  assert.equal(leer(qr('https://172.31.9.9'))?.url, 'https://172.31.9.9')
  assert.equal(leer(qr('https://acueducto.local'))?.url, 'https://acueducto.local')
})

test('red local: formatos tolerados (minúsculas, guiones, huella con «:»)', () => {
  const r = leer(qr('https://192.168.0.102', `&c=${C.toLowerCase().replace(/(.{5})/g, '$1-')}`, F.toLowerCase().match(/../g)!.join(':')))
  assert.deepEqual(r, { codigo: C, huella: F, url: 'https://192.168.0.102' })
})

test('red local: SIN huella o con huella incompleta se rechaza', () => {
  assert.equal(leer(qr('https://192.168.0.102', `&c=${C}`, null)), null, 'una IP privada sin huella no se puede verificar')
  assert.equal(leer(qr('https://192.168.0.102', `&c=${C}`, F.slice(2))), null)
  assert.equal(leer(qr('https://192.168.0.102', `&c=${C}`, F + '00')), null)
  assert.equal(leer(qr('https://192.168.0.102', `&c=${C}`, 'ZZ'.repeat(32))), null)
})

test('dirección pública: subdominio de undreocol.com SIN huella', () => {
  assert.deepEqual(leer(qr('https://limonar.undreocol.com', `&c=${C}`, null)), { codigo: C, huella: null, url: 'https://limonar.undreocol.com' })
  assert.equal(leer(qr('https://Limonar.UndreoCol.com/', `&c=${C}`, null))?.url, 'https://limonar.undreocol.com', 'mayúsculas y «/» final se normalizan')
  assert.equal(leer(qr('https://acueducto-la-esperanza-2.undreocol.com', `&c=${C}`, null))?.url, 'https://acueducto-la-esperanza-2.undreocol.com')
})

test('dirección pública: CON huella se rechaza (QR alterado o armado a mano)', () => {
  assert.equal(leer(qr('https://limonar.undreocol.com')), null)
  assert.equal(leer(qr('https://limonar.undreocol.com', `&c=${C}`, '')), null, 'incluso con «f=» vacío')
})

test('dirección pública: todo lo que no sea UN subdominio limpio de undreocol.com se rechaza', () => {
  const malas = [
    'https://undreocol.com', // el dominio raíz (la página pública, no un acueducto)
    'https://a.b.undreocol.com', // dos niveles
    'https://limonar.undreocol.com.evil.com', // sufijo disfrazado
    'https://evilundreocol.com', // dominio pegado
    'https://limonar.undreocol.co', // otro TLD
    'https://limonar.undreocol.com:8443', // con puerto
    'https://limonar.undreocol.com/admin', // con ruta
    'https://limonar.undreocol.com/?x=1', // con consulta
    'https://limonar.undreocol.com/#x', // con fragmento
    'https://u:p@limonar.undreocol.com', // con usuario
    'http://limonar.undreocol.com', // sin cifrar
    'https://-limonar.undreocol.com', // guion al inicio
    'https://limonar-.undreocol.com', // guion al final
    'https://evil.com', 'https://8.8.8.8', 'https://google.com',
  ]
  for (const u of malas) assert.equal(leer(qr(u, `&c=${C}`, null)), null, u)
})

test('código: exactamente 20 caracteres Base32', () => {
  assert.equal(leer(qr('https://limonar.undreocol.com', '&c=CORTO', null)), null)
  assert.equal(leer(qr('https://limonar.undreocol.com', `&c=${C}A`, null)), null)
  assert.equal(leer(qr('https://limonar.undreocol.com', '&c=ABCDEFGHIJKLMNOPQRS1', null)), null, '«1» no es Base32')
  assert.equal(leer(qr('https://limonar.undreocol.com', '', null)), null, 'sin código')
})

test('no es un QR de UndreoCol', () => {
  for (const t of ['', 'hola', 'https://limonar.undreocol.com', 'undreocol://otra-cosa?u=x', `http://emparejar?u=x&c=${C}`, 'WIFI:T:WPA;S:x;P:y;;'])
    assert.equal(leer(t), null, t)
})

test('clasificación de direcciones', () => {
  for (const h of ['192.168.1.5', '10.1.2.3', '172.16.0.1', '172.31.255.1', 'acueducto.local']) assert.equal(esDireccionLocal(h), true, h)
  for (const h of ['172.32.0.1', '172.15.0.1', '192.169.0.1', '1.2.3.4', 'evil.local.com', 'localhost']) assert.equal(esDireccionLocal(h), false, h)
  assert.equal(esDireccionPublica('limonar.undreocol.com'), true)
  for (const h of ['undreocol.com', '.undreocol.com', 'a.b.undreocol.com', 'xundreocol.com', 'limonar.undreocol.com.evil.com']) assert.equal(esDireccionPublica(h), false, h)
})
