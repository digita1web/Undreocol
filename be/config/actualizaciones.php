<?php

/*
| Actualizaciones automáticas (OTA) de UndreoCol.
| Cada versión publicada en GitHub Releases trae, además del instalador:
|   UndreoCol-Actualizacion.json  manifiesto FIRMADO con la llave maestra del proveedor
|   UndreoCol-Actualizacion.zip   el paquete (solo el programa, sin PHP/Caddy/restic)
| El PC solo instala lo que esté firmado con una de las llaves de licencia.claves_publicas
| y cuya huella SHA-256 coincida con la del manifiesto. Gratis: GitHub sirve los archivos.
*/
return [
    // Carpeta de descarga. Vacío = actualizaciones desactivadas.
    'origen' => rtrim((string) env('UNDREOCOL_ACTUALIZACIONES', 'https://github.com/digita1web/Undreocol/releases/latest/download'), '/'),

    // Cada cuánto se revisa si hay versión nueva (una consulta pequeña a GitHub).
    'revisar_cada_horas' => 6,

    // Ventana de la actualización automática nocturna (hora de Colombia): de 1:00 a 4:59 a. m.
    'noche_desde' => 1,
    'noche_hasta' => 5,

    // «Descargar versión nueva» baja el paquete en pedazos de este tamaño: cada pedazo cabe en
    // una petición (máx. 60 s) aun con internet lento, y si se corta sigue donde iba.
    'bloque_descarga' => 2 * 1024 * 1024,

    // Tarea de Windows que instala; «Instalar ahora» la arranca al momento (vacío = esperar a que corra sola).
    'tarea_windows' => env('UNDREOCOL_TAREA_ACTUALIZACION', 'UndreoCol - Actualizaciones'),

    // Tamaño máximo aceptado del paquete (protección: no llenar el disco).
    'tamano_maximo' => 300 * 1024 * 1024,
];
