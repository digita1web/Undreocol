// Crea (o cambia la contraseña de) un usuario del panel de licencias.
//
//   node crear-admin.mjs --remote mateo     (en Cloudflare, después de desplegar)
//   node crear-admin.mjs --local mateo      (en la copia local de pruebas)
//   node crear-admin.mjs --remote mateo --sin-2fa   (perdió el celular y los códigos de emergencia:
//                                                    cambia la contraseña y quita la verificación en dos pasos)
//
// La contraseña se pide en pantalla (o en la variable UNDREOCOL_ADMIN_CLAVE, para
// pruebas) y se guarda cifrada (PBKDF2), nunca en claro.
import { execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { webcrypto as crypto } from 'node:crypto'

const [modo, usuario, opcion] = process.argv.slice(2)
const sin2fa = opcion === '--sin-2fa'
if (!['--local', '--remote'].includes(modo) || !/^[a-z0-9._-]{3,40}$/i.test(usuario || '')) {
  console.error('Uso: node crear-admin.mjs --local|--remote <usuario>')
  process.exit(1)
}

async function pedirClave() {
  if (process.env.UNDREOCOL_ADMIN_CLAVE) return process.env.UNDREOCOL_ADMIN_CLAVE
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
  rl._writeToOutput = (s) => { if (!rl.silencio) process.stdout.write(s) }
  const preguntar = (p) => new Promise((ok) => { rl.silencio = false; process.stdout.write(p); rl.silencio = true; rl.question('', (r) => { process.stdout.write('\n'); ok(r) }) })
  const a = await preguntar('Contraseña para el panel (mínimo 12 caracteres): ')
  const b = await preguntar('Repítala: ')
  rl.close()
  if (a !== b) { console.error('No coinciden.'); process.exit(1) }
  return a
}

const b64u = (bytes) => Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

const clave = await pedirClave()
if (clave.length < 12) { console.error('La contraseña debe tener al menos 12 caracteres.'); process.exit(1) }
const iteraciones = 30000
const sal = crypto.getRandomValues(new Uint8Array(16))
const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(clave), 'PBKDF2', false, ['deriveBits'])
const derivada = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: iteraciones }, base, 256)
const hash = `pbkdf2$${iteraciones}$${b64u(sal)}$${b64u(derivada)}`

const quitar2fa = sin2fa ? `UPDATE administradores SET totp_activo = 0, totp_secreto = NULL, codigos_emergencia = NULL WHERE usuario = '${usuario}';` : ''
const sql = `INSERT INTO administradores (usuario, clave_hash) VALUES ('${usuario}', '${hash}') ON CONFLICT(usuario) DO UPDATE SET clave_hash = excluded.clave_hash; ${quitar2fa} DELETE FROM sesiones WHERE admin_id = (SELECT id FROM administradores WHERE usuario = '${usuario}');`
execFileSync('npx', ['wrangler', 'd1', 'execute', 'undreocol-licencias', modo, '--command', sql], { stdio: ['ignore', 'ignore', 'inherit'] })
console.log(`Listo: usuario «${usuario}» del panel ${modo === '--remote' ? 'en Cloudflare' : 'local'}${sin2fa ? ' (verificación en dos pasos quitada: actívela de nuevo en «Seguridad»)' : ''}.`)
