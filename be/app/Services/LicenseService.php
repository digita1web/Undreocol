<?php

namespace App\Services;

use App\Models\Setting;
use Carbon\CarbonImmutable;

/**
 * Licencia de uso de UndreoCol, validada sin internet.
 *
 * Estados: vigente · por_vencer (aviso) · gracia (vencida, todo funciona) ·
 * vencida (solo consulta) · sin_licencia · invalida.
 * "Restringido" = solo consulta: se puede entrar, ver e imprimir; no registrar
 * datos nuevos. Los datos NUNCA se borran ni se bloquean.
 *
 * Protección contra atrasar el reloj del PC: se guarda la fecha más alta vista
 * y se usa esa si el reloj marca una anterior.
 */
class LicenseService
{
    public const SETTING = 'licencia';

    /** Identificador propio de esta instalación (se crea una vez; va en las copias). */
    public const SETTING_INSTALACION = 'instalacion';

    private const PREFIJO = 'UNDREOCOL1';

    /** Decodifica y verifica una clave. Devuelve sus datos o null si no es válida. */
    public function verify(string $clave): ?array
    {
        $partes = explode('.', trim($clave));
        if (count($partes) !== 3 || $partes[0] !== self::PREFIJO) {
            return null;
        }
        $firma = $this->b64u($partes[2]);
        $json = $this->b64u($partes[1]);
        if ($firma === false || $json === false || strlen($firma) !== SODIUM_CRYPTO_SIGN_BYTES) {
            return null;
        }
        $mensaje = $partes[0].'.'.$partes[1];
        $valida = false;
        foreach ((array) config('licencia.claves_publicas', []) as $publica) {
            $llave = $this->b64u((string) $publica);
            if ($llave !== false && strlen($llave) === SODIUM_CRYPTO_SIGN_PUBLICKEYBYTES
                && sodium_crypto_sign_verify_detached($firma, $mensaje, $llave)) {
                $valida = true;
                break;
            }
        }
        if (! $valida) {
            return null;
        }
        $datos = json_decode($json, true);
        if (! is_array($datos) || ($datos['v'] ?? null) !== 1 || empty($datos['acueducto'])
            || ! is_string($datos['vence'] ?? null) || ! preg_match('/^\d{4}-\d{2}-\d{2}$/', $datos['vence'])) {
            return null;
        }

        return $datos;
    }

    /**
     * Identificador de este PC que se manda al servidor de licencias: la instalación
     * (aleatorio, en la base) + el equipo (MachineGuid de Windows). Restaurar la base
     * en OTRO PC da otro identificador: hay que activarlo con correo y contraseña.
     */
    public function installationId(): string
    {
        $guardado = Setting::query()->where('key', self::SETTING_INSTALACION)->value('value');
        $id = is_array($guardado) ? ($guardado['id'] ?? null) : null;
        if (! is_string($id) || strlen($id) < 32) {
            $id = bin2hex(random_bytes(16));
            Setting::updateOrCreate(['key' => self::SETTING_INSTALACION], ['value' => ['id' => $id, 'creada' => now()->toIso8601String()]]);
        }

        return hash('sha256', $id.'|'.config('licencia.equipo', ''));
    }

    /** Lo que el servidor pone en la licencia ("inst"): los 32 primeros hex de SHA-256 del identificador. */
    public function installationTag(): string
    {
        return substr(hash('sha256', $this->installationId()), 0, 32);
    }

    /** ¿La licencia es de este PC? Las que no traen "inst" (claves manuales) sirven en cualquiera. */
    public function belongsHere(array $datos): bool
    {
        return empty($datos['inst']) || hash_equals($this->installationTag(), (string) $datos['inst']);
    }

    /** Guarda una clave nueva (ya verificada) conservando la fecha más alta vista y los datos de la cuenta. */
    public function install(string $clave): array
    {
        $datos = $this->verify($clave);
        if ($datos === null) {
            throw new \InvalidArgumentException('La clave de licencia no es válida. Revise que esté completa (cópiela y péguela tal cual).');
        }
        if (! $this->belongsHere($datos)) {
            throw new \InvalidArgumentException('Esta licencia es de otro PC. Active este PC con el correo y la contraseña del acueducto.');
        }
        $actual = $this->stored();
        Setting::updateOrCreate(['key' => self::SETTING], ['value' => [
            ...$actual,
            'clave' => trim($clave),
            'ultima_fecha_vista' => $actual['ultima_fecha_vista'] ?? $this->clockToday()->toDateString(),
        ]]);

        return $this->status();
    }

    /** Datos extra guardados junto a la licencia (cuenta, secreto cifrado, fechas de renovación). */
    public function extra(): array
    {
        return $this->stored();
    }

    public function mergeExtra(array $valores): void
    {
        Setting::updateOrCreate(['key' => self::SETTING], ['value' => [...$this->stored(), ...$valores]]);
    }

