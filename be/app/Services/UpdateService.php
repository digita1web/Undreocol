<?php

namespace App\Services;

use App\Models\Setting;
use App\Support\HttpSalida;
use App\Support\UpdateVersion;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;

/**
 * Actualizaciones automáticas (OTA).
 *
 * Reparto del trabajo:
 * - Aquí (PHP): buscar la versión nueva, verificar la FIRMA del manifiesto, descargar el
 *   paquete y comprobar su huella; decidir si toca actualizar (pedido del administrador o
 *   modo automático de noche) y guardar el resultado.
 * - scripts\actualizar-en-linea.ps1 (tarea programada de Windows, cada 10 minutos, como
 *   SYSTEM): pregunta aquí con `undreocol:actualizacion --preparar`, descomprime y ejecuta
 *   el MISMO actualizar.ps1 de siempre (copia previa, migraciones, comprobación y vuelta
 *   atrás sola si algo falla), y avisa el resultado con `--terminar`.
 */
class UpdateService
{
    public const SETTING = 'actualizaciones';

    public const PREFIJO = 'UNDREOCOLACT1';

    private const HORAS_EN_CURSO = 3;

    public function enabled(): bool
    {
        return config('actualizaciones.origen') !== '';
    }

    /** Estado para la pantalla de Ajustes. */
    public function state(): array
    {
        $g = $this->stored();
        $instalada = UpdateVersion::installed();
        $disponible = $g['disponible'] ?? null;
        if ($disponible && (int) $disponible['orden'] <= $instalada['orden']) {
            $disponible = null;   // ya se instaló (p. ej. con el instalador .exe)
        }

        return [
            'activas' => $this->enabled(),
            'instalada' => $instalada['version'],
            'disponible' => $disponible ? [
                'version' => $disponible['version'], 'fecha' => $disponible['fecha'] ?? null,
                'notas' => $disponible['notas'] ?? '', 'tamano' => (int) ($disponible['tamano'] ?? 0),
            ] : null,
            // Avance de «Descargar versión nueva» (por pedazos; sigue donde iba si se corta).
            'descarga' => $disponible ? [
                'descargados' => $this->bytesDescargados($disponible),
                'total' => (int) $disponible['tamano'],
                'lista' => $this->descargaLista($disponible),
            ] : null,
            'automatica' => (bool) ($g['automatica'] ?? false),
            'solicitada' => (bool) ($g['solicitada'] ?? false),
            // La tarea de Windows se arrancó al momento (no hubo que esperar hasta 10 minutos).
            'iniciada' => ! empty($g['iniciada_en']) && ! empty($g['solicitada']),
            'en_curso' => $this->enCurso($g),
            'revisado' => $g['revisado'] ?? null,
            // La última versión publicada, aunque no sea más nueva que la instalada: así el
            // administrador ve las dos y sabe que está al día (no solo que «no salió nada»).
            'ultima' => isset($g['ultima']['version']) ? ['version' => $g['ultima']['version'], 'fecha' => $g['ultima']['fecha'] ?? null] : null,
            'error' => $g['error'] ?? null,
            'resultado' => $g['resultado'] ?? null,
            'ventana' => sprintf('%d:00 a %d:59 a. m.', config('actualizaciones.noche_desde'), (int) config('actualizaciones.noche_hasta') - 1),
        ];
    }

