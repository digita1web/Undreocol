// Pantallas del panel del proveedor (HTML generado en el servidor, sin JavaScript).

const e = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export const fechaLarga = (iso) => {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso || '')) return '—'
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number)
  return `${d} de ${MESES[m - 1]} de ${a}`
}
const dias = (desde, hasta) => Math.round((Date.parse(hasta + 'T00:00:00Z') - Date.parse(desde + 'T00:00:00Z')) / 86400000)

/** Salud de un PC: versión, última copia y disco, con color (ok / aviso / mal). */
function saludPc(i) {
  if (!i || !i.reportado) return { clase: 'aviso', texto: 'sin reporte todavía', detalle: [] }
  const horasCopia = i.ultima_copia ? (Date.now() - Date.parse(i.ultima_copia.replace(' ', 'T'))) / 3600000 : null
  const sinConexion = i.ultima_conexion ? (Date.now() - Date.parse(i.ultima_conexion.replace(' ', 'T') + 'Z')) / 86400000 : null
  let clase = 'ok'
  const avisos = []
  if (horasCopia === null) { clase = 'mal'; avisos.push('sin copias') }
  else if (horasCopia > 72) { clase = 'mal'; avisos.push(`copia hace ${Math.round(horasCopia / 24)} días`) }
  else if (horasCopia > 36) { clase = 'aviso'; avisos.push(`copia hace ${Math.round(horasCopia)} h`) }
  if (i.disco_gb !== null && i.disco_gb < 2) { clase = 'mal'; avisos.push(`disco: ${i.disco_gb} GB`) }
  else if (i.disco_gb !== null && i.disco_gb < 5) { if (clase === 'ok') clase = 'aviso'; avisos.push(`disco: ${i.disco_gb} GB`) }
  if (sinConexion !== null && sinConexion > 7) { if (clase === 'ok') clase = 'aviso'; avisos.push(`sin conexión hace ${Math.round(sinConexion)} días`) }
  const texto = avisos.length ? avisos.join(' · ') : 'bien'
  const detalle = [
    `Versión: ${i.version || '-'}`,
    `Última copia buena: ${i.ultima_copia ? i.ultima_copia.slice(0, 16).replace('T', ' ') : 'nunca'}`,
    `Disco libre: ${i.disco_gb ?? '-'} GB`,
    `Último reporte: ${(i.reportado || '').slice(0, 16)}`,
  ]
  return { clase, texto, detalle }
}

function estadoLicencia(a, hoy) {
  if (a.estado === 'suspendido') return { clase: 'mal', texto: 'Suspendida' }
  const n = dias(hoy, a.vence)
  if (n < 0) return { clase: 'mal', texto: `Vencida hace ${-n} día${n === -1 ? '' : 's'}` }
  if (n <= 15) return { clase: 'aviso', texto: `Vence en ${n} día${n === 1 ? '' : 's'}` }
  return { clase: 'ok', texto: `Vigente · ${n} días` }
}

