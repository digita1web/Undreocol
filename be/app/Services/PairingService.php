<?php

namespace App\Services;

use App\Models\PairingCode;
use App\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * Códigos de emparejamiento de un solo uso (APK del lector).
 *
 * - 20 caracteres Base32 aleatorios (100 bits): no se adivinan; además hay límite de intentos.
 * - Solo se guarda SHA-256 del código. Un código nuevo anula los anteriores del mismo lector.
 * - Se gasta de forma atómica: dos celulares con el mismo código no pueden entrar los dos.
 */
class PairingService
{
    private const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

    /** @return array{code: string, expires_at: \Illuminate\Support\Carbon} */
    public function issue(User $lector, ?User $admin): array
    {
        $code = '';
        for ($i = 0; $i < 20; $i++) {
            $code .= self::ALFABETO[random_int(0, 31)];
        }
        $expires = now()->addMinutes(max(1, (int) config('emparejamiento.minutos_vigencia')));

        DB::transaction(function () use ($lector, $admin, $code, $expires) {
            PairingCode::query()->where('user_id', $lector->id)->whereNull('used_at')->delete();
            PairingCode::create([
                'user_id' => $lector->id,
                'created_by' => $admin?->id,
                'code_hash' => $this->hash($code),
                'expires_at' => $expires,
            ]);
        });

        return ['code' => $code, 'expires_at' => $expires];
    }

    /** Gasta el código y devuelve el lector, o null si no existe, venció o ya se usó. */
    public function redeem(string $code): ?User
    {
        $code = strtoupper(preg_replace('/[\s-]+/', '', $code) ?? '');
        if (! preg_match('/^[A-Z2-7]{20}$/', $code)) {
            return null;
        }

        return DB::transaction(function () use ($code) {
            $gastados = PairingCode::query()
                ->where('code_hash', $this->hash($code))
                ->whereNull('used_at')
                ->where('expires_at', '>', now())
                ->update(['used_at' => now()]);
            if ($gastados !== 1) {
                return null;
            }

            return PairingCode::query()->where('code_hash', $this->hash($code))->first()?->user;
        });
    }

    /**
     * Dirección pública válida (https://<un-subdominio>.undreocol.com, sin puerto, ruta ni datos extra),
     * o null. Cualquier otra cosa en UNDREOCOL_URL_PUBLICA se ignora: la app la rechazaría igual.
     */
    public function publicUrl(): ?string
    {
        $url = trim((string) config('emparejamiento.url_publica'));
        $dominio = (string) config('emparejamiento.dominio_publico');
        if ($url === '' || $dominio === '') {
            return null;
        }
        $partes = parse_url($url);
        if ($partes === false || ($partes['scheme'] ?? '') !== 'https' || isset($partes['port']) || isset($partes['user'])
            || isset($partes['pass']) || isset($partes['query']) || isset($partes['fragment']) || ! in_array($partes['path'] ?? '', ['', '/'], true)) {
            return null;
        }
        $host = strtolower((string) ($partes['host'] ?? ''));
        $patron = '/^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?\.'.preg_quote($dominio, '/').'$/';

        return preg_match($patron, $host) === 1 ? 'https://'.$host : null;
    }

    /** Huella SHA-256 (hex, mayúsculas) del certificado raíz, o null si no hay archivo. */
    public function caFingerprint(): ?string
    {
        $file = (string) config('emparejamiento.ca_archivo');
        if ($file === '' || ! is_readable($file)) {
            return null;
        }
        $pem = (string) file_get_contents($file);
        if (! preg_match('/-----BEGIN CERTIFICATE-----(.+?)-----END CERTIFICATE-----/s', $pem, $m)) {
            return null;
        }
        $der = base64_decode(preg_replace('/\s+/', '', $m[1]) ?? '', true);

        return $der === false || $der === '' ? null : strtoupper(hash('sha256', $der));
    }

    private function hash(string $code): string
    {
        return hash('sha256', $code);
    }
}