    /** Revisa si hay versión nueva (solo cada N horas, salvo $forzar). Nunca lanza error. */
    public function check(bool $forzar = false): array
    {
        if (! $this->enabled()) {
            return $this->state();
        }
        $g = $this->stored();
        $ultima = isset($g['revisado']) ? strtotime((string) $g['revisado']) : 0;
        if (! $forzar && $ultima > now()->subHours((int) config('actualizaciones.revisar_cada_horas'))->getTimestamp()) {
            return $this->state();
        }
        try {
            // «…/releases/latest/download/archivo» redirige a «…/releases/download/vX/archivo». Se lee
            // esa redirección para fijar la publicación EXACTA: el paquete se baja de ahí aunque
            // mientras tanto salga otra versión (si no, los pedazos podrían mezclarse).
            $url = config('actualizaciones.origen').'/UndreoCol-Actualizacion.json';
            $base = config('actualizaciones.origen');
            $respuesta = $this->pedir(fn (bool $sinVerificar) => $this->cliente(15, $sinVerificar)->withoutRedirecting()->get($url));
            $destino = (string) $respuesta->header('Location');
            if ($respuesta->redirect() && preg_match('#^https://[^\s]+/UndreoCol-Actualizacion\.json$#', $destino)) {
                $base = substr($destino, 0, strrpos($destino, '/'));
                $respuesta = $this->pedir(fn (bool $sinVerificar) => $this->cliente(15, $sinVerificar)->get($destino));
            }
            if ($respuesta->status() === 404) {
                $this->merge(['revisado' => now()->toIso8601String(), 'error' => null, 'disponible' => null, 'ultima' => null]);

                return $this->state();
            }
            if (! $respuesta->successful()) {
                throw new \RuntimeException('El servidor de actualizaciones respondió '.$respuesta->status().'. Intente de nuevo en unos minutos.');
            }
            $manifiesto = $this->verifyManifest(trim($respuesta->body())) + ['base' => $base];
            $nueva = $manifiesto['orden'] > UpdateVersion::installed()['orden'];
            // Si ya se estaba bajando esta misma versión, se conserva (sigue donde iba).
            $anterior = $this->stored()['disponible'] ?? null;
            if ($nueva && is_array($anterior) && ($anterior['sha256'] ?? '') === $manifiesto['sha256'] && ! empty($anterior['base'])) {
                $manifiesto['base'] = $anterior['base'];
            }
            $this->merge(['revisado' => now()->toIso8601String(), 'error' => null, 'disponible' => $nueva ? $manifiesto : null,
                'ultima' => ['version' => $manifiesto['version'], 'fecha' => $manifiesto['fecha']]]);
        } catch (\Throwable $error) {
            $this->merge(['revisado' => now()->toIso8601String(), 'error' => $this->textoError($error)]);
        }

        return $this->state();
    }

    /**
     * Verifica la firma Ed25519 del manifiesto (mismas llaves públicas que las licencias,
     * con otro prefijo para que una licencia nunca pase por manifiesto ni al revés).
     *
     * @return array{v: int, version: string, orden: int, archivo: string, sha256: string, tamano: int, fecha: ?string, notas: string}
     */
    public function verifyManifest(string $texto): array
    {
        $partes = explode('.', $texto);
        if (count($partes) !== 3 || $partes[0] !== self::PREFIJO) {
            throw new \InvalidArgumentException('El aviso de actualización no tiene el formato de UndreoCol.');
        }
        $firma = $this->deB64u($partes[2]);
        $valida = false;
        foreach ((array) config('licencia.claves_publicas') as $publica) {
            $llave = $this->deB64u((string) $publica);
            if (strlen($firma) === SODIUM_CRYPTO_SIGN_BYTES && strlen($llave) === SODIUM_CRYPTO_SIGN_PUBLICKEYBYTES
                && sodium_crypto_sign_verify_detached($firma, $partes[0].'.'.$partes[1], $llave)) {
                $valida = true;
                break;
            }
        }
        if (! $valida) {
            throw new \InvalidArgumentException('La firma de la actualización no es válida: no se instala.');
        }
        $d = json_decode($this->deB64u($partes[1]), true);
        if (! is_array($d) || ($d['v'] ?? null) !== 1 || ! is_string($d['version'] ?? null) || ! is_int($d['orden'] ?? null)
            || ! preg_match('/^[A-Za-z0-9._-]{1,80}\.zip$/', (string) ($d['archivo'] ?? '')) || ! preg_match('/^[0-9a-f]{64}$/', (string) ($d['sha256'] ?? ''))
            || ! is_int($d['tamano'] ?? null) || $d['tamano'] < 1 || $d['tamano'] > (int) config('actualizaciones.tamano_maximo')) {
            throw new \InvalidArgumentException('El aviso de actualización está incompleto.');
        }

        return [
            'v' => 1, 'version' => mb_substr($d['version'], 0, 60), 'orden' => $d['orden'], 'archivo' => $d['archivo'],
            'sha256' => $d['sha256'], 'tamano' => $d['tamano'], 'fecha' => is_string($d['fecha'] ?? null) ? $d['fecha'] : null,
            'notas' => is_string($d['notas'] ?? null) ? mb_substr($d['notas'], 0, 2000) : '',
        ];
    }

    /** El administrador pulsa «Actualizar ahora»: la tarea de Windows lo hace en minutos. */
    public function request(): array
    {
        $estado = $this->check(true);
        if (! $estado['disponible']) {
            throw new \RuntimeException($estado['error'] ?: 'No hay una versión nueva para instalar.');
        }
        $this->merge(['solicitada' => true, 'solicitada_en' => now()->toIso8601String(), 'iniciada_en' => null]);
        if ($this->iniciarTareaWindows()) {
            $this->merge(['iniciada_en' => now()->toIso8601String()]);
        }

        return $this->state();
    }

