<?php

/**
 * Herramienta del PROVEEDOR (Mateo Castro) para las licencias de UndreoCol.
 * NO va en el instalador: solo se usa en el PC del proveedor.
 *
 *   php scripts/licencias/licencia.php crear-llaves
 *       Crea la llave maestra (una sola vez). La PRIVADA queda en
 *       ~/.undreocol/licencia-privada.key y NUNCA se comparte ni se sube a git.
 *       Imprime la PÚBLICA para ponerla en be/config/licencia.php.
 *
 *   php scripts/licencias/licencia.php emitir --acueducto "Acueducto La Esperanza" --meses 12 [--desde 2026-12-01] [--nit 900123456]
 *       Imprime la clave de licencia para ese acueducto (se pega en Ajustes → Licencia
 *       o en el instalador).
 *
 *   php scripts/licencias/licencia.php ver <clave>
 *
 * Para usarlo sin comandos: scripts/licencias/gestor-licencias.sh (ventanas, con registro).
 *       Muestra qué dice una clave y si la firma es válida.
 *
 * Formato de la clave:  UNDREOCOL1.<datos en base64url>.<firma Ed25519 en base64url>
 * La firma cubre "UNDREOCOL1.<datos>". El sistema la valida sin internet.
 */

require __DIR__.'/../../be/vendor/autoload.php';

const PREFIJO = 'UNDREOCOL1';

function b64u(string $bytes): string
{
    return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
}

function de_b64u(string $texto): string|false
{
    return base64_decode(strtr($texto, '-_', '+/'), true);
}

function ruta_privada(): string
{
    $home = getenv('HOME') ?: getenv('USERPROFILE');

    return getenv('UNDREOCOL_LLAVE_PRIVADA') ?: $home.'/.undreocol/licencia-privada.key';
}

function opcion(array $argv, string $nombre, ?string $defecto = null): ?string
{
    $i = array_search('--'.$nombre, $argv, true);

    return ($i !== false && isset($argv[$i + 1])) ? $argv[$i + 1] : $defecto;
}

function salir(string $mensaje, int $codigo = 1): never
{
    fwrite($codigo === 0 ? STDOUT : STDERR, $mensaje.PHP_EOL);
    exit($codigo);
}

$accion = $argv[1] ?? '';

if ($accion === 'crear-llaves') {
    $ruta = ruta_privada();
    if (file_exists($ruta)) {
        salir("Ya existe una llave privada en $ruta. No se reemplaza (las licencias emitidas dependen de ella).");
    }
    @mkdir(dirname($ruta), 0700, true);
    $par = sodium_crypto_sign_keypair();
    file_put_contents($ruta, b64u(sodium_crypto_sign_secretkey($par)).PHP_EOL);
    chmod($ruta, 0600);
    echo "Llave privada creada en: $ruta (solo usted puede leerla).".PHP_EOL;
    echo 'HAGA UNA COPIA de ese archivo en una USB guardada bajo llave: sin ella no podrá emitir ni renovar licencias.'.PHP_EOL;
    echo 'Llave PÚBLICA (va en be/config/licencia.php):'.PHP_EOL;
    echo b64u(sodium_crypto_sign_publickey($par)).PHP_EOL;
    exit(0);
}

