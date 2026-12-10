<?php

/*
| Licencia de UndreoCol (software propietario de Mateo Castro).
| Cada acueducto recibe una clave firmada (Ed25519) con su nombre y fecha de
| vencimiento; se valida SIN internet con estas llaves PÚBLICAS. La llave
| privada vive solo en el PC del proveedor (scripts/licencias/licencia.php).
*/
return [
    'claves_publicas' => array_values(array_filter([
        'UQboI9uLD0d7DQ7x6ZdfLwm3cEwKRtRYvUzrGn362pA',
        // SOLO pruebas (scripts/e2e_actualizacion.mjs): una llave temporal extra. Con
        // APP_ENV=production (todo PC instalado) se ignora siempre.
        env('APP_ENV') !== 'production' ? (string) env('LICENCIA_CLAVE_PRUEBA', '') : '',
    ])),

    // Días antes del vencimiento en que empieza el aviso, y días de gracia
    // después (todo funciona); pasada la gracia, el sistema queda en solo consulta.
    'dias_aviso' => 15,
    'dias_gracia' => 10,

    // Solo para desarrollo y pruebas automáticas (phpunit.xml, HARNESS). En una
    // instalación real siempre se exige la licencia.
    'exigir' => (bool) env('LICENCIA_EXIGIR', true),

    // Servidor de licencias en línea (activar con correo y contraseña, renovar solo).
    // Vacío = solo claves pegadas a mano. Lo fija el instalador (servidor-licencias/).
    'servidor' => rtrim((string) env('LICENCIA_SERVIDOR', 'https://undreocol-licencias.undreocol-servidor-licencias.workers.dev'), '/'),

    // Identificador del equipo (Windows: MachineGuid, lo escribe el instalador en el .env).
    // Junto con el identificador de la instalación ata la licencia a ESTE PC.
    'equipo' => (string) env('UNDREOCOL_EQUIPO', ''),

    // Archivo de certificados raíz (PEM) para HTTPS. Vacío = en Windows se usan los de
    // Windows (App\Support\HttpSalida); en Linux, los del sistema.
    'certificados' => (string) env('UNDREOCOL_CERTIFICADOS', ''),

    // «Sigo vivo» mientras el sistema está en USO: además de la tarea de cada 10 minutos, si alguien usa el sistema y
    // el último aviso fue hace más de `latido_uso_segundos`, el propio sistema avisa al panel del proveedor (así el
    // panel lo muestra «En línea» mientras se trabaja, aunque la tarea programada falle). Si falla, espera 10 minutos.
    'latido_al_usar' => (bool) env('LICENCIA_LATIDO_AL_USAR', true),
    'latido_uso_segundos' => 240,
    'latido_en_pruebas' => false,   // solo lo activan las pruebas automáticas que lo prueban

    // Contacto del proveedor que se muestra en los avisos.
    'contacto' => env('LICENCIA_CONTACTO', 'Mateo Castro, proveedor de UndreoCol'),
];