    /**
     * «Descargar versión nueva» en Ajustes: baja el siguiente pedazo del paquete (HTTP Range)
     * y devuelve el avance. La pantalla lo llama en bucle mostrando la barra. Si se corta el
     * internet o se cierra la ventana, la próxima vez sigue desde donde iba. Al completar,
     * comprueba la huella firmada; si no coincide, lo descarta.
     */
    public function downloadStep(): array
    {
        if (! $this->enabled()) {
            throw new \RuntimeException('Las actualizaciones están desactivadas en este PC.');
        }
        $g = $this->stored();
        if ($this->enCurso($g)) {
            throw new \RuntimeException('Ya se está instalando una actualización.');
        }
        $m = $g['disponible'] ?? null;
        if (! $m || (int) $m['orden'] <= UpdateVersion::installed()['orden']) {
            throw new \RuntimeException('No hay una versión nueva para descargar. Pulse «Buscar ahora».');
        }
        if ($this->descargaLista($m)) {
            return $this->state();
        }
        File::ensureDirectoryExists($this->carpeta());
        $parcial = $this->rutaPaquete($m).'.part';
        $marca = $this->carpeta().DIRECTORY_SEPARATOR.'descarga.txt';
        if (! is_file($marca) || trim((string) file_get_contents($marca)) !== $m['sha256']) {
            @unlink($parcial);   // era de otra versión: se empieza de cero
            file_put_contents($marca, $m['sha256']);
        }
        clearstatcache(true, $parcial);
        $desde = is_file($parcial) ? (int) filesize($parcial) : 0;
        if ($desde === 0) {
            $libre = @disk_free_space($this->carpeta());
            if ($libre !== false && $libre < $m['tamano'] * 4 + 200 * 1024 * 1024) {
                throw new \RuntimeException('No hay espacio suficiente en el disco para la actualización.');
            }
        }
        if ($desde < $m['tamano']) {
            $this->bajarPedazo($m, $parcial, $desde);
        }
        clearstatcache(true, $parcial);
        $tengo = is_file($parcial) ? (int) filesize($parcial) : 0;
        if ($tengo > $m['tamano']) {
            @unlink($parcial);
            throw new \RuntimeException('La descarga llegó con un tamaño distinto al firmado y se descartó. Pulse «Descargar» para bajarla de nuevo.');
        }
        if ($tengo === $m['tamano']) {
            if (! hash_equals($m['sha256'], (string) hash_file('sha256', $parcial))) {
                @unlink($parcial);
                @unlink($marca);
                throw new \RuntimeException('El archivo descargado no coincide con la huella firmada y se descartó. Pulse «Descargar» para bajarlo de nuevo.');
            }
            rename($parcial, $this->rutaPaquete($m));
            $this->merge(['descargada' => ['version' => $m['version'], 'sha256' => $m['sha256'], 'fecha' => now()->toIso8601String()]]);
        }

        return $this->state();
    }

    public function setAutomatic(bool $activa): array
    {
        $this->merge(['automatica' => $activa]);

        return $this->state();
    }

    /**
     * Lo llama la tarea de Windows. Si toca actualizar, descarga y verifica el paquete y
     * devuelve su ruta; si no, null. Lanza error si la descarga o la verificación fallan
     * (y lo deja anotado como resultado, para no reintentar sin fin).
     *
     * @return array{archivo: string, version: string}|null
     */
    public function prepare(): ?array
    {
        if (! $this->enabled()) {
            return null;
        }
        $g = $this->stored();
        if ($this->enCurso($g)) {
            return null;
        }
        $solicitada = (bool) ($g['solicitada'] ?? false);
        $deNoche = (bool) ($g['automatica'] ?? false) && $this->esDeNoche();
        if (! $solicitada && ! $deNoche) {
            return null;
        }
        if ($deNoche && ! $solicitada && isset($g['resultado']['fecha']) && ($g['resultado']['estado'] ?? '') === 'error'
            && strtotime((string) $g['resultado']['fecha']) > now()->subHours(20)->getTimestamp()) {
            return null;   // si falló anoche, no se reintenta sola esta noche: lo revisa una persona
        }
        $estado = $this->check($solicitada);
        $manifiesto = $this->stored()['disponible'] ?? null;
        if (! $estado['disponible'] || ! $manifiesto) {
            $this->merge(['solicitada' => false]);

            return null;
        }
        $this->merge(['en_curso' => now()->toIso8601String()]);
        try {
            // Si ya se descargó desde Ajustes, se usa ese archivo (se vuelve a comprobar la huella).
            $archivo = $this->descargaLista($manifiesto) && hash_equals($manifiesto['sha256'], (string) hash_file('sha256', $this->rutaPaquete($manifiesto)))
                ? $this->rutaPaquete($manifiesto)
                : $this->download($manifiesto);
        } catch (\Throwable $error) {
            $this->finish('error', 'No se pudo descargar la actualización: '.$this->textoError($error), $manifiesto['version']);
            throw $error;
        }

        return ['archivo' => $archivo, 'version' => $manifiesto['version']];
    }

