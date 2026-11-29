<?php

namespace App\Services;

use App\Exceptions\BusinessRuleException;
use App\Models\Bill;
use App\Models\Customer;
use App\Models\ReceiptShare;
use App\Models\User;
use Carbon\Carbon;

/**
 * Constancia de los recibos que el lector envía desde su celular.
 *
 * Reglas:
 *  - Solo a suscriptores de su zona y con autorización de datos vigente.
 *  - El destino sale de los datos autorizados que guarda el servidor (nunca del
 *    celular) y se guarda enmascarado: la constancia no repite el dato completo.
 *  - Idempotente por client_uuid: la cola del celular puede reenviarla sin duplicar.
 */
class ReceiptShareService
{
    public function __construct(private readonly AuditLogger $audit) {}

    /** 3001234567 → 300 *** 4567 */
    public static function maskPhone(string $phone): string
    {
        return substr($phone, 0, 3).' *** '.substr($phone, -4);
    }

    /** ana.maria@correo.com → a***@correo.com */
    public static function maskEmail(string $email): string
    {
        [$user, $domain] = array_pad(explode('@', $email, 2), 2, '');

        return mb_substr($user, 0, 1).'***@'.$domain;
    }

    /**
     * @param  array{client_uuid:string, customer_id:int, channel:string, period:string, amount?:?float, shared_at?:?string}  $data
     * @return array{share: ReceiptShare, created: bool}
     */
    public function record(User $officer, array $data): array
    {
        if ($existing = ReceiptShare::query()->where('client_uuid', $data['client_uuid'])->first()) {
            if ($existing->officer_id !== $officer->id) {
                throw new BusinessRuleException('Este envío pertenece a otro lector.');
            }

            return ['share' => $existing, 'created' => false];
        }

        $customer = Customer::query()->find($data['customer_id']);
        if (! $customer || ! $officer->canAccessCustomer($customer)) {
            throw new BusinessRuleException('El suscriptor no está en su zona asignada.');
        }
        if (! $customer->contact_consent_at) {
            throw new BusinessRuleException('El suscriptor no tiene autorización de datos vigente.');
        }

        $destination = match ($data['channel']) {
            'whatsapp' => $customer->contact_phone ? self::maskPhone($customer->contact_phone) : null,
            'email' => $customer->contact_email ? self::maskEmail($customer->contact_email) : null,
        };
        if (! $destination) {
            throw new BusinessRuleException($data['channel'] === 'whatsapp'
                ? 'El suscriptor no autorizó un celular.'
                : 'El suscriptor no autorizó un correo.');
        }

        [$year, $month] = array_map('intval', explode('-', $data['period']));
        $bill = Bill::query()->where('customer_id', $customer->id)
            ->where('period_year', $year)->where('period_month', $month)->first();

        $sharedAt = isset($data['shared_at']) ? Carbon::parse($data['shared_at'])->setTimezone(config('app.timezone')) : now();
        if ($sharedAt->isAfter(now())) {
            $sharedAt = now();
        }

        $share = ReceiptShare::create([
            // El valor del servidor manda; el del celular solo si la factura aún no existe.
            'amount' => $bill?->amountDue() ?? (isset($data['amount']) ? (float) $data['amount'] : null),
            'bill_id' => $bill?->id,
            'channel' => $data['channel'],
            'client_uuid' => $data['client_uuid'],
            'customer_id' => $customer->id,
            'destination_masked' => $destination,
            'officer_id' => $officer->id,
            'period' => $data['period'],
            'shared_at' => $sharedAt,
        ]);

        $this->audit->write($officer, 'receipt.shared', "Recibo {$data['period']} de {$customer->customer_code} enviado por {$data['channel']} a {$destination}.");

        return ['share' => $share, 'created' => true];
    }
}
