<?php

namespace App\Services;

use App\Models\Customer;
use App\Models\MeterReading;
use App\Models\User;
use App\Support\HttpSalida;
use App\Support\UpdateVersion;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Hash;

/**
 * Activación y renovación con el servidor de licencias en línea (servidor-licencias/).
 *
 * - Activar: correo + contraseña que entrega el proveedor → el servidor devuelve una
 *   licencia firmada ATADA a este PC y un secreto para renovar. El administrador local
 *   queda con ese mismo correo y contraseña (debe cambiarla al entrar).
 * - Renovar: con el secreto, sin contraseña; se hace solo (copias diarias, Ajustes).
 * Sin internet todo sigue funcionando con la última licencia válida (LicenseService).
 */
class LicenseOnlineService
{
    public function __construct(private readonly LicenseService $licencias) {}

    public function configured(): bool
    {
        return config('licencia.servidor') !== '';
    }

    /** @return array estado de la licencia ya instalada */
    public function activate(string $correo, string $contrasena): array
    {
        $this->asegurarServidor();
        $correo = mb_strtolower(trim($correo));
        try {
            $respuesta = HttpSalida::cliente(20)->acceptJson()->post(config('licencia.servidor').'/api/activar', [
                'correo' => $correo,
                'contrasena' => $contrasena,
                'instalacion' => $this->licencias->installationId(),
                'equipo' => mb_substr((string) gethostname(), 0, 80),
                'salud' => $this->health(),
                'uso' => $this->usage(),
            ]);
        } catch (ConnectionException) {
            throw new \RuntimeException('No hay conexión con el servidor de licencias. Revise que el PC tenga internet y vuelva a intentar.');
        }
        if (! $respuesta->successful()) {
            throw new \RuntimeException((string) ($respuesta->json('mensaje') ?: 'El servidor de licencias rechazó la activación.'));
        }
        $estado = $this->licencias->install((string) $respuesta->json('licencia'));
        $this->licencias->mergeExtra([
            'correo' => $correo,
            'secreto' => Crypt::encryptString((string) $respuesta->json('secreto')),
            'ultima_renovacion' => now()->toIso8601String(),
            'ultimo_intento' => now()->toIso8601String(),
            'ultimo_error' => null,
        ]);
        $this->recibirTunel($respuesta->json('tunel'));
        $this->vincularAdministrador($correo, $contrasena, (bool) $respuesta->json('clave_temporal', true));

        return $this->licencias->status();
    }

    /**
     * «¿Olvidó su contraseña?» del administrador: con el correo de la cuenta y una contraseña
     * NUEVA generada por el proveedor en el panel. El servidor la verifica (y la reactivación
     * del mismo PC); si es correcta, el administrador queda con esa contraseña y debe cambiarla.
     */
    public function recoverAdmin(string $correo, string $contrasena): void
    {
        $correo = mb_strtolower(trim($correo));
        $this->activate($correo, $contrasena);
        $admin = User::query()->where('role', 'admin')->where('email', $correo)->first();
        if (! $admin || ! Hash::check($contrasena, $admin->password)) {
            throw new \RuntimeException('El correo de la cuenta lo usa otro usuario de este sistema. Comuníquese con Mateo Castro.');
        }
        $admin->forceFill(['must_change_password' => true])->save();
        $admin->tokens()->delete();   // cierra las sesiones abiertas con la contraseña anterior
    }

    /** Pide la licencia vigente al servidor. Devuelve el estado; nunca borra lo que ya hay. */
    public function renew(): array
    {
        $this->asegurarServidor();
        $extra = $this->licencias->extra();
        if (empty($extra['secreto'])) {
            throw new \RuntimeException('Este PC todavía no está activado en línea. Actívelo con el correo y la contraseña del acueducto.');
        }
        $this->licencias->mergeExtra(['ultimo_intento' => now()->toIso8601String()]);
        try {
            $respuesta = HttpSalida::cliente(15)->acceptJson()->post(config('licencia.servidor').'/api/renovar', [
                'instalacion' => $this->licencias->installationId(),
                'secreto' => Crypt::decryptString((string) $extra['secreto']),
                'salud' => $this->health(),
                'uso' => $this->usage(),
                'tunel_id' => (string) ($extra['tunel_id'] ?? ''),   // el servidor solo reenvía el token si cambió
            ]);
        } catch (ConnectionException) {
            $this->licencias->mergeExtra(['ultimo_error' => 'Sin conexión con el servidor de licencias.']);
            throw new \RuntimeException('No hay conexión con el servidor de licencias. Se seguirá intentando solo.');
        }
        if (! $respuesta->successful()) {
            $mensaje = (string) ($respuesta->json('mensaje') ?: 'El servidor de licencias no renovó la licencia.');
            $this->licencias->mergeExtra(['ultimo_error' => $mensaje]);
            throw new \RuntimeException($mensaje);
        }
        $this->licencias->install((string) $respuesta->json('licencia'));
        $this->licencias->mergeExtra(['ultima_renovacion' => now()->toIso8601String(), 'ultimo_error' => null]);
        $this->recibirTunel($respuesta->json('tunel'));

        return $this->licencias->status();
    }