const CSS = `
:root{--verde:#007a55;--tinte:#e6f7ef;--tinta:#0f172a;--texto:#334155;--borde:#e2e8f0;--apagado:#64748b}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:var(--texto);background:#f4faf7;font-size:16px;line-height:1.5}
header.barra{background:#fff;border-bottom:1px solid var(--borde)}.ancho{max-width:1080px;margin:0 auto;padding:0 18px}
.barra .ancho{display:flex;align-items:center;justify-content:space-between;height:64px}.marca{font-weight:800;font-size:1.2rem;color:var(--tinta);text-decoration:none}.marca b{color:#06a96f}
main{padding:26px 0 60px}h1{font-size:1.5rem;color:var(--tinta);margin:0 0 6px}h2{font-size:1.15rem;color:var(--tinta);margin:0 0 12px}
.sub{color:var(--apagado);margin:0 0 22px}.caja{background:#fff;border:1px solid var(--borde);border-radius:14px;padding:20px;margin-bottom:18px}
table{width:100%;border-collapse:collapse;background:#fff}th,td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--borde);font-size:.95rem;vertical-align:middle}th{font-size:.78rem;text-transform:uppercase;letter-spacing:.06em;color:var(--apagado)}
a{color:var(--verde)}.boton{display:inline-block;background:var(--verde);color:#fff;border:0;border-radius:999px;padding:10px 18px;font-weight:700;font-size:.95rem;text-decoration:none;cursor:pointer;font-family:inherit}
.boton.claro{background:#fff;color:var(--verde);border:2px solid #b9e6d2}.boton.peligro{background:#fff;color:#b91c1c;border:2px solid #fecaca}.boton.chico{padding:6px 12px;font-size:.85rem}
label{display:grid;gap:6px;font-weight:600;font-size:.92rem;color:var(--tinta);margin-bottom:12px}input,select,textarea{font:inherit;padding:10px 12px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;width:100%}
.fila{display:grid;grid-template-columns:1fr 1fr;gap:12px}.etq{display:inline-block;padding:3px 10px;border-radius:999px;font-weight:700;font-size:.82rem}
.ok{background:#dcfce7;color:#15803d}.aviso{background:#fef3c7;color:#92400e}.mal{background:#fee2e2;color:#b91c1c}
.mensaje{padding:12px 16px;border-radius:12px;margin-bottom:18px;font-weight:600}.mensaje.ok{border:1px solid #bbf7d0}.mensaje.mal{border:1px solid #fecaca}
.credencial{font-family:ui-monospace,monospace;font-size:1.25rem;font-weight:700;color:var(--tinta);background:var(--tinte);padding:10px 14px;border-radius:10px;display:inline-block;letter-spacing:.04em}
.acciones{display:flex;flex-wrap:wrap;gap:10px;align-items:end}.acciones form{display:flex;gap:8px;align-items:end;margin:0}.acciones label{margin:0}
.vacio{text-align:center;color:var(--apagado);padding:30px}.peq{font-size:.85rem;color:var(--apagado)}
@media (max-width:760px){.fila{grid-template-columns:1fr}table,thead,tbody,tr,td,th{display:block}thead{display:none}tr{border-bottom:1px solid var(--borde);padding:8px 0}td{border:0;padding:4px 12px}}
`

function plantilla(titulo, cuerpo, conSesion = true) {
  return `<!doctype html><html lang="es-CO"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${e(titulo)} · Licencias UndreoCol</title><style>${CSS}</style></head><body>
<header class="barra"><div class="ancho"><a class="marca" href="/panel">Undreo<b>Col</b> · Licencias</a>${conSesion ? '<nav style="display:flex;gap:8px;align-items:center"><a class="boton claro chico" href="/panel/seguridad">Seguridad</a><a class="boton claro chico" href="/panel/respaldos">Copias</a><a class="boton claro chico" href="/panel/mi-clave">Mi contraseña</a><form method="post" action="/panel/salir" style="margin:0"><button class="boton claro chico" type="submit">Salir</button></form></nav>' : ''}</div></header>
<main><div class="ancho">${cuerpo}</div></main></body></html>`
}

export function paginaEntrar(error = '') {
  return plantilla('Entrar', `
<div class="caja" style="max-width:420px;margin:40px auto">
  <h1>Panel de licencias</h1><p class="sub">Solo para el proveedor de UndreoCol.</p>
  ${error ? `<div class="mensaje mal">${e(error)}</div>` : ''}
  <form method="post" action="/panel/entrar">
    <label>Usuario<input name="usuario" autocomplete="username" required></label>
    <label>Contraseña<input name="contrasena" type="password" autocomplete="current-password" required></label>
    <button class="boton" type="submit">Entrar</button>
  </form>
</div>`, false)
}

