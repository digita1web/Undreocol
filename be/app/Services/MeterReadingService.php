<?php

namespace App\Services;

use App\Exceptions\BusinessRuleException;
use App\Exceptions\ReadingConflict;
use App\Exceptions\ReadingRejected;
use App\Models\Bill;
use App\Models\Customer;
use App\Models\MeterReading;
use App\Models\Setting;
use App\Models\Tariff;
use App\Models\User;
use App\Support\RealtimeNotifier;
use Carbon\Carbon;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/**
 * Registers and corrects meter readings. Shared by the online endpoint and
 * the offline synchronisation, so both apply exactly the same rules.
 *
 * Outcomes of record():
 *  - a MeterReading (created, or the one already stored with the same
 *    client_uuid: re-sending is harmless),
 *  - ReadingConflict: the customer already has a reading for that period
 *    (from another device, or entered by the admin). Never overwritten.
 *  - ReadingRejected: the reading breaks a rule (zone, lower than previous...).
 */
class MeterReadingService
{
    public function __construct(private readonly ReceiptBatchService $receiptService) {}

    /**
     * @param  array{customer_id:int, period_month:int, period_year:int, current_meter:int, previous_meter?:int|null, recorded_at?:string|null, client_uuid?:string|null}  $data
     * @return array{reading: MeterReading, created: bool}
     */
    public function record(User $officer, array $data): array
    {
        $clientUuid = $data['client_uuid'] ?? null;

        if ($clientUuid && ($existing = MeterReading::query()->where('client_uuid', $clientUuid)->first())) {
            return ['reading' => $existing, 'created' => false];
        }

        $customer = Customer::find($data['customer_id']);
        if (! $customer) {
            throw new ReadingRejected('El suscriptor no existe.');
        }
        if (! $officer->canAccessCustomer($customer)) {
            throw new ReadingRejected('El suscriptor no está en su zona asignada.');
        }

        $sameperiod = $customer->meterReadings()
            ->where('period_year', $data['period_year'])
            ->where('period_month', $data['period_month'])
            ->first();
        if ($sameperiod) {
            throw new ReadingConflict($sameperiod);
        }

        $previousReading = $customer->meterReadings()
            ->where(fn ($query) => $query->where('period_year', '<', $data['period_year'])
                ->orWhere(fn ($period) => $period->where('period_year', $data['period_year'])->where('period_month', '<', $data['period_month'])))
            ->orderByDesc('period_year')
            ->orderByDesc('period_month')
            ->first();

        if (! $previousReading && ! array_key_exists('previous_meter', $data)) {
            throw new ReadingRejected('La lectura anterior es obligatoria en la primera lectura del suscriptor.', 'previous_meter');
        }

        $previousMeter = (int) ($previousReading?->current_meter ?? $data['previous_meter'] ?? 0);
        if ((int) $data['current_meter'] < $previousMeter) {
            throw new ReadingRejected("La lectura actual ({$data['current_meter']}) no puede ser menor que la del periodo anterior ({$previousMeter}).");
        }

        $recordedAt = $this->recordedAt($data['recorded_at'] ?? null);
        $usage = max((int) $data['current_meter'] - $previousMeter, 0);
        $tariff = Tariff::query()->where('is_active', true)->latest('effective_from')->firstOrFail();

        try {
            $reading = DB::transaction(function () use ($customer, $data, $officer, $previousMeter, $usage, $tariff, $recordedAt, $clientUuid) {
                $reading = MeterReading::create([
                    'client_uuid' => $clientUuid,
                    'current_meter' => (int) $data['current_meter'],
                    'customer_id' => $customer->id,
                    'ocr_confidence' => isset($data['ocr_confidence']) ? (int) $data['ocr_confidence'] : null,
                    'ocr_value' => isset($data['ocr_value']) ? (int) $data['ocr_value'] : null,
                    'officer_id' => $officer->id,
                    'period_month' => (int) $data['period_month'],
                    'period_year' => (int) $data['period_year'],
                    'previous_meter' => $previousMeter,
                    'recorded_at' => $recordedAt,
                    'synced_at' => $clientUuid ? now() : null,
                    'usage' => $usage,
                ]);

                $waterRate = (float) $tariff->water_rate_per_m3;
                $adminFee = (float) $tariff->admin_fee;
                $bill = Bill::create([
                    'admin_fee' => $adminFee,
                    'customer_id' => $customer->id,
                    'due_date' => $this->dueDate((int) $data['period_year'], (int) $data['period_month']),
                    'invoice_number' => sprintf('INV-%04d%02d-%04d', $data['period_year'], $data['period_month'], $customer->id),
                    'meter_reading_id' => $reading->id,
                    'payment_status' => 'belum_lunas',
                    'period_month' => (int) $data['period_month'],
                    'period_year' => (int) $data['period_year'],
                    'tariff_id' => $tariff->id,
                    'total_amount' => ($usage * $waterRate) + $adminFee,
                    'usage' => $usage,
                    'water_rate' => $waterRate,
                ]);

                $this->receiptService->queueForBill($bill);

                return $reading;
            });
        } catch (QueryException $exception) {
            // Two devices sent the same customer/period at the same instant:
            // the unique index decided. Report the stored one as a conflict
            // (or, same client_uuid, as already recorded).
            if ($clientUuid && ($existing = MeterReading::query()->where('client_uuid', $clientUuid)->first())) {
                return ['reading' => $existing, 'created' => false];
            }
            $stored = $customer->meterReadings()->where('period_year', $data['period_year'])->where('period_month', $data['period_month'])->first();
            if ($stored) {
                throw new ReadingConflict($stored);
            }
            throw $exception;
        }

        RealtimeNotifier::updated(['field', 'receipts', 'dashboard', 'public-summary'], 'petugas.meter_reading.created');

        return ['reading' => $reading, 'created' => true];
    }