    /**
     * Renueva solo si toca: activado en línea, último intento hace más de 6 horas y la
     * licencia por vencer (o la última renovación hace más de 3 días). Nunca lanza error.
     */
    public function renewIfDue(): void
    {
        if (! $this->configured()) {
            return;
        }
        $extra = $this->licencias->extra();
        if (empty($extra['secreto'])) {
            return;
        }
        $ultimoIntento = isset($extra['ultimo_intento']) ? strtotime((string) $extra['ultimo_intento']) : 0;
        if ($ultimoIntento > now()->subHours(6)->getTimestamp()) {
            return;
        }
        $estado = $this->licencias->status();
        $ultima = isset($extra['ultima_renovacion']) ? strtotime((string) $extra['ultima_renovacion']) : 0;
        if (in_array($estado['estado'], ['por_vencer', 'gracia', 'vencida'], true) || $ultima < now()->subDays(3)->getTimestamp()) {
            try {
                $this->renew();
            } catch (\Throwable) {
                // Sin internet o servidor caído: se reintenta en la próxima oportunidad.
            }
        }
    }

    /**
     * «Sigo vivo»: lo manda cada 10 minutos la tarea programada (`undreocol:latido`) para que el
     * panel del proveedor muestre el estado en tiempo real. Es una petición mínima (estado técnico
     * y conteos, nunca datos de suscriptores). Nunca lanza error: sin internet se ignora.
     */
    public function heartbeat(int $segundos = 10): bool
    {
        if (! $this->configured()) {
            return false;
        }
        $extra = $this->licencias->extra();
        if (empty($extra['secreto'])) {
            return false;
        }
        try {
            $respuesta = HttpSalida::cliente($segundos)->acceptJson()->post(config('licencia.servidor').'/api/latido', [
                'instalacion' => $this->licencias->installationId(),
                'secreto' => Crypt::decryptString((string) $extra['secreto']),
                'salud' => $this->health(),
                'uso' => $this->usage(),
            ]);
            if (! $respuesta->successful()) {
                $this->anotarLatido(false, 'El servidor respondió '.$respuesta->status().': '.mb_substr((string) ($respuesta->json('mensaje') ?? ''), 0, 120));

                return false;
            }
            $this->anotarLatido(true, null);
            // El servidor avisa qué túnel tiene este acueducto: si no coincide con el del PC (lo activaron,
            // lo quitaron o lo cambiaron en el panel), se renueva enseguida para recibirlo sin esperar días.
            if (is_array($respuesta->json()) && array_key_exists('tunel_id', $respuesta->json())) {
                $vigente = $respuesta->json('tunel_id');
                $propio = $extra['tunel_id'] ?? null;
                if (($vigente ?: null) !== ($propio ?: null)) {
                    try {
                        $this->renew();
                    } catch (\Throwable) {
                        // se reintenta en el próximo latido
                    }
                }
            }

            return true;
        } catch (\Throwable $e) {
            // Nunca lanza error, pero SÍ deja escrito el motivo (sin internet, certificado, servidor caído…).
            $this->anotarLatido(false, mb_substr(preg_replace('/\s+/', ' ', $e->getMessage()) ?? '', 0, 200));

            return false;
        }
    }

    /** Guarda cómo salió el último «sigo vivo» (lo muestran `undreocol:latido -v` y ESTADO.bat). */
    private function anotarLatido(bool $bien, ?string $error): void
    {
        try {
            $this->licencias->mergeExtra(array_filter([
                'latido_intento' => now()->toIso8601String(),
                'latido_ok' => $bien ? now()->toIso8601String() : null,
            ], fn ($v) => $v !== null) + ['latido_error' => $bien ? null : $error]);
        } catch (\Throwable) {
            // la base ocupada no debe tumbar nada
        }
    }

    /** @return array{ultimo_ok: ?string, ultimo_intento: ?string, error: ?string} */
    public function heartbeatStatus(): array
    {
        $extra = $this->licencias->extra();

        return [
            'ultimo_ok' => $extra['latido_ok'] ?? null,
            'ultimo_intento' => $extra['latido_intento'] ?? null,
            'error' => $extra['latido_error'] ?? null,
        ];
    }

    // ---------------------------------------------------------------- túnel de Cloudflare (acceso por datos móviles)