export function paginaLista(acueductos, hoy, usuario, aviso) {
  const filas = acueductos.map((a) => {
    const est = estadoLicencia(a, hoy)
    return `<tr>
      <td><a href="/panel/acueducto/${a.id}"><b>${e(a.nombre)}</b></a>${a.nit ? `<br><span class="peq">NIT ${e(a.nit)}</span>` : ''}</td>
      <td>${e(a.correo)}</td>
      <td>${fechaLarga(a.vence)}</td>
      <td><span class="etq ${est.clase}">${est.texto}</span></td>
      <td>${a.equipo ? `${e(a.equipo)}<br><span class="peq">última conexión: ${e((a.ultima_conexion || '').slice(0, 16))}</span>` : '<span class="peq">Sin activar todavía</span>'}</td>
      <td>${a.equipo ? (() => { const s = saludPc(a); return `<span class="etq ${s.clase}">${e(s.texto)}</span>${a.version ? `<br><span class="peq">${e(a.version)}</span>` : ''}` })() : ''}</td>
      <td><a class="boton claro chico" href="/panel/acueducto/${a.id}">Abrir</a></td></tr>`
  }).join('')
  const porVencer = acueductos.filter((a) => a.estado === 'activo' && dias(hoy, a.vence) <= 15).length
  return plantilla('Acueductos', `
${aviso ? `<div class="mensaje ok">${e(aviso)}</div>` : ''}
<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px">
  <div><h1>Acueductos</h1><p class="sub" style="margin:0">${acueductos.length} en total${porVencer ? ` · <b>${porVencer} vencen pronto o ya vencieron</b>` : ''} · sesión de ${e(usuario)}</p></div>
  <a class="boton" href="/panel/nuevo">+ Nuevo acueducto</a>
</div>
<div class="caja" style="padding:0;overflow:hidden">
<table><thead><tr><th>Acueducto</th><th>Correo de acceso</th><th>Vence</th><th>Estado</th><th>PC activado</th><th>Salud</th><th></th></tr></thead>
<tbody>${filas || '<tr><td colspan="7" class="vacio">Todavía no hay acueductos. Cree el primero con «Nuevo acueducto».</td></tr>'}</tbody></table>
</div>`)
}

export function paginaNuevo(error = '', v = {}) {
  return plantilla('Nuevo acueducto', `
<p><a href="/panel">← Acueductos</a></p>
<div class="caja" style="max-width:620px">
  <h1>Nuevo acueducto</h1><p class="sub">Se crea su cuenta de acceso. Al guardar verá el correo y la contraseña temporal para entregarle.</p>
  ${error ? `<div class="mensaje mal">${e(error)}</div>` : ''}
  <form method="post" action="/panel/nuevo">
    <label>Nombre del acueducto<input name="nombre" required maxlength="120" value="${e(v.nombre)}" placeholder="Acueducto del Sur"></label>
    <div class="fila">
      <label>NIT (opcional)<input name="nit" maxlength="30" value="${e(v.nit)}"></label>
      <label>Correo de acceso<input name="correo" type="email" required value="${e(v.correo)}" placeholder="tesoreria@acueducto.com"></label>
    </div>
    <div class="fila">
      <label>Meses pagados<select name="meses">${[1, 3, 6, 12, 24].map((n) => `<option value="${n}" ${Number(v.meses || 12) === n ? 'selected' : ''}>${n} ${n === 1 ? 'mes' : 'meses'}</option>`).join('')}</select></label>
      <label>Empieza el<input name="desde" type="date" value="${e(v.desde)}"></label>
    </div>
    <label>Notas (opcional, solo las ve usted)<textarea name="notas" rows="2" maxlength="500">${e(v.notas)}</textarea></label>
    <button class="boton" type="submit">Crear cuenta</button>
  </form>
</div>`)
}

export function paginaMiClave(error = '') {
  return plantilla('Mi contraseña', `
<p><a href="/panel">← Acueductos</a></p>
<div class="caja" style="max-width:460px">
  <h1>Cambiar mi contraseña</h1><p class="sub">La del panel de licencias. Mínimo 12 caracteres; las demás sesiones abiertas se cierran.</p>
  ${error ? `<div class="mensaje mal">${e(error)}</div>` : ''}
  <form method="post" action="/panel/mi-clave">
    <label>Contraseña actual<input name="actual" type="password" autocomplete="current-password" required></label>
    <label>Contraseña nueva<input name="nueva" type="password" autocomplete="new-password" minlength="12" required></label>
    <label>Repita la contraseña nueva<input name="repetir" type="password" autocomplete="new-password" minlength="12" required></label>
    <button class="boton" type="submit">Guardar</button>
  </form>
  <p class="peq" style="margin-top:14px">¿La olvidó? En su PC: <code>cd ~/UndreoColSotfware/acueducto/servidor-licencias && node crear-admin.mjs --remote mateo</code></p>
</div>`)
}