    /** Resultado que informa la tarea de Windows al terminar (bien o mal). */
    public function finish(string $estado, string $mensaje, ?string $version = null): void
    {
        $this->merge([
            'en_curso' => null, 'solicitada' => false, 'iniciada_en' => null, 'descargada' => null,
            'resultado' => ['estado' => $estado === 'ok' ? 'ok' : 'error', 'mensaje' => mb_substr($mensaje, 0, 500),
                'version' => $version, 'fecha' => now()->toIso8601String()],
        ]);
        File::deleteDirectory($this->carpeta());
    }

    public function carpeta(): string
    {
        return storage_path('app/actualizaciones');
    }

    private function download(array $m): string
    {
        File::ensureDirectoryExists($this->carpeta());
        $libre = @disk_free_space($this->carpeta());
        if ($libre !== false && $libre < $m['tamano'] * 4 + 200 * 1024 * 1024) {
            throw new \RuntimeException('No hay espacio suficiente en el disco para la actualización.');
        }
        $destino = $this->carpeta().DIRECTORY_SEPARATOR.$m['archivo'];
        $parcial = $destino.'.part';
        @unlink($parcial);
        $respuesta = $this->pedir(fn (bool $sinVerificar) => $this->cliente(600, $sinVerificar)->sink($parcial)->get($this->urlPaquete($m)));
        if (! $respuesta->successful()) {
            @unlink($parcial);
            throw new \RuntimeException('el servidor respondió '.$respuesta->status());
        }
        clearstatcache(true, $parcial);
        if (filesize($parcial) !== $m['tamano'] || ! hash_equals($m['sha256'], (string) hash_file('sha256', $parcial))) {
            @unlink($parcial);
            throw new \RuntimeException('el archivo descargado no coincide con la huella firmada (se descartó)');
        }
        rename($parcial, $destino);

        return $destino;
    }

    private function rutaPaquete(array $m): string
    {
        return $this->carpeta().DIRECTORY_SEPARATOR.$m['archivo'];
    }

    private function descargaLista(array $m): bool
    {
        $d = $this->stored()['descargada'] ?? null;
        $ruta = $this->rutaPaquete($m);
        clearstatcache(true, $ruta);

        return is_array($d) && ($d['sha256'] ?? '') === $m['sha256'] && is_file($ruta) && filesize($ruta) === (int) $m['tamano'];
    }

    private function bytesDescargados(array $m): int
    {
        if ($this->descargaLista($m)) {
            return (int) $m['tamano'];
        }
        $parcial = $this->rutaPaquete($m).'.part';
        $marca = $this->carpeta().DIRECTORY_SEPARATOR.'descarga.txt';
        clearstatcache(true, $parcial);

        return is_file($parcial) && is_file($marca) && trim((string) file_get_contents($marca)) === ($m['sha256'] ?? '')
            ? min((int) filesize($parcial), (int) $m['tamano']) : 0;
    }

    /** Baja un pedazo con HTTP Range y lo agrega al archivo parcial. */
    private function bajarPedazo(array $m, string $parcial, int $desde): void
    {
        $bloque = max(1024, (int) config('actualizaciones.bloque_descarga', 2 * 1024 * 1024));
        $hasta = min($desde + $bloque, (int) $m['tamano']) - 1;
        $pedazo = $parcial.'.pedazo';
        @unlink($pedazo);
        try {
            $respuesta = $this->pedir(fn (bool $sinVerificar) => $this->cliente(50, $sinVerificar)->withHeaders(['Range' => "bytes={$desde}-{$hasta}"])
                ->sink($pedazo)->get($this->urlPaquete($m)));
        } catch (\Throwable $error) {
            @unlink($pedazo);
            throw new \RuntimeException('Se cortó la descarga ('.$this->textoError($error).'). Pulse «Continuar»: sigue desde donde iba.');
        }
        if ($respuesta->status() === 206) {
            $entrada = fopen($pedazo, 'rb');
            $salida = fopen($parcial, 'ab');
            stream_copy_to_stream($entrada, $salida);
            fclose($entrada);
            fclose($salida);
        } elseif ($respuesta->successful()) {
            // El servidor no admite pedazos: llegó el archivo entero de una vez.
            @unlink($parcial);
            rename($pedazo, $parcial);
        } else {
            @unlink($pedazo);
            throw new \RuntimeException('El servidor de actualizaciones respondió '.$respuesta->status().'. Intente de nuevo en un momento.');
        }
        @unlink($pedazo);
    }