    /**
     * Guarda lo que el servidor dice del túnel de este acueducto. Se valida TODO como si viniera de
     * un servidor hostil: la dirección solo puede ser https://<subdominio>.undreocol.com (la misma
     * regla de la app y del QR), el id un UUID y el token un texto Base64. El token se guarda cifrado.
     *
     * @param  mixed  $t  {activo:false} | {activo:true,url,id[,token]} | {pendiente:true} | null (servidor viejo)
     */
    private function recibirTunel(mixed $t): void
    {
        if (! is_array($t) || ! empty($t['pendiente'])) {
            return;   // servidor sin túneles o sin poder dar el token ahora: no se cambia nada
        }
        if (empty($t['activo'])) {
            $this->licencias->mergeExtra(['tunel_url' => null, 'tunel_id' => null, 'tunel_token' => null]);

            return;
        }
        $url = (string) ($t['url'] ?? '');
        $id = (string) ($t['id'] ?? '');
        $token = isset($t['token']) ? (string) $t['token'] : null;
        if (! preg_match('#^https://[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?\.undreocol\.com$#', $url)
            || ! preg_match('/^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i', $id)) {
            return;
        }
        $extra = $this->licencias->extra();
        if ($token !== null) {
            if (! preg_match('/^[A-Za-z0-9+\/=_-]{40,1500}$/', $token)) {
                return;
            }
            $this->licencias->mergeExtra(['tunel_url' => $url, 'tunel_id' => $id, 'tunel_token' => Crypt::encryptString($token)]);

            return;
        }
        // Sin token solo se acepta si es el túnel que ya tenemos (el servidor no lo reenvía).
        if (($extra['tunel_id'] ?? null) === $id) {
            $this->licencias->mergeExtra(['tunel_url' => $url]);
        }
    }

    /**
     * Qué debe hacer el PC con el servicio de Windows del túnel (lo ejecuta tunel-sync, en PowerShell):
     *   instalar → con esta dirección y este token;  quitar → el servidor ya no lo quiere;  nada.
     *
     * @return array{accion: string, url?: string, id?: string, token?: string}
     */
    public function tunelPlan(bool $servicioInstalado): array
    {
        $extra = $this->licencias->extra();
        $id = (string) ($extra['tunel_id'] ?? '');
        $aplicado = (string) ($extra['tunel_aplicado'] ?? '');
        if ($id !== '' && ! empty($extra['tunel_url']) && ! empty($extra['tunel_token'])) {
            if ($aplicado !== $id || ! $servicioInstalado) {
                try {
                    return ['accion' => 'instalar', 'url' => (string) $extra['tunel_url'], 'id' => $id, 'token' => Crypt::decryptString((string) $extra['tunel_token'])];
                } catch (\Throwable) {
                    return ['accion' => 'nada'];   // token ilegible (otra llave de la app): se espera a renovar
                }
            }

            return ['accion' => 'nada'];
        }
        if ($id === '' && $aplicado !== '') {
            return ['accion' => 'quitar'];
        }

        return ['accion' => 'nada'];
    }

    /** Lo llama PowerShell al terminar: '' = quitado, o el id del túnel ya instalado. */
    public function marcarTunelAplicado(string $id): void
    {
        $this->licencias->mergeExtra(['tunel_aplicado' => $id !== '' ? $id : null]);
    }

    /** Solo conteos (para el panel del proveedor): suscriptores y lectores activos, lecturas del mes. */
    public function usage(): array
    {
        return [
            'suscriptores' => Customer::query()->where('status', '!=', 'nonaktif')->count(),
            'lectores' => User::query()->where('role', 'petugas')->where('status', 'aktif')->count(),
            'lecturas_mes' => MeterReading::query()->where('period_month', now()->month)->where('period_year', now()->year)->count(),
        ];
    }

    /**
     * Salud técnica para el panel del proveedor: versión, estado de las copias y espacio
     * libre. NUNCA datos de suscriptores. Las copias las escribe copias.ps1 en
     * datos/config/estado-copias.json (datos/ es la carpeta padre de storage/).
     */
    public function health(): array
    {
        $copias = [];
        $archivo = dirname(storage_path()).DIRECTORY_SEPARATOR.'config'.DIRECTORY_SEPARATOR.'estado-copias.json';
        if (is_file($archivo)) {
            $datos = json_decode(preg_replace('/^\xEF\xBB\xBF/', '', (string) file_get_contents($archivo)), true);
            foreach (is_array($datos) ? $datos : [] as $destino => $e) {
                if (is_array($e) && preg_match('/^[a-z0-9]{1,10}$/', (string) $destino)) {
                    $copias[$destino] = ['ok' => (bool) ($e['ok'] ?? false), 'ultimo_ok' => isset($e['ultimo_ok']) ? (string) $e['ultimo_ok'] : null];
                }
            }
        }
        $libre = @disk_free_space(storage_path());

        return [
            'version' => UpdateVersion::installed()['version'],
            'copias' => $copias,
            'disco_gb' => $libre === false ? null : round($libre / 1073741824, 1),
        ];
    }

    private function asegurarServidor(): void
    {
        if (! $this->configured()) {
            throw new \RuntimeException('Este sistema no tiene configurado el servidor de licencias (LICENCIA_SERVIDOR).');
        }
    }

    /** El administrador principal entra con el correo y la contraseña de la cuenta del acueducto. */
    private function vincularAdministrador(string $correo, string $contrasena, bool $temporal): void
    {
        $admin = User::query()->where('role', 'admin')->orderBy('id')->first();
        if (! $admin) {
            return;
        }
        if (User::query()->where('email', $correo)->whereKeyNot($admin->id)->exists()) {
            return; // ese correo ya lo usa otro usuario: se deja el administrador como está
        }
        $admin->forceFill([
            'email' => $correo,
            'password' => Hash::make($contrasena),
            'must_change_password' => $temporal,
        ])->save();
    }
}