    public function status(): array
    {
        $guardado = $this->stored();
        $hoy = $this->today($guardado);
        $enLinea = config('licencia.servidor') !== '';
        $base = [
            'acueducto' => null, 'contacto' => (string) config('licencia.contacto'), 'dias_restantes' => null,
            'gracia_hasta' => null, 'id' => null, 'restringido' => false, 'vence' => null,
            // Activación en línea: cuenta (correo) del acueducto y última renovación automática.
            'activacion_en_linea' => $enLinea,
            'cuenta' => $guardado['correo'] ?? null,
            'vinculado' => $enLinea && ! empty($guardado['secreto']),
            'ultima_renovacion' => $guardado['ultima_renovacion'] ?? null,
            'aviso_renovacion' => $guardado['ultimo_error'] ?? null,
        ];
        if (empty($guardado['clave'])) {
            return [...$base, 'estado' => 'sin_licencia', 'restringido' => true,
                'mensaje' => $enLinea
                    ? 'Este sistema no está activado. Solo se puede consultar. Actívelo en Ajustes → Licencia con el correo y la contraseña que le entregó Mateo Castro.'
                    : 'Este sistema no tiene licencia. Solo se puede consultar. Ingrese la clave en Ajustes → Licencia.'];
        }
        $datos = $this->verify((string) $guardado['clave']);
        if ($datos === null) {
            return [...$base, 'estado' => 'invalida', 'restringido' => true,
                'mensaje' => 'La licencia guardada no es válida. Solo se puede consultar. Ingrese una clave nueva en Ajustes → Licencia.'];
        }
        if (! $this->belongsHere($datos)) {
            return [...$base, 'estado' => 'otro_equipo', 'restringido' => true, 'acueducto' => $datos['acueducto'],
                'mensaje' => 'La licencia es de otro PC (por ejemplo, se restauró una copia en un PC nuevo). Solo se puede consultar. Active este PC con el correo y la contraseña del acueducto en Ajustes → Licencia.'];
        }
        $vence = CarbonImmutable::parse($datos['vence'], config('app.timezone'))->startOfDay();
        $gracia = $vence->addDays((int) config('licencia.dias_gracia', 10));
        $dias = (int) $hoy->diffInDays($vence, false);
        $info = [...$base, 'acueducto' => $datos['acueducto'], 'id' => $datos['id'] ?? null,
            'vence' => $vence->toDateString(), 'gracia_hasta' => $gracia->toDateString(), 'dias_restantes' => $dias];
        $fecha = $vence->locale('es')->isoFormat('D [de] MMMM [de] YYYY');

        if ($hoy->greaterThan($gracia)) {
            return [...$info, 'estado' => 'vencida', 'restringido' => true,
                'mensaje' => "La licencia venció el {$fecha}. El sistema quedó en solo consulta: puede ver e imprimir, pero no registrar lecturas ni pagos. Los datos están a salvo. Para renovar, comuníquese con {$info['contacto']}."];
        }
        if ($hoy->greaterThan($vence)) {
            $quedan = (int) $hoy->diffInDays($gracia, false);

            return [...$info, 'estado' => 'gracia',
                'mensaje' => "La licencia venció el {$fecha}. Le quedan {$quedan} días de gracia; después el sistema quedará en solo consulta. Para renovar, comuníquese con {$info['contacto']}."];
        }
        if ($dias <= (int) config('licencia.dias_aviso', 15)) {
            return [...$info, 'estado' => 'por_vencer',
                'mensaje' => "La licencia vence el {$fecha} (en {$dias} días). Para renovar, comuníquese con {$info['contacto']}."];
        }

        return [...$info, 'estado' => 'vigente', 'mensaje' => "Licencia vigente hasta el {$fecha}."];
    }

    public function isRestricted(): bool
    {
        return (bool) config('licencia.exigir', true) && $this->status()['restringido'];
    }

    private function stored(): array
    {
        $valor = Setting::query()->where('key', self::SETTING)->value('value');

        return is_array($valor) ? $valor : [];
    }

    /** Hoy según el reloj, pero nunca antes de la fecha más alta ya vista (reloj atrasado). */
    private function today(array $guardado): CarbonImmutable
    {
        $reloj = $this->clockToday();
        $vista = isset($guardado['ultima_fecha_vista'])
            ? CarbonImmutable::parse($guardado['ultima_fecha_vista'], config('app.timezone'))->startOfDay()
            : null;
        if ($vista && $vista->greaterThan($reloj)) {
            return $vista;
        }
        if (! empty($guardado) && (! $vista || $reloj->greaterThan($vista))) {
            Setting::query()->where('key', self::SETTING)->update(['value' => json_encode([...$guardado, 'ultima_fecha_vista' => $reloj->toDateString()])]);
        }

        return $reloj;
    }

    private function clockToday(): CarbonImmutable
    {
        return CarbonImmutable::now(config('app.timezone'))->startOfDay();
    }

    private function b64u(string $texto): string|false
    {
        return base64_decode(strtr($texto, '-_', '+/'), true);
    }
}
