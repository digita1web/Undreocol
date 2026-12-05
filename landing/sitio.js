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

  // Versión que baja el botón («Versión 2026.12.05 · 5 de diciembre de 2026»). Si GitHub no
  // responde, no se muestra nada: el botón funciona igual.
  var textoVersion = $('version-descarga')
  if (c.infoDescarga && textoVersion && window.fetch) {
    fetch(c.infoDescarga, { headers: { Accept: 'application/vnd.github+json' } })
      .then(function (r) { if (!r.ok) throw new Error('version'); return r.json() })
      .then(function (info) {
        var m = /Versión:\s*(\d{4}\.\d{2}\.\d{2})/.exec(info.body || '')
        var exe = (info.assets || []).filter(function (a) { return a.name === 'UndreoCol-Instalador.exe' })[0]
        if (!m) return
        var fecha = exe && exe.updated_at ? new Date(exe.updated_at) : null
        var texto = 'Versión ' + m[1]
        if (fecha && !isNaN(fecha.getTime())) texto += ' · ' + fecha.toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' })
        if (exe && exe.size) texto += ' · ' + Math.round(exe.size / 1048576) + ' MB'
        textoVersion.textContent = texto
        textoVersion.hidden = false
      })
      .catch(function () { /* sin versión visible; la descarga sigue funcionando */ })
  }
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
