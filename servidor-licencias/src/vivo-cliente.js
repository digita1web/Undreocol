// JavaScript del navegador para el Centro de control en vivo (se entrega dentro de la página, con nonce).
// Va como texto: no puede contener comillas invertidas ni «${».
export const VIVO_CLIENTE = String.raw`
(function () {
  'use strict';
  var datos = JSON.parse(document.getElementById('datos').textContent);
  var EN_LINEA = 25 * 60 * 1000;
  var acueductos = datos.acueductos, vivo = datos.vivo || {}, hoy = datos.hoy;
  var desfase = datos.ahora - Date.now();
  var filtro = 'todos', busca = '', feed = [], ws = null, wsAbierto = false, intentos = 0, pendiente = null, refetch = null;
  var $ = function (id) { return document.getElementById(id); };
  var ahora = function () { return Date.now() + desfase; };
  var MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fecha(iso) { if (!/^\d{4}-\d{2}-\d{2}/.test(iso || '')) return '—'; var p = iso.slice(0, 10).split('-'); return Number(p[2]) + ' ' + MESES[Number(p[1]) - 1] + ' ' + p[0]; }
  function dias(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }
  function hace(ms) {
    var m = Math.round(ms / 60000);
    if (m < 1) return 'ahora mismo';
    if (m < 60) return 'hace ' + m + ' min';
    var h = Math.round(m / 60);
    if (h < 48) return 'hace ' + h + ' h';
    return 'hace ' + Math.round(h / 24) + ' días';
  }
  function utc(txt) { return txt ? Date.parse(String(txt).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(txt) ? '' : 'Z')) : null; }
  function json(t) { try { return t ? JSON.parse(t) : null; } catch (e) { return null; } }

  // Lo último que se sabe de cada acueducto: lo en vivo manda sobre lo guardado.
  function datosDe(a) {
    var e = vivo[a.inst_id];
    var t = { equipo: a.equipo, version: a.version, ultima_copia: a.ultima_copia, disco: a.disco_gb, uso: json(a.uso), copias: json(a.copias), ts: utc(a.ultima_conexion) };
    if (e) { t.version = e.v; t.ultima_copia = e.uc; t.disco = e.d; t.uso = json(e.u) || t.uso; t.copias = json(e.cp) || t.copias; t.ts = e.ts; }
    return t;
  }
  function conexion(a, t) {
    if (!a.inst_id) return { clase: 'gris', texto: 'Sin activar', orden: 3 };
    if (!t.ts) return { clase: 'gris', texto: 'Sin reporte', orden: 3 };
    var edad = ahora() - t.ts;
    if (edad < EN_LINEA) return { clase: 'ok', texto: 'En línea', sub: hace(edad), linea: true, orden: 0 };
    return { clase: edad > 7 * 86400000 ? 'mal' : 'aviso', texto: 'Sin conexión', sub: hace(edad), fuera: true, orden: 2 };
  }
  function licencia(a) {
    if (a.estado === 'suspendido') return { clase: 'mal', texto: 'Suspendida', alerta: 2 };
    var n = dias(hoy, a.vence);
    if (n < 0) return { clase: 'mal', texto: 'Vencida hace ' + (-n) + ' d', alerta: 2 };
    if (n <= 15) return { clase: 'aviso', texto: 'Vence en ' + n + ' d', alerta: 1 };
    return { clase: 'ok', texto: 'Vigente · ' + n + ' d', alerta: 0 };
  }
  function copia(t) {
    if (t.ultima_copia == null) return { clase: 'mal', texto: 'Sin copias', alerta: 2 };
    var h = (ahora() - utc(t.ultima_copia)) / 3600000;
    if (h > 72) return { clase: 'mal', texto: 'hace ' + Math.round(h / 24) + ' d', alerta: 2 };
    if (h > 36) return { clase: 'aviso', texto: 'hace ' + Math.round(h) + ' h', alerta: 1 };
    return { clase: 'ok', texto: hace(h * 3600000), alerta: 0 };
  }
  function disco(t) {
    if (t.disco == null) return { clase: 'gris', texto: '—', alerta: 0 };
    if (t.disco < 2) return { clase: 'mal', texto: t.disco + ' GB', alerta: 2 };
    if (t.disco < 5) return { clase: 'aviso', texto: t.disco + ' GB', alerta: 1 };
    return { clase: 'ok', texto: t.disco + ' GB', alerta: 0 };
  }
  function fechaVersion(v) { var m = /^(\d{4})\.(\d{2})\.(\d{2})/.exec(v || ''); return m ? m[1] + m[2] + m[3] : null; }

  function calcular() {
    var ultima = '';
    acueductos.forEach(function (a) { var f = fechaVersion(datosDe(a).version); if (f && f > ultima) ultima = f; });
    return acueductos.map(function (a) {
      var t = datosDe(a), c = conexion(a, t), l = licencia(a), cp = a.inst_id ? copia(t) : null, d = a.inst_id ? disco(t) : null;
      var motivos = [], peso = 0;
      function aviso(m, nivel) { motivos.push({ texto: m, nivel: nivel }); peso = Math.max(peso, nivel); }
      if (l.alerta) aviso('Licencia: ' + l.texto.toLowerCase(), l.alerta);
      if (!a.inst_id) aviso('Cuenta creada y todavía sin instalar', 1);
      else {
        if (c.fuera) { var edad = ahora() - t.ts; if (edad > 86400000) aviso('Sin conexión ' + hace(edad).replace('hace ', 'desde hace '), edad > 7 * 86400000 ? 2 : 1); }
        if (cp && cp.alerta) aviso('Copias de seguridad: ' + (cp.texto === 'Sin copias' ? 'ninguna' : cp.texto), cp.alerta);
        if (d && d.alerta) aviso('Poco espacio en disco: ' + d.texto, d.alerta);
        var fv = fechaVersion(t.version);
        if (fv && ultima && fv < ultima) aviso('Versión desactualizada (' + t.version + ')', 1);
      }
      return { a: a, t: t, c: c, l: l, cp: cp, d: d, motivos: motivos, peso: peso, desactualizada: !!(fechaVersion(t.version) && ultima && fechaVersion(t.version) < ultima) };
    });
  }

  function pintar() {
    var filas = calcular();
    var lineas = filas.filter(function (f) { return f.c.linea; }).length;
    var fuera = filas.filter(function (f) { return f.c.fuera; }).length;
    var atencion = filas.filter(function (f) { return f.peso > 0; });
    var porVencer = filas.filter(function (f) { return f.l.alerta > 0; }).length;
    var susc = 0; filas.forEach(function (f) { if (f.t.uso && f.t.uso.suscriptores) susc += f.t.uso.suscriptores; });
    $('kpis').innerHTML =
      kpi('Acueductos', filas.length, 'registrados', '') +
      kpi('En línea ahora', lineas, 'conectados hace menos de 25 min', lineas ? 'ok' : '') +
      kpi('Sin conexión', fuera, 'no han reportado', fuera ? 'aviso' : '') +
      kpi('Requieren atención', atencion.length, 'ver la lista de abajo', atencion.length ? 'mal' : 'ok') +
      kpi('Licencias por vencer', porVencer, 'vencen en 15 días o ya vencieron', porVencer ? 'aviso' : '') +
      kpi('Suscriptores', susc.toLocaleString('es-CO'), 'sumando todos los acueductos', '');

    var lista = atencion.slice().sort(function (x, y) { return y.peso - x.peso || x.a.nombre.localeCompare(y.a.nombre); });
    $('atencion').innerHTML = lista.length
      ? lista.map(function (f) { return '<li class="aten ' + (f.peso > 1 ? 'mal' : 'aviso') + '"><a href="/panel/acueducto/' + f.a.id + '"><b>' + esc(f.a.nombre) + '</b></a><span>' + f.motivos.map(function (m) { return esc(m.texto); }).join(' · ') + '</span></li>'; }).join('')
      : '<li class="aten ok"><span>Todo en orden: ningún acueducto necesita atención.</span></li>';

    var q = busca.toLowerCase();
    var visibles = filas.filter(function (f) {
      if (filtro === 'linea' && !f.c.linea) return false;
      if (filtro === 'fuera' && !f.c.fuera) return false;
      if (filtro === 'atencion' && !f.peso) return false;
      return !q || (f.a.nombre + ' ' + f.a.correo + ' ' + (f.a.nit || '') + ' ' + (f.t.equipo || '')).toLowerCase().indexOf(q) >= 0;
    }).sort(function (x, y) { return y.peso - x.peso || x.c.orden - y.c.orden || x.a.nombre.localeCompare(y.a.nombre); });

    $('tbody').innerHTML = visibles.length ? visibles.map(fila).join('') : '<tr><td colspan="8" class="vacio">' + (filas.length ? 'Ningún acueducto coincide con el filtro.' : 'Todavía no hay acueductos. Cree el primero con «Nuevo acueducto».') + '</td></tr>';
    ['todos', 'linea', 'fuera', 'atencion'].forEach(function (k) { $('f-' + k).classList.toggle('activo', filtro === k); });
    $('f-linea').firstElementChild.textContent = lineas; $('f-fuera').firstElementChild.textContent = fuera; $('f-atencion').firstElementChild.textContent = atencion.length; $('f-todos').firstElementChild.textContent = filas.length;
    $('actualizado').textContent = 'Actualizado ' + new Date(ahora()).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
  function kpi(titulo, valor, nota, clase) { return '<div class="kpi ' + clase + '"><span>' + esc(titulo) + '</span><b>' + esc(valor) + '</b><small>' + esc(nota) + '</small></div>'; }
  function fila(f) {
    var a = f.a, uso = f.t.uso;
    return '<tr>' +
      '<td data-e="Acueducto"><a href="/panel/acueducto/' + a.id + '"><b>' + esc(a.nombre) + '</b></a><br><span class="peq">' + esc(a.correo) + '</span></td>' +
      '<td data-e="Conexión"><span class="punto ' + f.c.clase + (f.c.linea ? ' latir' : '') + '"></span><b>' + esc(f.c.texto) + '</b>' + (f.c.sub ? '<br><span class="peq">' + esc(f.c.sub) + '</span>' : '') + (f.t.equipo ? '<br><span class="peq">' + esc(f.t.equipo) + '</span>' : '') + '</td>' +
      '<td data-e="Licencia"><span class="etq ' + f.l.clase + '">' + esc(f.l.texto) + '</span><br><span class="peq">hasta ' + fecha(a.vence) + '</span></td>' +
      '<td data-e="Versión">' + (f.t.version ? esc(f.t.version) + (f.desactualizada ? '<br><span class="etq aviso">desactualizada</span>' : '') : '<span class="peq">—</span>') + '</td>' +
      '<td data-e="Copias">' + (f.cp ? '<span class="etq ' + f.cp.clase + '">' + esc(f.cp.texto) + '</span>' : '') + '</td>' +
      '<td data-e="Disco">' + (f.d ? '<span class="etq ' + f.d.clase + '">' + esc(f.d.texto) + '</span>' : '') + '</td>' +
      '<td data-e="Uso">' + (uso ? '<span class="peq">' + (uso.suscriptores != null ? uso.suscriptores + (uso.suscriptores === 1 ? ' suscriptor' : ' suscriptores') : '') + (uso.lectores != null ? '<br>' + uso.lectores + (uso.lectores === 1 ? ' lector' : ' lectores') : '') + (uso.lecturas_mes != null ? '<br>' + uso.lecturas_mes + (uso.lecturas_mes === 1 ? ' lectura este mes' : ' lecturas este mes') : '') + '</span>' : '<span class="peq">—</span>') + '</td>' +
      '<td><a class="boton claro chico" href="/panel/acueducto/' + a.id + '">Abrir</a></td></tr>';
  }

  var TEXTOS = {
    'volvio': 'volvió a conectarse', 'primer-latido': 'se conectó por primera vez', 'activacion': 'se activó en un PC', 'renovado': 'se renovó',
    'suspendido': 'fue suspendido', 'reactivado': 'fue reactivado', 'creado': 'fue creado', 'pc-liberado': 'liberó su PC', 'clave-restablecida': 'recibió una contraseña nueva',
    'activacion-rechazada': 'intento de activación rechazado', 'licencia-sin-internet': 'descargó la licencia sin internet'
  };
  function evento(m) {
    var a = acueductos.filter(function (x) { return x.id === m.a; })[0];
    var texto = TEXTOS[m.tipo]; if (!texto) return;
    feed.unshift({ ts: m.ts, texto: (a ? a.nombre : 'Acueducto') + ' ' + texto, clase: /rechazado|suspendido/.test(m.tipo) ? 'mal' : (m.tipo === 'volvio' ? 'ok' : '') });
    feed = feed.slice(0, 12);
    $('feed').innerHTML = feed.map(function (x) { return '<li class="' + x.clase + '"><time>' + new Date(x.ts).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' }) + '</time> ' + esc(x.texto) + '</li>'; }).join('');
    $('feed-vacio').hidden = true;
  }

  function programar() { if (pendiente) return; pendiente = setTimeout(function () { pendiente = null; pintar(); }, 200); }
  function recargar() {
    clearTimeout(refetch);
    refetch = setTimeout(function () {
      fetch('/panel/estado.json', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
        if (!d) return; acueductos = d.acueductos; vivo = d.vivo || vivo; hoy = d.hoy; desfase = d.ahora - Date.now(); programar();
      }).catch(function () {});
    }, 400);
  }
  function estadoWs(clase, texto) { var el = $('envivo'); el.className = 'envivo ' + clase; el.lastElementChild.textContent = texto; }

  function conectar() {
    var url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/panel/vivo';
    try { ws = new WebSocket(url); } catch (e) { return reintentar(); }
    ws.onopen = function () { wsAbierto = true; intentos = 0; estadoWs('ok', 'En vivo'); };
    ws.onmessage = function (ev) {
      var m = json(ev.data); if (!m) return;
      if (m.t === 'estado') { vivo = m.vivo || {}; desfase = m.ahora - Date.now(); programar(); }
      else if (m.t === 'latido') { vivo[m.inst] = { a: m.a, ts: m.ts, v: m.v, uc: m.uc, cp: m.cp, d: m.d, u: m.u }; programar(); }
      else if (m.t === 'evento') { evento(m); if (m.tipo !== 'volvio' && m.tipo !== 'primer-latido') recargar(); else programar(); }
    };
    ws.onclose = function () { wsAbierto = false; reintentar(); };
    ws.onerror = function () { try { ws.close(); } catch (e) {} };
  }
  function reintentar() {
    estadoWs('aviso', 'Reconectando…');
    intentos++;
    setTimeout(conectar, Math.min(30000, 1000 * Math.pow(2, Math.min(intentos, 5))));
  }

  $('buscar').addEventListener('input', function (e) { busca = e.target.value; pintar(); });
  ['todos', 'linea', 'fuera', 'atencion'].forEach(function (k) { $('f-' + k).addEventListener('click', function () { filtro = k; pintar(); }); });
  setInterval(function () { if (ws && wsAbierto) { try { ws.send('ping'); } catch (e) {} } }, 30000);
  setInterval(pintar, 20000);                                   // las edades («hace 3 min») avanzan solas
  setInterval(function () { if (!wsAbierto) recargar(); }, 60000); // sin WebSocket: se consulta cada minuto
  pintar();
  conectar();
})();
`
