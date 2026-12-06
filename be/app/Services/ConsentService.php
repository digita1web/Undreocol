<?php

namespace App\Services;

use App\Exceptions\BusinessRuleException;
use App\Models\Customer;
use App\Models\CustomerConsent;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/**
 * Autorización de datos personales (Ley 1581 de 2012) y datos de contacto.
 *
 * Reglas:
 *  - Sin autorización vigente no hay celular ni correo guardados.
 *  - La autorización la toma el lector en campo (firma en pantalla o de
 *    palabra con testigo) y viaja con un UUID del celular: reenviarla es seguro.
 *  - Retirarla borra el celular y el correo (del suscriptor y de la prueba),
 *    pero conserva la firma y la fecha como constancia.
 */
class ConsentService
{
    public function __construct(private readonly AuditLogger $audit) {}

    /** Celular colombiano de 10 dígitos (3XXXXXXXXX). Acepta +57, 57, espacios y guiones. */
    public static function normalizePhone(?string $value): ?string
    {
        $digits = preg_replace('/\D+/', '', (string) $value);
        if ($digits === '') {
            return null;
        }
        if (strlen($digits) === 12 && str_starts_with($digits, '57')) {
            $digits = substr($digits, 2);
        }

        return preg_match('/^3\d{9}$/', $digits) === 1 ? $digits : null;
    }

    /**
     * @param  array{client_uuid:string, customer_id:int, text_version:string, method:string, witness_name?:?string, phone?:?string, email?:?string, accepted_at?:?string}  $data
     * @return array{consent: CustomerConsent, created: bool}
     */
    public function record(User $officer, array $data, ?UploadedFile $signature): array
    {
        if ($existing = CustomerConsent::query()->where('client_uuid', $data['client_uuid'])->first()) {
            if ($existing->officer_id !== $officer->id) {
                throw new BusinessRuleException('Esta autorización pertenece a otro lector.');
            }

            return ['consent' => $existing, 'created' => false];
        }

        $customer = Customer::query()->find($data['customer_id']);
        if (! $customer || ! $officer->canAccessCustomer($customer)) {
            throw new BusinessRuleException('El suscriptor no está en su zona asignada.');
        }

        $phone = self::normalizePhone($data['phone'] ?? null);
        $email = isset($data['email']) && $data['email'] !== '' ? mb_strtolower(trim($data['email'])) : null;
        if (! $phone && ! $email) {
            throw new BusinessRuleException('Escriba un celular o un correo válido.');
        }
        if ($data['method'] === 'signature' && ! $signature) {
            throw new BusinessRuleException('Falta la firma del suscriptor.');
        }
        if ($data['method'] === 'verbal' && trim((string) ($data['witness_name'] ?? '')) === '') {
            throw new BusinessRuleException('Escriba el nombre del testigo.');
        }

        $acceptedAt = isset($data['accepted_at']) ? \Carbon\Carbon::parse($data['accepted_at'])->setTimezone(config('app.timezone')) : now();
        if ($acceptedAt->isAfter(now()->addDay())) {
            $acceptedAt = now();
        }

        $path = null;
        if ($data['method'] === 'signature' && $signature) {
            $path = $signature->storeAs('consents/'.now()->format('Y/m'), $data['client_uuid'].'.png', 'local');
        }

        $consent = DB::transaction(function () use ($customer, $officer, $data, $phone, $email, $acceptedAt, $path) {
            $consent = CustomerConsent::create([
                'accepted_at' => $acceptedAt,
                'client_uuid' => $data['client_uuid'],
                'customer_id' => $customer->id,
                'email' => $email,
                'method' => $data['method'],
                'officer_id' => $officer->id,
                'phone' => $phone,
                'signature_path' => $path,
                'text_version' => $data['text_version'],
                'witness_name' => $data['method'] === 'verbal' ? trim($data['witness_name']) : null,
            ]);

            // Datos vigentes del suscriptor: lo último autorizado reemplaza lo anterior.
            $customer->forceFill([
                'contact_consent_at' => $acceptedAt,
                'contact_email' => $email,
                'contact_phone' => $phone,
            ])->save();

            return $consent;
        });

        $this->audit->write($officer, 'customer.consent.recorded', "Autorización de datos de {$customer->customer_code} ({$data['method']}).");

        return ['consent' => $consent, 'created' => true];
    }

    /**
     * Autorización tomada en la OFICINA (el suscriptor firmó en papel o la dio en persona
     * ante el administrador). Queda la constancia con quién la registró y la versión del texto.
     */
    public function recordOffice(User $admin, Customer $customer, ?string $phone, ?string $email): CustomerConsent
    {
        $phone = self::normalizePhone($phone);
        $email = $email ? mb_strtolower(trim($email)) : null;
        if (! $phone && ! $email) {
            throw new BusinessRuleException('Escriba un celular o un correo válido.');
        }
        $consent = DB::transaction(function () use ($admin, $customer, $phone, $email) {
            $consent = CustomerConsent::create([
                'accepted_at' => now(),
                'client_uuid' => (string) \Illuminate\Support\Str::uuid(),
                'customer_id' => $customer->id,
                'email' => $email,
                'method' => 'oficina',
                'officer_id' => $admin->id,
                'phone' => $phone,
                'text_version' => CustomerConsent::TEXT_VERSIONS[array_key_last(CustomerConsent::TEXT_VERSIONS)],
            ]);
            $customer->forceFill(['contact_consent_at' => now(), 'contact_email' => $email, 'contact_phone' => $phone])->save();

            return $consent;
        });
        $this->audit->write($admin, 'customer.consent.recorded', "Autorización de datos de {$customer->customer_code} (oficina).");

        return $consent;
    }

    /** Retira la autorización: borra celular y correo, conserva la constancia. */
    public function revoke(Customer $customer, User $actor): void
    {
        DB::transaction(function () use ($customer, $actor) {
            $customer->consents()->whereNull('revoked_at')->update([
                'email' => null,
                'phone' => null,
                'revoked_at' => now(),
                'revoked_by' => $actor->id,
            ]);
            $customer->forceFill(['contact_consent_at' => null, 'contact_email' => null, 'contact_phone' => null])->save();
        });

        $this->audit->write($actor, 'customer.consent.revoked', "Autorización de datos retirada: {$customer->customer_code}.");
    }

    public function signatureExists(CustomerConsent $consent): bool
    {
        return $consent->signature_path !== null && Storage::disk('local')->exists($consent->signature_path);
    }
}