export function paginaCredenciales(a, clave, titulo, recuperar = false) {
  const mensaje = recuperar ? `Hola. Esta es la contraseña nueva de UndreoCol para ${a.nombre}:

Correo: ${a.correo}
Contraseña nueva: ${clave}

Si olvidó su contraseña: en la pantalla de entrada de UndreoCol pulse «¿Olvidó su contraseña?» y escriba este correo y esta contraseña. El sistema le pedirá crear una propia.
Si va a instalar en un PC nuevo: escríbalos en el instalador.

Esta contraseña sirve durante 24 horas después de usarla por primera vez.` : `Hola. Estos son los datos para instalar UndreoCol en el PC de ${a.nombre}:

Correo: ${a.correo}
Contraseña temporal: ${clave}

1. Descargue el instalador: https://digita1web.github.io/Undreocol/
2. Ábralo y, cuando lo pida, escriba este correo y esta contraseña.
3. Con los mismos datos entra al sistema; la primera vez le pedirá crear su propia contraseña.

Licencia vigente hasta el ${fechaLarga(a.vence)}.`
  return plantilla(titulo, `
<p><a href="/panel">← Acueductos</a></p>
<div class="caja" style="max-width:680px">
  <h1>${e(titulo)}: ${e(a.nombre)}</h1>
  <p class="sub">Entréguele estos dos datos al acueducto. <b>La contraseña no se vuelve a mostrar</b>: si se pierde, cree una nueva desde la ficha del acueducto.</p>
  <p>Correo:<br><span class="credencial">${e(a.correo)}</span></p>
  <p>Contraseña temporal:<br><span class="credencial">${e(clave)}</span></p>
  <p class="peq">Sirve para instalar (o para «¿Olvidó su contraseña?» en el sistema) y vence 24 horas después de usarla por primera vez.</p>
  <p class="peq">Licencia vigente hasta el ${fechaLarga(a.vence)}.</p>
  <h2 style="margin-top:22px">Mensaje listo para WhatsApp o correo</h2>
  <p class="peq">Selecciónelo con el mouse (o Ctrl+A dentro del cuadro) y cópielo con Ctrl+C.</p>
  <textarea readonly rows="12">${e(mensaje)}</textarea>
  <p style="margin-top:16px"><a class="boton" href="/panel/acueducto/${a.id}">Ver la ficha del acueducto</a></p>
</div>`)
}

