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

  // Descarga del instalador: publicación fija «instalador» de Releases (scripts/publicar_version.sh
  // lo reemplaza cuando cambia la instalación; el sistema se pone al día solo después de instalar).
  descarga: 'https://github.com/digita1web/Undreocol/releases/download/instalador/UndreoCol-Instalador.exe',

  // Página con todas las versiones y sus huellas SHA-256.
  versiones: 'https://github.com/digita1web/Undreocol/releases',

  // Aviso legal y licencia (en el repositorio).
  avisoLegal: 'https://github.com/digita1web/Undreocol/blob/acueducto-colombia/AVISO-LEGAL.md',
  licencia: 'https://github.com/digita1web/Undreocol/blob/acueducto-colombia/LICENSE',
};
