<?php

/*
| Licencia de UndreoCol (software propietario de Mateo Castro).
| Cada acueducto recibe una clave firmada (Ed25519) con su nombre y fecha de
| vencimiento; se valida SIN internet con estas llaves PÚBLICAS. La llave
| privada vive solo en el PC del proveedor (scripts/licencias/licencia.php).
*/
return [
    'claves_publicas' => [
        'UQboI9uLD0d7DQ7x6ZdfLwm3cEwKRtRYvUzrGn362pA',
    ],

    // Días antes del vencimiento en que empieza el aviso, y días de gracia
    // después (todo funciona); pasada la gracia, el sistema queda en solo consulta.
    'dias_aviso' => 15,
    'dias_gracia' => 10,

    // Solo para desarrollo y pruebas automáticas (phpunit.xml, HARNESS). En una
    // instalación real siempre se exige la licencia.
    'exigir' => (bool) env('LICENCIA_EXIGIR', true),

    // Contacto del proveedor que se muestra en los avisos.
    'contacto' => env('LICENCIA_CONTACTO', 'Mateo Castro, proveedor de UndreoCol'),
];
