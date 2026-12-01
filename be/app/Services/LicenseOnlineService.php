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
    public function heartbeat(): bool
    {
        if (! $this->configured()) {
            return false;
        }
        try {
            $extra = $this->licencias->extra();
            if (empty($extra['secreto'])) {
                return false;
            }
            $respuesta = HttpSalida::cliente(10)->acceptJson()->post(config('licencia.servidor').'/api/latido', [
                'instalacion' => $this->licencias->installationId(),
                'secreto' => Crypt::decryptString((string) $extra['secreto']),
                'salud' => $this->health(),
                'uso' => $this->usage(),
            ]);

            return $respuesta->successful();
        } catch (\Throwable) {
            return false;
        }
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
