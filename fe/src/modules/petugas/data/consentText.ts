/**
 * Texto de la autorización de datos personales (Ley 1581 de 2012) que el lector
 * lee en voz alta. Si se cambia una sola palabra, hay que subir la versión
 * (y agregarla a CustomerConsent::TEXT_VERSIONS en el servidor): cada firma
 * guarda la versión que el suscriptor escuchó.
 */
export const CONSENT_TEXT_VERSION = 'v1'

export function consentText(customerName: string, organizationName?: string) {
  const entity = organizationName?.trim() ? `el acueducto ${organizationName.trim()}` : 'el acueducto'
  return [
    `Yo, ${customerName}, autorizo a ${entity} a guardar mi celular y/o correo para enviarme mi recibo de agua y avisos del servicio.`,
    'Mis datos no se venden ni se comparten. Puedo consultarlos, corregirlos o pedir que los borren cuando quiera en la oficina del acueducto.',
    'La política completa de datos está disponible en la oficina.',
  ]
}
