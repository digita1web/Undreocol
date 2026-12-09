<?php

/**
 * Emparejamiento del celular del lector (APK) con este servidor.
 *
 * `ca_archivo`: certificado raíz de la red local (el mismo que se baja en http://IP/ca.crt).
 * Su huella SHA-256 va en el código QR; la app solo confía en un certificado con esa huella.
 * El instalador lo escribe en el .env (UNDREOCOL_CA_ARCHIVO). Vacío = sin APK de lector.
 */
return [
    'ca_archivo' => (string) env('UNDREOCOL_CA_ARCHIVO', ''),
    // Minutos que vale un código de emparejamiento (de un solo uso).
    'minutos_vigencia' => (int) env('EMPAREJAMIENTO_MINUTOS', 15),
];
