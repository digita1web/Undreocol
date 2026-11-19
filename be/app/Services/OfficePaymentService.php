<?php

namespace App\Services;

use App\Exceptions\BusinessRuleException;
use App\Models\Bill;
use App\Models\CashAccount;
use App\Models\CashTransaction;
use App\Models\Payment;
use App\Models\User;
use App\Support\PaymentMethods;
use App\Support\RealtimeNotifier;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Payments received at the aqueduct office and registered by the admin.
 *
 * A registered payment is final immediately (there is no field collector and
 * no deposit to verify): the bill becomes "lunas" and the amount is posted as
 * income to the cash account of the chosen method. A mistake is corrected by
 * voiding the payment, which annuls that income and reopens the bill.
 */
class OfficePaymentService
{
    /** Bill statuses that can still receive a payment. */
    public const PAYABLE_STATUSES = ['sudah_input_meter', 'belum_lunas', 'ditolak'];

    public function __construct(
        private readonly CashLedgerService $ledger,
        private readonly AuditLogger $auditLogger,
    ) {}

    public function register(Bill $bill, array $data, User $admin, ?UploadedFile $proof = null): Payment
    {
        $method = $data['method'];

        if (! in_array($method, PaymentMethods::enabledCodes(), true)) {
            throw new BusinessRuleException('Ese medio de pago no está habilitado en Ajustes.');
        }

        $reference = isset($data['reference']) ? trim((string) $data['reference']) : null;
        $reference = $reference === '' ? null : $reference;
        if (PaymentMethods::requiresReference($method) && $reference === null) {
            throw new BusinessRuleException('Escriba el número de comprobante de la transferencia.');
        }

        $paidAt = isset($data['paid_at']) ? Carbon::parse($data['paid_at'])->setTimeFrom(now()) : now();
        $proofPath = $proof?->store('payment-proofs', 'local');

        $payment = DB::transaction(function () use ($bill, $method, $reference, $paidAt, $proofPath, $data, $admin) {
            $bill = Bill::query()->lockForUpdate()->findOrFail($bill->id);

            if ($bill->payment_status === 'lunas') {
                throw new BusinessRuleException('Esta factura ya está pagada.');
            }
            if (! in_array($bill->payment_status, self::PAYABLE_STATUSES, true)) {
                throw new BusinessRuleException('Esta factura no se puede pagar en su estado actual.');
            }
            // A meter correction sends the receipt back to "queued": the old
            // printed copy shows a wrong amount, so it must be reprinted first.
            if (! $bill->receipts()->where('status', 'printed')->exists()) {
                throw new BusinessRuleException('Primero imprima el recibo de esta factura (o reimprímalo si se corrigió la lectura).');
            }
            if ($reference !== null && Payment::query()->where('method', $method)->where('reference', $reference)->exists()) {
                throw new BusinessRuleException('Ese número de comprobante ya fue registrado para '.PaymentMethods::label($method).'.');
            }

            $account = CashAccount::query()->where('type', $method)->first();
            if (! $account) {
                throw new BusinessRuleException('No existe la caja para '.PaymentMethods::label($method).'. Ejecute las migraciones.');
            }

            // Late fee is computed for the date the money was received.
            $amount = round($bill->amountDue($paidAt->copy()), 2);

            $payment = Payment::create([
                'amount' => $amount,
                'bill_id' => $bill->id,
                'method' => $method,
                'note' => $data['note'] ?? null,
                'paid_at' => $paidAt,
                'proof_path' => $proofPath,
                'reference' => $reference,
                'registered_by' => $admin->id,
                'status' => 'verified',
                'verified_at' => now(),
                'verified_by' => $admin->id,
            ]);

            $bill->update(['payment_status' => 'lunas']);

            $customer = $bill->customer;
            $this->ledger->record(
                $account,
                'income',
                $amount,
                sprintf('Pago %s %02d/%d — %s (%s)%s', PaymentMethods::label($method), $bill->period_month, $bill->period_year,
                    $customer?->name ?? 'suscriptor', $customer?->customer_code ?? '-', $reference ? " ref. {$reference}" : ''),
                $payment,
                $admin,
                $paidAt,
            );

            $this->auditLogger->write($admin, 'payment.registered', "Pago #{$payment->id} registrado en oficina ({$method}).");

            return $payment;
        });

        RealtimeNotifier::updated(['finance', 'dashboard', 'field', 'public-summary'], 'admin.payment.registered');

        return $payment->fresh(['bill.customer', 'registrar']);
    }

    public function void(Payment $payment, string $reason, User $admin): Payment
    {
        $payment = DB::transaction(function () use ($payment, $reason, $admin) {
            $payment = Payment::query()->lockForUpdate()->findOrFail($payment->id);

            if ($payment->status === 'voided') {
                return $payment;
            }
            if ($payment->registered_by === null) {
                throw new BusinessRuleException('Solo se pueden anular pagos registrados en oficina.');
            }

            $income = CashTransaction::query()
                ->where('reference_type', $payment->getMorphClass())
                ->where('reference_id', $payment->id)
                ->where('type', 'income')
                ->first();
            if ($income) {
                $this->ledger->voidCredit($income, $admin);
            }

            // Free the voucher number so it can be registered on the right bill.
            $note = trim(($payment->note ? $payment->note."\n" : '')
                .'ANULADO: '.$reason.($payment->reference ? " (referencia {$payment->reference})" : ''));
            $payment->update(['note' => $note, 'reference' => null, 'rejection_reason' => $reason, 'status' => 'voided']);
            $payment->bill()->update(['payment_status' => 'belum_lunas']);

            $this->auditLogger->write($admin, 'payment.voided', "Pago #{$payment->id} anulado: {$reason}");

            return $payment;
        });

        RealtimeNotifier::updated(['finance', 'dashboard', 'field', 'public-summary'], 'admin.payment.voided');

        return $payment->fresh(['bill.customer', 'registrar']);
    }
}