    /**
     * Arranca ya la tarea «UndreoCol - Actualizaciones» (si no, corre sola cada 10 minutos).
     * El servidor corre como SYSTEM, igual que la tarea, así que puede iniciarla.
     */
    private function iniciarTareaWindows(): bool
    {
        if (PHP_OS_FAMILY !== 'Windows' || ! function_exists('exec')) {
            return false;
        }
        $tarea = (string) config('actualizaciones.tarea_windows');
        if ($tarea === '') {
            return false;
        }
        $salida = [];
        $codigo = 1;
        @exec('schtasks.exe /Run /TN '.escapeshellarg($tarea).' 2>&1', $salida, $codigo);

        return $codigo === 0;
    }

    private function enCurso(array $g): bool
    {
        return ! empty($g['en_curso']) && strtotime((string) $g['en_curso']) > now()->subHours(self::HORAS_EN_CURSO)->getTimestamp();
    }

    private function esDeNoche(): bool
    {
        $hora = (int) now()->setTimezone('America/Bogota')->format('G');

        return $hora >= (int) config('actualizaciones.noche_desde') && $hora < (int) config('actualizaciones.noche_hasta');
    }

    private function textoError(\Throwable $error): string
    {
        $m = $error->getMessage();
        if (self::esErrorDeCertificado($error)) {
            return 'Windows no reconoce el certificado de seguridad de GitHub. Actualice Windows o revise la fecha y la hora del PC.';
        }
        if (str_contains($m, 'cURL error 28') || str_contains($m, 'timed out')) {
            return 'El internet está muy lento: GitHub no respondió a tiempo. Intente de nuevo.';
        }
        if (str_contains($m, 'cURL error 6') || str_contains($m, 'resolve host')) {
            return 'Este PC no tiene internet en este momento (no encuentra github.com). Revise la conexión.';
        }
        if (str_contains($m, 'cURL error') || $error instanceof ConnectionException) {
            return 'Sin conexión con el servidor de actualizaciones.';
        }

        return mb_substr($m, 0, 300);
    }

    /** De dónde se baja el paquete: la publicación fijada al buscar (o el origen, en pruebas). */
    private function urlPaquete(array $m): string
    {
        return rtrim((string) ($m['base'] ?? config('actualizaciones.origen')), '/').'/'.$m['archivo'];
    }

    private function cliente(int $segundos, bool $sinVerificar): \Illuminate\Http\Client\PendingRequest
    {
        $cliente = HttpSalida::cliente($segundos);

        return $sinVerificar ? $cliente->withOptions(['verify' => false]) : $cliente;
    }

    /**
     * Hace la petición con dos respaldos:
     *  - un corte de internet de un momento: reintenta una vez;
     *  - Windows sin el certificado raíz de GitHub (PC desactualizado o con la hora mal): repite
     *    sin verificar el certificado. Es seguro SOLO aquí, porque el manifiesto va firmado con la
     *    llave maestra y el paquete se compara con la huella firmada antes de instalar.
     */
    private function pedir(callable $hacer): \Illuminate\Http\Client\Response
    {
        try {
            return $hacer(false);
        } catch (\Throwable $error) {
            if (self::esErrorDeCertificado($error)) {
                Log::warning('Actualizaciones: certificado de GitHub no reconocido por Windows; se usa el respaldo (firma y huella se verifican igual).');

                return $hacer(true);
            }
            if ($error instanceof ConnectionException) {
                usleep(1_500_000);

                return $hacer(false);
            }
            throw $error;
        }
    }

    private static function esErrorDeCertificado(\Throwable $error): bool
    {
        $m = $error->getMessage();

        return str_contains($m, 'cURL error 60') || str_contains($m, 'cURL error 77') || str_contains($m, 'cURL error 35')
            || stripos($m, 'SSL certificate') !== false || stripos($m, 'certificate verify') !== false;
    }

    private function deB64u(string $texto): string
    {
        return (string) base64_decode(strtr($texto, '-_', '+/'), true);
    }

    private function stored(): array
    {
        $valor = Setting::query()->where('key', self::SETTING)->value('value');

        return is_array($valor) ? $valor : [];
    }

    private function merge(array $valores): void
    {
        Setting::updateOrCreate(['key' => self::SETTING], ['value' => [...$this->stored(), ...$valores]]);
    }
}
