<?php

/**
 * Emparejamiento del celular del lector (APK) con este servidor.
 *
 * `ca_archivo`: certificado raíz de la red local (el mismo que se baja en http://IP/ca.crt).
 * Su huella SHA-256 va en el código QR; la app solo confía en un certificado con esa huella.
 * El instalador lo escribe en el .env (UNDREOCOL_CA_ARCHIVO). Vacío = sin APK de lector.
 *
 * `url_publica`: dirección pública del acueducto con certificado PÚBLICO (Camino B, túnel de
 * Cloudflare), p. ej. https://limonar.undreocol.com. Si es válida, el QR lleva esta dirección y
 * NO lleva huella: el celular confía en el certificado como en cualquier sitio. Solo se acepta un
 * subdominio de `dominio_publico` (el mismo que la app tiene fijo); cualquier otro valor se ignora.
 */
return [
    'ca_archivo' => (string) env('UNDREOCOL_CA_ARCHIVO', ''),
    'url_publica' => (string) env('UNDREOCOL_URL_PUBLICA', ''),
    // Fijo a propósito (no sale del .env): la app del lector solo acepta este dominio.
    'dominio_publico' => 'undreocol.com',
    // Minutos que vale un código de emparejamiento (de un solo uso).
    'minutos_vigencia' => (int) env('EMPAREJAMIENTO_MINUTOS', 15),
];
