// Restaura una copia de la base del panel (archivo descargado en «Copias» del panel).
//
//   node restaurar-respaldo.mjs undreocol-panel-AAAA-MM-DD.json --local|--remote
//
// REEMPLAZA las cuentas, PC e historial por los de la copia (las sesiones abiertas se
// cierran). Pide confirmación escribiendo RESTAURAR.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'

const [archivo, modo] = process.argv.slice(2)
if (!archivo || !['--local', '--remote'].includes(modo)) { console.error('Uso: node restaurar-respaldo.mjs <copia.json> --local|--remote'); process.exit(1) }
const copia = JSON.parse(readFileSync(archivo, 'utf8'))
const TABLAS = ['administradores', 'acueductos', 'instalaciones', 'eventos']
if (copia.version !== 1 || !TABLAS.every((t) => Array.isArray(copia.tablas?.[t]))) { console.error('Ese archivo no es una copia del panel de UndreoCol.'); process.exit(1) }
console.log(`Copia del ${copia.fecha}: ${copia.tablas.acueductos.length} acueductos, ${copia.tablas.instalaciones.length} PC, ${copia.tablas.eventos.length} eventos.`)
if (!process.env.RESTAURAR_SIN_PREGUNTAR) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const r = await rl.question(`Esto REEMPLAZA los datos del panel ${modo === '--remote' ? 'EN CLOUDFLARE' : 'local'}. Escriba RESTAURAR para seguir: `)
  rl.close()
  if (r.trim() !== 'RESTAURAR') { console.log('Cancelado: no se cambió nada.'); process.exit(0) }
}
const v = (x) => (x === null || x === undefined ? 'NULL' : typeof x === 'number' ? String(x) : `'${String(x).replace(/'/g, "''")}'`)
const sql = ['DELETE FROM sesiones;', 'DELETE FROM eventos;', 'DELETE FROM instalaciones;', 'DELETE FROM acueductos;', 'DELETE FROM administradores;']
for (const t of TABLAS) {
  for (const fila of copia.tablas[t]) {
    const cols = Object.keys(fila)
    sql.push(`INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map((c) => v(fila[c])).join(', ')});`)
  }
}
const dir = mkdtempSync(join(tmpdir(), 'restaurar-'))
const f = join(dir, 'restaurar.sql')
writeFileSync(f, sql.join('\n'))
try {
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'undreocol-licencias', modo, '--file', f, '--yes'], { stdio: ['ignore', 'ignore', 'inherit'] })
} finally { rmSync(dir, { recursive: true, force: true }) }
console.log('Restaurado. Las sesiones del panel se cerraron: entre de nuevo.')
