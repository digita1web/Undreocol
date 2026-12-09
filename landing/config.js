// Datos de contacto y descarga de la página de UndreoCol.
// Es el ÚNICO archivo que hay que editar para ponerlos. Si un dato queda vacío,
// ese botón no se muestra (nunca queda un botón roto).
window.UNDREOCOL = {
  // WhatsApp con indicativo del país y sin "+" ni espacios. Ej.: '573001234567'
  whatsapp: '573170427446',

  // Correo de contacto. Ej.: 'ventas@ejemplo.com'
  correo: 'pragramademateo@gmail.com',

  // ID del formulario de Formspree (gratis, https://formspree.io): la parte final de
  // https://formspree.io/f/XXXXXXXX. Ej.: 'xyzabcde'. Los mensajes le llegan al correo.
  formspree: '',

  // Descarga del instalador: publicación fija «instalador» de Releases. scripts/publicar_version.sh
  // la reemplaza con cada versión nueva, así este enlace siempre baja la más reciente.
  descarga: 'https://github.com/digita1web/Undreocol/releases/download/instalador/UndreoCol-Instalador.exe',

  // App del lector (Android, .apk): misma publicación fija «instalador». El botón solo aparece si el
  // archivo ya está publicado (la página lo comprueba en infoDescarga). Vacío = no se muestra.
  descargaApk: 'https://github.com/digita1web/Undreocol/releases/download/instalador/UndreoCol-Lector.apk',

  // De aquí la página lee qué versión descarga el botón (la muestra debajo). Vacío = no se muestra.
  infoDescarga: 'https://api.github.com/repos/digita1web/Undreocol/releases/tags/instalador',

  // Última versión publicada: de aquí sale el número completo (ej.: 2026.12.05-4) si el instalador no lo trae.
  ultimaVersion: 'https://api.github.com/repos/digita1web/Undreocol/releases/latest',

  // Página con todas las versiones y sus huellas SHA-256.
  versiones: 'https://github.com/digita1web/Undreocol/releases',

  // Aviso legal y licencia (en el repositorio).
  avisoLegal: 'https://github.com/digita1web/Undreocol/blob/acueducto-colombia/AVISO-LEGAL.md',
  licencia: 'https://github.com/digita1web/Undreocol/blob/acueducto-colombia/LICENSE',
};