export function paginaAcueducto(a, instalaciones, eventos, hoy) {
  const est = estadoLicencia(a, hoy)
  const activa = instalaciones.find((i) => i.activa)
  return plantilla(a.nombre, `
<p><a href="/panel">← Acueductos</a></p>
<div class="caja">
  <h1>${e(a.nombre)} <span class="etq ${est.clase}" style="vertical-align:middle">${est.texto}</span></h1>
  <p class="sub">${a.nit ? `NIT ${e(a.nit)} · ` : ''}Correo de acceso: <b>${e(a.correo)}</b> · Vence el <b>${fechaLarga(a.vence)}</b></p>
  ${a.notas ? `<p class="peq">Notas: ${e(a.notas)}</p>` : ''}
  <div class="acciones">
    <form method="post" action="/panel/acueducto/${a.id}/renovar">
      <label>Renovar<select name="meses">${[1, 3, 6, 12, 24].map((n) => `<option value="${n}" ${n === 12 ? 'selected' : ''}>${n} ${n === 1 ? 'mes' : 'meses'}</option>`).join('')}</select></label>
      <button class="boton" type="submit">Renovar</button>
    </form>
    <form method="post" action="/panel/acueducto/${a.id}/archivo"><button class="boton claro" type="submit" title="Archivo para el kit USB: instala la licencia sin internet, por el tiempo contratado">Licencia para instalar sin internet</button></form>
    <form method="post" action="/panel/acueducto/${a.id}/clave"><button class="boton claro" type="submit" title="Para «¿Olvidó su contraseña?» o para instalar en un PC nuevo">Contraseña nueva</button></form>
    ${a.estado === 'activo'
      ? `<form method="post" action="/panel/acueducto/${a.id}/estado"><input type="hidden" name="estado" value="suspendido"><button class="boton peligro" type="submit">Suspender</button></form>`
      : `<form method="post" action="/panel/acueducto/${a.id}/estado"><input type="hidden" name="estado" value="activo"><button class="boton" type="submit">Reactivar</button></form>`}
  </div>
  <p class="peq" style="margin-top:10px">${a.clave_usada ? `La contraseña actual se usó el ${e(a.clave_usada.slice(0, 16))}. ` : 'La contraseña actual todavía no se ha usado. '}«Licencia para instalar sin internet» descarga un archivo para la carpeta <b>licencias</b> del kit USB: vale hasta el vencimiento de la cuenta y luego se ata al PC al activar con internet. «Contraseña nueva» sirve si el acueducto olvidó la suya («¿Olvidó su contraseña?» en el sistema) o va a instalar en un PC nuevo. Renovar suma los meses desde el vencimiento actual (no pierde días). El PC del acueducto toma la fecha nueva solo, la próxima vez que tenga internet. Suspender impide renovar y activar; el sistema queda en solo consulta cuando vence lo que ya tenía.</p>
</div>
<div class="caja">
  <h2>PC donde está activada</h2>
  ${activa ? `<p><b>${e(activa.equipo || 'PC sin nombre')}</b> · activada el ${e((activa.activada || '').slice(0, 10))} · última conexión ${e((activa.ultima_conexion || '').slice(0, 16))}</p>
  ${(() => { const s = saludPc(activa); return `<p>Salud: <span class="etq ${s.clase}">${e(s.texto)}</span></p>${s.detalle.length ? `<p class="peq">${s.detalle.map(e).join(' · ')}</p>` : '<p class="peq">El PC reporta su salud cada vez que renueva la licencia (al menos una vez al día si las copias están configuradas).</p>'}` })()}
  <form method="post" action="/panel/acueducto/${a.id}/liberar"><button class="boton claro" type="submit">Pasar a un PC nuevo</button></form>
  <p class="peq">Úselo si el PC se dañó o lo cambiaron. Después genere una «Contraseña nueva» y entréguesela: con ella se activa el PC nuevo. El PC viejo ya no podrá renovar.</p>`
    : '<p class="peq">Todavía no se ha activado en ningún PC. Se activa al instalar, con el correo y la contraseña.</p>'}
</div>
<div class="caja">
  <h2>Historial</h2>
  ${eventos.length ? `<table><tbody>${eventos.map((ev) => `<tr><td class="peq" style="width:170px">${e(ev.creado)}</td><td><b>${e(ev.tipo)}</b> ${e(ev.detalle || '')}</td></tr>`).join('')}</tbody></table>` : '<p class="peq">Sin movimientos.</p>'}
</div>`)
}

export function paginaVerificar(error = '') {
  return plantilla('Verificación', `
<div class="caja" style="max-width:420px;margin:40px auto">
  <h1>Verificación en dos pasos</h1><p class="sub">Escriba el código de 6 números que muestra ahora la app del celular.</p>
  ${error ? `<div class="mensaje mal">${e(error)}</div>` : ''}
  <form method="post" action="/panel/verificar">
    <label>Código<input name="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="9" required autofocus placeholder="123456"></label>
    <button class="boton" type="submit">Entrar</button>
  </form>
  <p class="peq" style="margin-top:14px">¿Perdió el celular? Escriba uno de sus códigos de emergencia (ej. 7KQ4-M2ZD). Cada uno sirve una sola vez.</p>
  <form method="post" action="/panel/salir"><button class="boton claro chico" type="submit">Cancelar</button></form>
</div>`, false)
}

