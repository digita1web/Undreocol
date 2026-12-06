<?php

namespace App\Services;

use App\Exceptions\BusinessRuleException;
use App\Models\Bill;
use App\Models\Receipt;
use App\Models\ReceiptBatch;
use App\Models\Setting;
use App\Models\User;
use App\Support\ReceiptLayout;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class ReceiptBatchService
{
    /** Facturas por hoja por defecto (V2). El acueducto elige 1, 2 o 4 en Ajustes; cada lote guarda el suyo (los viejos, 3). */
    public const SLOTS_PER_PAGE = 2;

    public function __construct(
        private readonly AuditLogger $auditLogger,
        private readonly ReceiptPdfService $pdfService,
    ) {}

    public function list(array $filters): LengthAwarePaginator
    {
        [$month, $year] = $this->resolvePeriod($filters['period'] ?? null);
        $this->ensureQueuedReceipts($month, $year, isset($filters['officer_id']) ? (int) $filters['officer_id'] : null);

        return Receipt::query()
            ->with(['bill.meterReading.officer', 'customer', 'officer', 'batch'])
            ->where('period_month', $month)
            ->where('period_year', $year)
            ->when($filters['officer_id'] ?? null, fn ($query, $officerId) => $query->where('officer_id', $officerId))
            ->when($filters['status'] ?? null, fn ($query, $status) => $query->where('status', $status))
            ->orderBy(User::select('name')->whereColumn('users.id', 'receipts.officer_id'))
            ->orderBy('customer_name_snapshot')
            ->paginate(min((int) ($filters['per_page'] ?? 25), 100));
    }

    public function createBatch(array $payload, User $admin): ReceiptBatch
    {
        $batch = DB::transaction(function () use ($payload, $admin) {
            [$month, $year] = $this->resolvePeriod($payload['period']);
            $receipts = Receipt::query()
                ->with(['customer', 'officer', 'bill.meterReading'])
                ->whereIn('id', $payload['receipt_ids'])
                ->lockForUpdate()
                ->get();

            if ($receipts->count() !== count(array_unique($payload['receipt_ids']))) {
                throw new BusinessRuleException('Algunos recibos no se encontraron.');
            }

            // Reimprimir (decisión del usuario, 2026-12-06): un recibo ya impreso puede volver a un
            // lote las veces que el administrador quiera. Sale IGUAL a como se imprimió (se conserva su
            // instantánea) y queda en el registro. Los anulados no.
            if ($receipts->contains(fn (Receipt $receipt) => ! in_array($receipt->status, ['queued', 'printed'], true))) {
                throw new BusinessRuleException('Los recibos anulados no se pueden imprimir.');
            }
            $reimpresos = $receipts->where('status', 'printed')->pluck('receipt_number')->values();

            if ($receipts->contains(fn (Receipt $receipt) => (int) $receipt->period_month !== $month || (int) $receipt->period_year !== $year)) {
                throw new BusinessRuleException('Todos los recibos deben ser del mismo periodo del lote.');
            }

            if ($receipts->contains(fn (Receipt $receipt) => (int) $receipt->officer_id !== (int) $payload['officer_id'])) {
                throw new BusinessRuleException('Todos los recibos deben ser del lector seleccionado.');
            }

            if ($receipts->contains(fn (Receipt $receipt) => ! $receipt->bill?->meterReading)) {
                throw new BusinessRuleException('Solo se imprime el recibo después de guardar la lectura y la factura.');
            }

            if ($receipts->contains(fn (Receipt $receipt) => (int) $receipt->bill->meterReading->officer_id !== (int) $payload['officer_id'])) {
                throw new BusinessRuleException('El lector de la lectura no coincide con el lector del lote.');
            }

            $receiptCount = $receipts->count();
            $porHoja = ReceiptLayout::perPage(ReceiptLayout::current());
            $pageCount = (int) ceil($receiptCount / $porHoja);
            $emptySlots = ($pageCount * $porHoja) - $receiptCount;
            $batch = ReceiptBatch::create([
                'batch_number' => sprintf('BATCH-%04d-%02d-%06d', $year, $month, ReceiptBatch::query()->max('id') + 1),
                'empty_slots' => $emptySlots,
                'officer_id' => $payload['officer_id'],
                'page_count' => $pageCount,
                'period_month' => $month,
                'period_year' => $year,
                'printed_at' => now(),
                'printed_by' => $admin->id,
                'receipt_count' => $receiptCount,
                'slots_per_page' => $porHoja,
                'status' => 'printed',
            ]);

            foreach ($receipts as $receipt) {
                if ($receipt->status === 'printed') {
                    // Reimpresión: mismo contenido que la primera vez; solo entra en este lote.
                    $receipt->update([
                        'receipt_batch_id' => $batch->id,
                        'template_snapshot' => $receipt->template_snapshot ?: $this->snapshot($receipt),
                    ]);

                    continue;
                }
                $receipt->update([
                    'printed_at' => now(),
                    'printed_by' => $admin->id,
                    'receipt_batch_id' => $batch->id,
                    'status' => 'printed',
                    'template_snapshot' => $this->snapshot($receipt),
                ]);
                $receipt->bill?->update(['print_status' => 'sudah_dicetak']);
            }

            $batch = $batch->load(['officer', 'printer', 'receipts.customer', 'receipts.bill.meterReading']);

            // dompdf renders in-process (no external binary to shell out to,
            // unlike the old LibreOffice pipeline this replaced), so it's
            // safe to render inside this same transaction. That matters:
            // if it fails, the whole print attempt rolls back and every
            // receipt stays 'queued' — retryable by simply printing again —
            // instead of being left marked 'printed' with no usable PDF,
            // which the "already printed" guard above would then block from
            // ever being re-batched.
            try {
                $batch->update(['file_path' => $this->pdfService->generateForBatch($batch)]);
            } catch (\Throwable $exception) {
                Log::error('No se pudo generar el PDF de recibos del lote '.$batch->batch_number.': '.$exception->getMessage());

                throw new BusinessRuleException('No se pudo generar el PDF de recibos. Intente de nuevo o contacte soporte técnico si persiste.');
            }

            $this->auditLogger->write($admin, 'receipt.batch_printed', "Lote {$batch->batch_number} con {$receiptCount} recibos impreso.");
            if ($reimpresos->isNotEmpty()) {
                $this->auditLogger->write($admin, 'receipt.reprinted', 'Reimpresos en el lote '.$batch->batch_number.': '.$reimpresos->join(', ').'.');
            }

            return $batch;
        });

        return $batch;
    }

    public function cancelPrintedReceipt(int $receiptId): array
    {
        $receipt = Receipt::query()->with(['bill', 'customer', 'officer'])->findOrFail($receiptId);

        if ($receipt->status !== 'printed') {
            throw new BusinessRuleException('Solo se pueden anular recibos impresos.');
        }

        DB::transaction(function () use ($receipt) {
            $receipt->update([
                'printed_at' => null,
                'printed_by' => null,
                'receipt_batch_id' => null,
                'status' => 'queued',
                'template_snapshot' => null,
            ]);

            if ($receipt->bill) {
                $receipt->bill->update(['print_status' => 'belum_dicetak']);
            }
        });

        $this->auditLogger->write(
            $receipt->officer,
            'receipt.cancelled',
            "Recibo {$receipt->receipt_number} anulado (estaba impreso)."
        );

        return [
            'customer_id' => $receipt->customer_id,
            'customer_name' => $receipt->customer_name_snapshot,
            'id' => $receipt->id,
            'meter_reading_id' => $receipt->bill?->meter_reading_id,
            'officer_id' => $receipt->officer_id,
            'officer_name' => $receipt->officer?->name,
            'period' => sprintf('%04d-%02d', $receipt->period_year, $receipt->period_month),
            'printed' => false,
            'receipt_number' => $receipt->receipt_number,
            'status' => 'queued',
        ];
    }

    public function regeneratePdf(ReceiptBatch $batch): ReceiptBatch
    {
        $batch->update(['file_path' => $this->pdfService->generateForBatch($batch)]);

        return $batch;
    }

    public function ensureQueuedReceipts(int $month, int $year, ?int $officerId = null): void
    {
        $bills = Bill::query()
            ->with(['customer', 'meterReading.officer'])
            ->where('period_month', $month)
            ->where('period_year', $year)
            ->whereNotNull('meter_reading_id')
            ->whereHas('customer', fn ($query) => $query->whereIn('status', ['aktif', 'menunggak']))
            ->whereHas('meterReading.officer', function ($query) use ($officerId) {
                $query->where('role', 'petugas')->where('status', 'aktif')
                    ->when($officerId, fn ($officerQuery) => $officerQuery->whereKey($officerId));
            })
            ->get();

        foreach ($bills as $bill) {
            $this->queueForBill($bill);
        }
    }

    public function queueForBill(Bill $bill): ?Receipt
    {
        $bill->loadMissing(['customer', 'meterReading.officer']);
        $customer = $bill->customer;
        $reading = $bill->meterReading;
        $officer = $reading?->officer;

        if (! $customer || ! in_array($customer->status, ['aktif', 'menunggak'], true) || ! $reading || ! $officer || $officer->role !== 'petugas' || $officer->status !== 'aktif') {
            return null;
        }

        $receiptNumber = sprintf('REC-%04d%02d-%06d', $bill->period_year, $bill->period_month, $customer->id);
        $receipt = Receipt::query()->firstOrNew([
            'customer_id' => $customer->id,
            'period_month' => $bill->period_month,
            'period_year' => $bill->period_year,
        ]);

        if ($receipt->exists && $receipt->status !== 'queued') {
            return $receipt;
        }

        $receipt->fill([
            'bill_id' => $bill->id,
            'customer_address_snapshot' => $customer->address,
            'customer_name_snapshot' => $customer->name,
            'officer_id' => $officer->id,
            'receipt_number' => $receiptNumber,
            'status' => 'queued',
            'template_snapshot' => $this->templateData($bill, $receiptNumber),
        ])->save();

        return $receipt;
    }

    public function summary(array $filters): array
    {
        [$month, $year] = $this->resolvePeriod($filters['period'] ?? null);
        $query = Receipt::query()
            ->where('period_month', $month)
            ->where('period_year', $year)
            ->when($filters['officer_id'] ?? null, fn ($receiptQuery, $officerId) => $receiptQuery->where('officer_id', $officerId));

        return [
            'printed' => (clone $query)->where('status', 'printed')->count(),
            'queued' => (clone $query)->where('status', 'queued')->count(),
            'slots_per_page' => ReceiptLayout::perPage(ReceiptLayout::current()),
        ];
    }

    public function resolvePeriod(?string $period): array
    {
        if ($period && preg_match('/^(\d{4})-(0[1-9]|1[0-2])$/', $period, $matches)) {
            return [(int) $matches[2], (int) $matches[1]];
        }

        $active = Setting::query()->where('key', 'billing_period')->value('value') ?? [];

        return [(int) ($active['month'] ?? now()->month), (int) ($active['year'] ?? now()->year)];
    }

    private function snapshot(Receipt $receipt): array
    {
        $receipt->loadMissing(['bill.meterReading', 'customer']);
        // Read the signatory and the editable receipt layout from Settings at
        // print time and freeze them into this receipt's snapshot, same as
        // every other templateData() field — if either changes later,
        // already-printed receipts must keep showing what was printed.
        $signatory = Setting::query()->where('key', 'receipt_signatory')->value('value') ?? [];

        return [
            ...$this->templateData($receipt->bill, $receipt->receipt_number),
            'layout' => ReceiptLayout::current(),
            'signatory_name' => $signatory['name'] ?? 'Representante legal',
            'signatory_title' => $signatory['title'] ?? 'Presidente de la junta',
            'template' => 'UNDREOCOL_RECIBO_V2',
            'issued_on' => now()->toDateString(),
        ];
    }

    private function templateData(Bill $bill, string $receiptNumber): array
    {
        $bill->loadMissing(['customer', 'meterReading']);

        return [
            'address' => $bill->customer?->address,
            'admin_fee' => (int) round((float) $bill->admin_fee),
            'bill_amount' => (int) round((float) $bill->total_amount),
            'current_meter' => (int) $bill->meterReading->current_meter,
            'customer_name' => $bill->customer?->name,
            'customer_code' => $bill->customer?->customer_code,
            'due_date' => $this->dueDate((int) $bill->period_month, (int) $bill->period_year),
            'invoice_number' => $bill->invoice_number,
            'month_label' => $this->monthLabel((int) $bill->period_month, (int) $bill->period_year),
            'previous_meter' => (int) $bill->meterReading->previous_meter,
            'receipt_number' => $receiptNumber,
            'usage' => (int) $bill->usage,
            'water_rate' => (int) round((float) $bill->water_rate),
        ];
    }

    /** Fecha límite de pago: el día de vencimiento de Ajustes dentro del mes del periodo. */
    private function dueDate(int $month, int $year): string
    {
        $dia = (int) (data_get(Setting::query()->where('key', 'billing_period')->value('value'), 'due_day') ?? 25);
        $inicio = \Carbon\CarbonImmutable::create($year, max(1, $month), 1);

        return $inicio->setDay(min(max($dia, 1), $inicio->daysInMonth))->toDateString();
    }

    private function monthLabel(int $month, int $year): string
    {
        $months = [1 => 'Enero', 2 => 'Febrero', 3 => 'Marzo', 4 => 'Abril', 5 => 'Mayo', 6 => 'Junio', 7 => 'Julio', 8 => 'Agosto', 9 => 'Septiembre', 10 => 'Octubre', 11 => 'Noviembre', 12 => 'Diciembre'];

        return ($months[$month] ?? 'Mes').' '.$year;
    }
}
