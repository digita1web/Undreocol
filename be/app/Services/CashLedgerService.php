<?php

namespace App\Services;

use App\Exceptions\BusinessRuleException;
use App\Models\CashAccount;
use App\Models\CashTransaction;
use App\Models\CashTransfer;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class CashLedgerService
{
    public function __construct(private readonly AuditLogger $auditLogger) {}

    public function record(
        CashAccount $account,
        string $type,
        float|int|string $amount,
        string $description,
        ?Model $reference,
        ?User $actor,
        mixed $occurredAt = null,
    ): CashTransaction {
        $amount = round((float) $amount, 2);

        if ($amount <= 0) {
            throw new BusinessRuleException('El valor de la transacción debe ser mayor que 0.');
        }

        if ($reference) {
            $existing = CashTransaction::query()
                ->where('cash_account_id', $account->id)
                ->where('reference_type', $reference->getMorphClass())
                ->where('reference_id', $reference->getKey())
                ->where('type', $type)
                ->first();

            if ($existing) {
                return $existing;
            }
        }

        $lockedAccount = CashAccount::query()->lockForUpdate()->findOrFail($account->id);
        $isCredit = in_array($type, ['income', 'transfer_in', 'adjustment'], true);
        $newBalance = round((float) $lockedAccount->current_balance + ($isCredit ? $amount : -$amount), 2);

        if ($newBalance < 0) {
            throw new BusinessRuleException("Saldo insuficiente en {$lockedAccount->name}.");
        }

        $lockedAccount->update(['current_balance' => $newBalance]);

        return CashTransaction::create([
            'amount' => $amount,
            'balance_after' => $newBalance,
            'cash_account_id' => $lockedAccount->id,
            'created_by' => $actor?->id,
            'description' => $description,
            'reference_id' => $reference?->getKey(),
            'reference_type' => $reference?->getMorphClass(),
            'status' => 'posted',
            'transaction_at' => $occurredAt ?? now(),
            'type' => $type,
        ]);
    }

    /**
     * Annuls a posted credit movement (e.g. an office payment registered by
     * mistake): the row stays in the ledger as "voided" for history, and the
     * account balance is reduced by its amount. Reports and opening balances
     * only count "posted" rows, so the money disappears from every total.
     */
    public function voidCredit(CashTransaction $transaction, User $actor): CashTransaction
    {
        if ($transaction->status !== 'posted') {
            return $transaction;
        }

        if (! in_array($transaction->type, ['income', 'adjustment'], true)) {
            throw new BusinessRuleException('Solo se pueden anular movimientos de ingreso.');
        }

        $account = CashAccount::query()->lockForUpdate()->findOrFail($transaction->cash_account_id);
        $newBalance = round((float) $account->current_balance - (float) $transaction->amount, 2);

        if ($newBalance < 0) {
            throw new BusinessRuleException("No se puede anular: el saldo de {$account->name} quedaría negativo.");
        }

        $account->update(['current_balance' => $newBalance]);
        $transaction->update(['status' => 'voided', 'voided_at' => now(), 'voided_by' => $actor->id]);

        return $transaction->fresh();
    }

    public function addIncome(array $payload, User $actor): CashTransaction
    {
        return DB::transaction(function () use ($payload, $actor) {
            $account = CashAccount::query()->findOrFail($payload['account_id']);
            $isOpeningBalance = (bool) ($payload['is_opening_balance'] ?? false);

            if ($isOpeningBalance && $account->opening_balance_locked_at) {
                throw new BusinessRuleException('El saldo inicial de esta cuenta ya fue definido.');
            }

            $transaction = $this->record(
                $account,
                $isOpeningBalance ? 'adjustment' : 'income',
                $payload['amount'],
                $payload['description'],
                null,
                $actor,
                $payload['occurred_at'] ?? now(),
            );

            if ($isOpeningBalance) {
                $account->refresh()->update([
                    'opening_balance' => $payload['amount'],
                    'opening_balance_locked_at' => now(),
                    'opening_balance_locked_by' => $actor->id,
                    'opening_balance_period' => now()->startOfMonth()->toDateString(),
                ]);
            }

            $this->auditLogger->write($actor, 'cash.income', "Ingreso de caja #{$transaction->id} registrado.");

            return $transaction;
        });
    }

    public function transfer(array $payload, User $actor): Collection
    {
        return DB::transaction(function () use ($payload, $actor) {
            if ((int) $payload['from_account_id'] === (int) $payload['to_account_id']) {
                throw new BusinessRuleException('La cuenta de origen y la de destino deben ser diferentes.');
            }

            $ids = collect([$payload['from_account_id'], $payload['to_account_id']])->map(fn ($id) => (int) $id)->sort()->values();
            $accounts = CashAccount::query()->whereIn('id', $ids)->lockForUpdate()->get()->keyBy('id');
            $from = $accounts->get((int) $payload['from_account_id']);
            $to = $accounts->get((int) $payload['to_account_id']);

            if (! $from || ! $to) {
                throw new BusinessRuleException('No se encontró la cuenta de origen o de destino.');
            }

            $transfer = CashTransfer::create([
                'amount' => $payload['amount'],
                'created_by' => $actor->id,
                'from_cash_account_id' => $from->id,
                'note' => $payload['description'],
                'to_cash_account_id' => $to->id,
                'transfer_date' => $payload['occurred_at'],
            ]);

            $occurredAt = $payload['occurred_at'];
            $out = $this->record($from, 'transfer_out', $payload['amount'], 'Traslado de salida: '.$payload['description'], $transfer, $actor, $occurredAt);
            $in = $this->record($to, 'transfer_in', $payload['amount'], 'Traslado de entrada: '.$payload['description'], $transfer, $actor, $occurredAt);

            $this->auditLogger->write($actor, 'cash.transfer', "Traslado de caja #{$transfer->id} registrado.");

            return collect([$out, $in]);
        });
    }
}
