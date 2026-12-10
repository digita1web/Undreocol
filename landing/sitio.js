// Página pública de UndreoCol: arma los enlaces con config.js y envía el formulario.
(function () {
  'use strict'
  var c = window.UNDREOCOL || {}
  var $ = function (id) { return document.getElementById(id) }

  // Año del pie
  $('anio').textContent = String(new Date().getFullYear())

  // Borde de la barra al bajar
  var barra = $('barra')
  var alBajar = function () { barra.classList.toggle('con-borde', window.scrollY > 8) }
  window.addEventListener('scroll', alBajar, { passive: true }); alBajar()

  // Descarga y enlaces legales
  if (c.descarga) $('boton-descarga').href = c.descarga
  if (c.versiones) $('enlace-versiones').href = c.versiones

  // Versión que baja el botón («Versión 2026.12.05-4 · 6 de diciembre de 2026 · 99 MB»): la etiqueta
  // completa, para distinguir varias versiones del mismo día. Si GitHub no responde, no se muestra
  // nada: el botón funciona igual.
  var textoVersion = $('version-descarga')
  var pedirJson = function (url) {
    return fetch(url, { headers: { Accept: 'application/vnd.github+json' } })
      .then(function (r) { if (!r.ok) throw new Error('version'); return r.json() })
  }
  // Instaladores publicados antes de «Publicación:»: se toma la etiqueta de la última versión,
  // solo si es del mismo armado (su texto trae la misma «AAAA.MM.DD-commit»).
  var etiquetaDe = function (info) {
    var p = /Publicación:\s*v?(\d{4}\.\d{2}\.\d{2}(?:-\d+)?)/.exec(info.body || '')
    if (p) return Promise.resolve(p[1])
    var v = /Versión:\s*(\d{4}\.\d{2}\.\d{2})(-[0-9a-f]{7,40})?/.exec(info.body || '')
    if (!v) return Promise.resolve(null)
    if (!v[2] || !c.ultimaVersion) return Promise.resolve(v[1])
    return pedirJson(c.ultimaVersion)
      .then(function (ultima) {
        var t = /^v?(\d{4}\.\d{2}\.\d{2}(?:-\d+)?)$/.exec(ultima.tag_name || '')
        return t && (ultima.body || '').indexOf(v[1] + v[2]) !== -1 ? t[1] : v[1]
      })
      .catch(function () { return v[1] })
  }
  // App del lector (APK): el botón solo aparece si el archivo ya está en la publicación (nunca un enlace roto).
  // Se muestra su huella SHA-256 para que el administrador la compare con la de «Conectar un celular».
  var mostrarHuella = function (bloque, valor, hash) {
    if (!hash || !$(bloque)) return
    $(valor).textContent = hash
    $(bloque).hidden = false
  }
  // «Versión X · fecha · peso» de un archivo de la publicación fija (lo que baja el botón hoy).
  var textoArchivo = function (etiqueta, asset, decimales) {
    var partes = []
    if (etiqueta) partes.push('Versión ' + etiqueta)
    var fecha = asset && asset.updated_at ? new Date(asset.updated_at) : null
    if (fecha && !isNaN(fecha.getTime())) partes.push(fecha.toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' }))
    if (asset && asset.size) partes.push((decimales ? Math.round(asset.size / 1048576 * 10) / 10 : Math.round(asset.size / 1048576)) + ' MB')
    return partes.join(' · ')
  }
  var buscar = function (info, nombre) { return (info.assets || []).filter(function (a) { return a.name === nombre })[0] }
  var huellaDe = function (asset) { var m = /^sha256:([0-9a-f]{64})$/.exec((asset && asset.digest) || ''); return m && m[1] }
  // Las dos tarjetas salen de la MISMA publicación «instalador»: cada versión nueva que se publique
  // cambia sola la versión, la fecha, el peso y la huella. La app del lector solo aparece si el APK
  // ya está en la publicación (nunca un enlace roto).
  var pintar = function (info, etiqueta) {
    var exe = buscar(info, 'UndreoCol-Instalador.exe')
    var textoExe = textoArchivo(etiqueta, exe, false)
    if (textoExe) { textoVersion.textContent = textoExe; textoVersion.hidden = false }
    mostrarHuella('huella-exe', 'huella-exe-valor', huellaDe(exe))
    var apk = buscar(info, 'UndreoCol-Lector.apk')
    if (!apk || !c.descargaApk || !$('bloque-apk')) return
    $('boton-apk').href = c.descargaApk
    var textoApk = textoArchivo(etiqueta, apk, true)
    if (textoApk) { $('version-apk').textContent = textoApk; $('version-apk').hidden = false }
    mostrarHuella('huella-apk-bloque', 'huella-apk-valor', huellaDe(apk))
    $('bloque-apk').hidden = false
  }
  if (c.infoDescarga && textoVersion && window.fetch) {
    pedirJson(c.infoDescarga)
      .then(function (info) {
        return etiquetaDe(info).catch(function () { return null }).then(function (etiqueta) { pintar(info, etiqueta) })
      })
      .catch(function () { /* sin versión visible; la descarga sigue funcionando */ })
  }
  // Botón «Copiar» de las huellas SHA-256
  Array.prototype.forEach.call(document.querySelectorAll('[data-copiar]'), function (b) {
    b.addEventListener('click', function () {
      var texto = $(b.getAttribute('data-copiar')).textContent
      var listo = function () { b.textContent = 'Copiado'; setTimeout(function () { b.textContent = 'Copiar' }, 1800) }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texto).then(listo, function () {})
    })
  })
  if (c.avisoLegal) $('enlace-aviso').href = c.avisoLegal
  if (c.licencia) $('enlace-licencia').href = c.licencia

  // Canales de contacto: solo se muestran los que tienen dato
  var hayCanal = false
  var whatsapp = String(c.whatsapp || '').replace(/\D/g, '')
  if (whatsapp.length >= 10) {
    var mensaje = 'Hola, quiero información sobre UndreoCol para mi acueducto.'
    $('canal-whatsapp').href = 'https://wa.me/' + whatsapp + '?text=' + encodeURIComponent(mensaje)
    $('texto-whatsapp').textContent = '+' + whatsapp.replace(/^(\d{2})(\d{3})(\d{3})(\d+)$/, '$1 $2 $3 $4')
    $('canal-whatsapp').hidden = false
    hayCanal = true
  }
  var correo = String(c.correo || '').trim()
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) {
    $('canal-correo').href = 'mailto:' + correo + '?subject=' + encodeURIComponent('UndreoCol para mi acueducto')
    $('texto-correo').textContent = correo
    $('canal-correo').hidden = false
    hayCanal = true
  }

  // Formulario (Formspree): sin ID configurado no se muestra
  var formulario = $('formulario')
  var idFormulario = String(c.formspree || '').trim()
  if (/^[A-Za-z0-9]+$/.test(idFormulario)) {
    formulario.action = 'https://formspree.io/f/' + idFormulario
    formulario.hidden = false
    hayCanal = true
  }
  if (!hayCanal) $('sin-canales').hidden = false

  var estado = $('formulario-estado')
  formulario.addEventListener('submit', function (evento) {
    evento.preventDefault()
    var faltan = false
    Array.prototype.forEach.call(formulario.querySelectorAll('[required]'), function (campo) {
      var vacio = !campo.value.trim()
      campo.setAttribute('aria-invalid', vacio ? 'true' : 'false')
      if (vacio) faltan = true
    })
    if (faltan) {
      estado.className = 'formulario-estado error'
      estado.textContent = 'Complete los campos marcados en rojo.'
      return
    }
    var boton = formulario.querySelector('button[type=submit]')
    boton.disabled = true
    estado.className = 'formulario-estado'
    estado.textContent = 'Enviando...'
    fetch(formulario.action, { method: 'POST', body: new FormData(formulario), headers: { Accept: 'application/json' } })
      .then(function (respuesta) {
        if (!respuesta.ok) throw new Error('envio')
        formulario.reset()
        estado.className = 'formulario-estado ok'
        estado.textContent = '¡Gracias! Recibimos sus datos y le escribiremos pronto.'
      })
      .catch(function () {
        estado.className = 'formulario-estado error'
        estado.textContent = 'No se pudo enviar. Revise su conexión o escríbanos por WhatsApp o correo.'
      })
      .then(function () { boton.disabled = false })
  })
})()
