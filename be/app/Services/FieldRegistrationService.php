<?php

namespace App\Services;

use App\Exceptions\BusinessRuleException;
use App\Exceptions\ReadingConflict;
use App\Exceptions\ReadingRejected;
use App\Models\Customer;
use App\Models\Region;
use App\Models\User;
use App\Support\CustomerIdentity;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;

/**
 * Medidores y suscriptores nuevos desde la app del lector.
 *
 *  - register(): suscriptor nuevo con su medidor, su autorización de datos (firma o testigo) y,
 *    si la trae, la primera lectura con foto. Todo en un envío: funciona sin señal (la cola
 *    lo manda después) y es idempotente por client_uuid.
 *  - assignMeter(): le pone la serie a un suscriptor que ya existe (así se «etiquetan» los
 *    suscriptores de antes) o la cambia si se reemplazó el medidor.
 *
 * Reglas: solo en las manzanas del lector; cédula y serie únicas (si ya existen se dice de
 * quién son); el suscriptor queda activo de inmediato (decisión del usuario, 2026-12-05).
 */
class FieldRegistrationService
{
    public function __construct(
        private readonly ConsentService $consents,
        private readonly MeterReadingService $readings,
        private readonly AuditLogger $audit,
    ) {}

    /** @return array{customer: Customer, created: bool, reading: ?string} */
    public function register(User $officer, array $data, ?UploadedFile $signature, ?UploadedFile $photo): array
    {
        if ($existing = Customer::query()->withTrashed()->where('client_uuid', $data['client_uuid'])->first()) {
            return ['customer' => $existing, 'created' => false, 'reading' => null];
        }

        $manzana = Region::query()->where('type', 'rt')->find($data['rt_id']);
        if (! $manzana || ! $officer->assignedRegions()->whereKey($manzana->id)->exists()) {
            throw new BusinessRuleException('Esa manzana no está en su zona asignada.');
        }
        $documento = CustomerIdentity::document($data['document_number'] ?? null);
        if (! $documento) {
            throw new BusinessRuleException('La cédula debe tener de 5 a 11 dígitos.');
        }
        $serie = CustomerIdentity::meterSerial($data['meter_serial'] ?? null);
        if (! $serie) {
            throw new BusinessRuleException('La serie del medidor debe tener de 6 a 14 dígitos.');
        }
        $this->asegurarLibre('document_number', $documento, 'Esa cédula ya es de');
        $this->asegurarLibre('meter_serial', $serie, 'Ese medidor ya es de');

        $lote = trim((string) ($data['lote'] ?? ''));
        // «Manzana 4, Lote 7, Barrio El Prado» (sin repetir la palabra si el nombre ya la trae).
        $con = fn (string $palabra, ?string $valor) => $valor === null || trim($valor) === '' ? null
            : (preg_match('/^'.$palabra.'\b/iu', trim($valor)) ? trim($valor) : $palabra.' '.trim($valor));
        $direccion = implode(', ', array_filter([
            $con('Manzana', $manzana->code ?? $manzana->name),
            $con('Lote', $lote),
            $con('Barrio', $manzana->kampung),
        ]));

        // Suscriptor y autorización juntos o ninguno: si falta la firma, no queda un suscriptor
        // a medias (y el reenvío de la cola no lo daría por registrado).
        $customer = DB::transaction(function () use ($officer, $data, $manzana, $documento, $serie, $lote, $direccion, $signature) {
            $customer = Customer::create([
                'address' => $direccion,
                'customer_code' => Customer::nextCustomerCode(),
                'document_number' => $documento,
                'dusun_id' => $manzana->parent?->parent_id ?? $manzana->parent?->id,
                'joined_at' => now()->toDateString(),
                'lote' => $lote !== '' ? mb_substr($lote, 0, 30) : null,
                'meter_manufactured_on' => $data['meter_manufactured_on'] ?? null,
                'meter_serial' => $serie,
                'name' => trim($data['name']),
                'rt_id' => $manzana->id,
                'status' => 'aktif',
            ]);
            $customer->forceFill(['client_uuid' => $data['client_uuid']])->save();

            // La autorización de datos (celular WhatsApp) con su propia constancia: firma o testigo.
            $this->consents->record($officer, [
            'client_uuid' => $data['consent_uuid'],
            'customer_id' => $customer->id,
            'email' => $data['email'] ?? null,
            'method' => $data['consent_method'],
            'phone' => $data['phone'] ?? null,
            'text_version' => $data['text_version'],
            'witness_name' => $data['witness_name'] ?? null,
            'accepted_at' => $data['accepted_at'] ?? null,
            ], $signature);

            return $customer;
        });

        $this->audit->write($officer, 'customer.registered_field', "Suscriptor {$customer->customer_code} registrado en campo con el medidor ".CustomerIdentity::formatSerial($serie).'.');

        return ['customer' => $customer, 'created' => true, 'reading' => $this->primeraLectura($officer, $customer, $data, $photo)];
    }

