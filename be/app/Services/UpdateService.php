<?php

namespace App\Services;

use App\Models\Setting;
use App\Support\HttpSalida;
use App\Support\UpdateVersion;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\File;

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
            'automatica' => (bool) ($g['automatica'] ?? false),
            'solicitada' => (bool) ($g['solicitada'] ?? false),
            'en_curso' => $this->enCurso($g),
            'revisado' => $g['revisado'] ?? null,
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
            $respuesta = HttpSalida::cliente(15)->get(config('actualizaciones.origen').'/UndreoCol-Actualizacion.json');
            if ($respuesta->status() === 404) {
                $this->merge(['revisado' => now()->toIso8601String(), 'error' => null, 'disponible' => null]);

                return $this->state();
            }
            if (! $respuesta->successful()) {
                throw new \RuntimeException('El servidor de actualizaciones respondió '.$respuesta->status().'.');
            }
            $manifiesto = $this->verifyManifest(trim($respuesta->body()));
            $nueva = $manifiesto['orden'] > UpdateVersion::installed()['orden'];
            $this->merge(['revisado' => now()->toIso8601String(), 'error' => null, 'disponible' => $nueva ? $manifiesto : null]);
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
        $this->merge(['solicitada' => true, 'solicitada_en' => now()->toIso8601String()]);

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
            $archivo = $this->download($manifiesto);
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
            'en_curso' => null, 'solicitada' => false,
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
        $respuesta = HttpSalida::cliente(600)->sink($parcial)->get(config('actualizaciones.origen').'/'.$m['archivo']);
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
        if (str_contains($m, 'cURL error') || $error instanceof ConnectionException) {
            return 'Sin conexión con el servidor de actualizaciones.';
        }

        return mb_substr($m, 0, 300);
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