export function paginaSeguridad({ activo, qr = '', secreto = '', restantes = 0, error = '' }) {
  if (!activo) {
    return plantilla('Seguridad', `
<p><a href="/panel">← Acueductos</a></p>
<div class="caja" style="max-width:640px">
  <h1>Verificación en dos pasos</h1>
  <p class="sub">Además de la contraseña, el panel pedirá un código de 6 números de una app del celular. Aunque alguien robe su contraseña, no podrá entrar.</p>
  ${error ? `<div class="mensaje mal">${e(error)}</div>` : ''}
  <ol>
    <li>Instale en el celular <b>Google Authenticator</b> o <b>Microsoft Authenticator</b> (gratis, en la tienda de apps).</li>
    <li>En la app, toque <b>+</b> → <b>Escanear código QR</b> y apunte a este código:</li>
  </ol>
  <div style="width:220px;height:220px;background:#fff;padding:6px;border:1px solid #cbd5e1;border-radius:10px">${qr}</div>
  <p class="peq">Si no puede escanear, elija «Introducir clave» y escriba: <code style="word-break:break-all">${e(secreto.replace(/(.{4})/g, '$1 ').trim())}</code></p>
  <ol start="3"><li>Escriba el código de 6 números que aparece en la app:</li></ol>
  <form method="post" action="/panel/seguridad" style="max-width:300px">
    <input type="hidden" name="accion" value="activar">
    <label>Código<input name="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required placeholder="123456"></label>
    <button class="boton" type="submit">Activar</button>
  </form>
</div>`)
  }
  return plantilla('Seguridad', `
<p><a href="/panel">← Acueductos</a></p>
<div class="caja" style="max-width:640px">
  <h1>Verificación en dos pasos <span class="etq ok" style="vertical-align:middle">activa</span></h1>
  <p class="sub">El panel pide su contraseña y el código de la app del celular. Códigos de emergencia sin usar: <b>${restantes}</b> de 8.</p>
  ${error ? `<div class="mensaje mal">${e(error)}</div>` : ''}
  <form method="post" action="/panel/seguridad" style="max-width:360px">
    <label>Código actual de la app<input name="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required placeholder="123456"></label>
    <div class="acciones">
      <button class="boton claro" type="submit" name="accion" value="codigos">Generar códigos de emergencia nuevos</button>
      <button class="boton peligro" type="submit" name="accion" value="desactivar">Desactivar</button>
    </div>
  </form>
  <p class="peq" style="margin-top:14px">Si pierde el celular Y los códigos de emergencia: en su PC, <code>cd ~/UndreoColSotfware/acueducto/servidor-licencias && node crear-admin.mjs --remote mateo --sin-2fa</code> (cambia la contraseña y quita la verificación).</p>
</div>`)
}

export function paginaCodigosEmergencia(codigos, recienActivada) {
  return plantilla('Códigos de emergencia', `
<div class="caja" style="max-width:560px">
  <h1>${recienActivada ? 'Verificación activada' : 'Códigos nuevos'}</h1>
  <p class="sub">Estos son sus <b>códigos de emergencia</b>: sirven para entrar si pierde el celular. Cada uno funciona <b>una sola vez</b>. ${recienActivada ? '' : 'Los anteriores ya no sirven.'}</p>
  <div class="mensaje aviso">Escríbalos en papel AHORA y guárdelos con el papel de la frase de la llave maestra (no en el PC ni en el celular). No se vuelven a mostrar.</div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:14px 0">${codigos.map((c) => `<span class="credencial" style="text-align:center">${e(c)}</span>`).join('')}</div>
  <a class="boton" href="/panel">Ya los anoté</a>
</div>`)
}

export function paginaRespaldos(lista) {
  const filas = (lista || []).map((r) => `<tr><td>${e(r.clave.slice(9, 25).replace('T', ' '))}</td><td>${e(r.motivo || '')}</td><td>${e(r.acueductos ?? '')}</td><td><a class="boton claro chico" href="/panel/respaldos?descargar=${encodeURIComponent(r.clave)}">Descargar</a></td></tr>`).join('')
  return plantilla('Copias del panel', `
<p><a href="/panel">← Acueductos</a></p>
<div class="caja">
  <h1>Copias de seguridad del panel</h1>
  <p class="sub">Cada lunes se guarda sola una copia de las cuentas, PC e historial (se conservan las últimas 12). Descargue una de vez en cuando y guárdela en su PC: si algún día se borra algo, se puede restaurar.</p>
  ${lista === null ? '<div class="mensaje mal">El almacén de copias no está configurado: vuelva a publicar con servidor-licencias/desplegar.sh.</div>' : ''}
  <form method="post" action="/panel/respaldos"><button class="boton" type="submit">Hacer una copia ahora</button></form>
  <table style="margin-top:14px"><thead><tr><th>Fecha (UTC)</th><th>Motivo</th><th>Acueductos</th><th></th></tr></thead>
  <tbody>${filas || '<tr><td colspan="4" class="vacio">Todavía no hay copias.</td></tr>'}</tbody></table>
  <p class="peq">Restaurar (solo si hace falta): <code>node servidor-licencias/restaurar-respaldo.mjs archivo.json --remote</code></p>
</div>`)
}