    /**
     * Admin correction of a reading. Refused on a paid bill: the payment
     * would no longer match the amount (void the payment first).
     */
    public function correct(MeterReading $reading, int $currentMeter, int $previousMeter): MeterReading
    {
        if ($currentMeter < $previousMeter) {
            throw new BusinessRuleException('La lectura actual no puede ser menor que la lectura anterior.');
        }
        if ($reading->bill?->payment_status === 'lunas') {
            throw new BusinessRuleException('La factura de esta lectura ya está pagada. Anule el pago antes de corregir la lectura.');
        }

        $usage = $currentMeter - $previousMeter;

        DB::transaction(function () use ($reading, $currentMeter, $previousMeter, $usage) {
            $reading->update(['current_meter' => $currentMeter, 'previous_meter' => $previousMeter, 'usage' => $usage]);
            $bill = $reading->bill;

            if (! $bill) {
                return;
            }

            $bill->update([
                'print_status' => 'belum_dicetak',
                'total_amount' => ($usage * (float) $bill->water_rate) + (float) $bill->admin_fee,
                'usage' => $usage,
            ]);

            // A printed receipt now shows a wrong amount: back to the queue so
            // it is reprinted before charging (see OfficePaymentService).
            $receipt = $bill->receipts()->first();
            if ($receipt && $receipt->status === 'printed') {
                $receipt->update(['printed_at' => null, 'printed_by' => null, 'receipt_batch_id' => null, 'status' => 'queued']);
            }

            $this->receiptService->queueForBill($bill->fresh(['customer', 'meterReading.officer']));
        });

        RealtimeNotifier::updated(['receipts', 'field', 'dashboard', 'public-summary'], 'admin.meter_reading.updated');

        return $reading->fresh(['bill.customer']);
    }

    private function dueDate(int $year, int $month): Carbon
    {
        $billing = Setting::query()->where('key', 'billing_period')->value('value') ?? [];
        $dueDay = (int) ($billing['due_day'] ?? 25);

        return Carbon::create($year, $month, min(max($dueDay, 1), Carbon::create($year, $month, 1)->daysInMonth));
    }

    /**
     * Moment the reading was taken in the field, in the aqueduct's time zone
     * (phones send ISO-8601 in UTC: an evening reading in Colombia is already
     * "tomorrow" in UTC). Never in the future.
     */
    public static function normalizeRecordedAt(?string $value): Carbon
    {
        if (! $value) {
            return now();
        }
        $date = Carbon::parse($value)->setTimezone(config('app.timezone'));

        return $date->isAfter(now()->addDay()) ? now() : $date;
    }

    private function recordedAt(?string $value): Carbon
    {
        return self::normalizeRecordedAt($value);
    }
}