    /** @return array{customer: Customer, changed: bool} */
    public function assignMeter(User $officer, array $data): array
    {
        $customer = Customer::query()->find($data['customer_id']);
        if (! $customer || ! $officer->canAccessCustomer($customer)) {
            throw new BusinessRuleException('El suscriptor no está en su zona asignada.');
        }
        $serie = CustomerIdentity::meterSerial($data['meter_serial'] ?? null);
        if (! $serie) {
            throw new BusinessRuleException('La serie del medidor debe tener de 6 a 14 dígitos.');
        }
        if ($customer->meter_serial === $serie) {
            return ['customer' => $customer, 'changed' => false];   // reenvío de la cola
        }
        $this->asegurarLibre('meter_serial', $serie, 'Ese medidor ya es de', $customer->id);
        if ($customer->meter_serial && empty($data['replace'])) {
            throw new BusinessRuleException('Este suscriptor ya tiene el medidor '.CustomerIdentity::formatSerial($customer->meter_serial).'. Si lo cambiaron, confirme el reemplazo.');
        }
        $anterior = $customer->meter_serial;
        $customer->forceFill(['meter_serial' => $serie, 'meter_manufactured_on' => $data['meter_manufactured_on'] ?? null])->save();
        $this->audit->write($officer, 'customer.meter_assigned', $anterior
            ? "Medidor de {$customer->customer_code} cambiado: ".CustomerIdentity::formatSerial($anterior).' → '.CustomerIdentity::formatSerial($serie).'.'
            : "Medidor ".CustomerIdentity::formatSerial($serie)." asignado a {$customer->customer_code}.");

        return ['customer' => $customer, 'changed' => true];
    }

    private function asegurarLibre(string $campo, string $valor, string $mensaje, ?int $exceptoId = null): void
    {
        $duenio = Customer::query()->withTrashed()->where($campo, $valor)->when($exceptoId, fn ($q) => $q->whereKeyNot($exceptoId))->first();
        if ($duenio) {
            throw new BusinessRuleException("{$mensaje} {$duenio->name} ({$duenio->customer_code}).");
        }
    }

    /** Primera lectura del medidor nuevo (lectura anterior 0). null = no venía; si no, el estado. */
    private function primeraLectura(User $officer, Customer $customer, array $data, ?UploadedFile $photo): ?string
    {
        if (! isset($data['current_meter']) || $data['current_meter'] === '' || $data['current_meter'] === null) {
            return null;
        }
        try {
            $result = $this->readings->record($officer, [
                'client_uuid' => $data['reading_uuid'] ?? null,
                'current_meter' => (int) $data['current_meter'],
                'customer_id' => $customer->id,
                'ocr_confidence' => $data['ocr_confidence'] ?? null,
                'ocr_value' => $data['ocr_value'] ?? null,
                'period_month' => (int) $data['period_month'],
                'period_year' => (int) $data['period_year'],
                'previous_meter' => 0,
                'recorded_at' => $data['recorded_at'] ?? null,
            ]);
        } catch (ReadingRejected|ReadingConflict $error) {
            return 'rechazada: '.$error->getMessage();
        }
        if ($photo && ! $result['reading']->photo_path) {
            $extension = $photo->getMimeType() === 'image/png' ? 'png' : ($photo->getMimeType() === 'image/webp' ? 'webp' : 'jpg');
            $ruta = $photo->storeAs('meter-photos/'.now()->format('Y/m'), ($data['reading_uuid'] ?? $customer->client_uuid).'.'.$extension, 'local');
            $result['reading']->forceFill(['photo_path' => $ruta, 'photo_uploaded_at' => now()])->save();
        }

        return $result['created'] ? 'created' : 'duplicate';
    }
}