if ($accion === 'emitir') {
    $ruta = ruta_privada();
    if (! is_file($ruta)) {
        salir("No encuentro la llave privada ($ruta). Cree las llaves con: php scripts/licencias/licencia.php crear-llaves");
    }
    $privada = de_b64u(trim((string) file_get_contents($ruta)));
    if ($privada === false || strlen($privada) !== SODIUM_CRYPTO_SIGN_SECRETKEYBYTES) {
        salir('La llave privada está dañada.');
    }
    $acueducto = trim((string) opcion($argv, 'acueducto', ''));
    if ($acueducto === '') {
        salir('Falta --acueducto "Nombre del acueducto".');
    }
    $meses = (int) opcion($argv, 'meses', '12');
    if ($meses < 1 || $meses > 60) {
        salir('--meses debe estar entre 1 y 60.');
    }
    $desde = new DateTimeImmutable(opcion($argv, 'desde', 'today'), new DateTimeZone('America/Bogota'));
    $datos = [
        'v' => 1,
        'id' => bin2hex(random_bytes(6)),
        'acueducto' => $acueducto,
        'nit' => opcion($argv, 'nit'),
        'emitida' => (new DateTimeImmutable('today', new DateTimeZone('America/Bogota')))->format('Y-m-d'),
        'vence' => $desde->modify("+{$meses} months")->format('Y-m-d'),
    ];
    $cuerpo = PREFIJO.'.'.b64u(json_encode($datos, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    $clave = $cuerpo.'.'.b64u(sodium_crypto_sign_detached($cuerpo, $privada));
    if (in_array('--json', $argv, true)) {   // lo usa el gestor de licencias (gestor-licencias.sh)
        echo json_encode([...$datos, 'clave' => $clave], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES).PHP_EOL;
        exit(0);
    }
    echo "Acueducto: {$datos['acueducto']} · vence: {$datos['vence']} · id: {$datos['id']}".PHP_EOL;
    echo PHP_EOL.$clave.PHP_EOL;
    exit(0);
}

if ($accion === 'firmar-actualizacion') {
    // Manifiesto de una actualización automática (lo usa construir_instalador.sh):
    //   php scripts/licencias/licencia.php firmar-actualizacion <paquete.zip> --version V --orden N [--notas "..."]
    // Prefijo distinto al de las licencias: una firma nunca sirve para lo otro.
    $zip = $argv[2] ?? '';
    $ruta = ruta_privada();
    if (! is_file($zip)) {
        salir("No existe el paquete: $zip");
    }
    if (! is_file($ruta)) {
        salir("No está la llave privada en $ruta: no se puede firmar la actualización.");
    }
    $version = (string) opcion($argv, 'version', '');
    $orden = (int) opcion($argv, 'orden', '0');
    if ($version === '' || $orden < 1) {
        salir('Faltan --version y --orden.');
    }
    $privada = de_b64u(trim((string) file_get_contents($ruta)));
    $datos = [
        'v' => 1, 'version' => $version, 'orden' => $orden, 'archivo' => 'UndreoCol-Actualizacion.zip',
        'sha256' => hash_file('sha256', $zip), 'tamano' => filesize($zip),
        'fecha' => (new DateTimeImmutable('now', new DateTimeZone('America/Bogota')))->format('Y-m-d'),
        'notas' => (string) opcion($argv, 'notas', 'Mejoras y correcciones.'),
    ];
    $cuerpo = 'UNDREOCOLACT1.'.b64u(json_encode($datos, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    echo $cuerpo.'.'.b64u(sodium_crypto_sign_detached($cuerpo, $privada)).PHP_EOL;
    exit(0);
}

if ($accion === 'ver') {
    $clave = trim($argv[2] ?? '');
    $partes = explode('.', $clave);
    if (count($partes) !== 3 || $partes[0] !== PREFIJO) {
        salir('No es una clave de UndreoCol.');
    }
    $datos = json_decode((string) de_b64u($partes[1]), true);
    echo json_encode($datos, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE).PHP_EOL;
    $config = require __DIR__.'/../../be/config/licencia.php';
    $firma = de_b64u($partes[2]);
    $ok = false;
    foreach ($config['claves_publicas'] as $publica) {
        $pub = de_b64u($publica);
        if ($firma !== false && $pub !== false && strlen($pub) === SODIUM_CRYPTO_SIGN_PUBLICKEYBYTES
            && sodium_crypto_sign_verify_detached($firma, $partes[0].'.'.$partes[1], $pub)) {
            $ok = true;
        }
    }
    echo $ok ? 'Firma VÁLIDA.'.PHP_EOL : 'Firma NO válida.'.PHP_EOL;
    exit($ok ? 0 : 1);
}

salir("Uso:\n  php scripts/licencias/licencia.php crear-llaves\n  php scripts/licencias/licencia.php emitir --acueducto \"Nombre\" --meses 12 [--desde AAAA-MM-DD] [--nit N]\n  php scripts/licencias/licencia.php ver <clave>\n  php scripts/licencias/licencia.php firmar-actualizacion <paquete.zip> --version V --orden N [--notas \"...\"]");
