<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Payments are received at the aqueduct office (Nequi, Daviplata, bank
 * transfer and, if enabled, cash), registered by the administrator.
 *
 * - payments.method and cash_accounts.type stop being enums (tunai|qris)
 *   so new methods/accounts can exist. Existing codes are kept as-is.
 * - payments.reference: transaction/voucher number of the transfer. Unique
 *   per method, so the same Nequi transfer cannot be registered twice.
 * - payments.registered_by: the admin who registered it at the office.
 * - payments.status gains "voided" (annulled by the admin).
 * - One cash account per digital method, created only if missing.
 * - The inherited QRIS (Indonesia) account is removed only when it has no
 *   movements and no payments; with history it is kept untouched.
 */
return new class extends Migration
{
    private const ACCOUNTS = [
        ['code' => 'CAJA-NEQUI', 'name' => 'Nequi', 'type' => 'nequi'],
        ['code' => 'CAJA-DAVIPLATA', 'name' => 'Daviplata', 'type' => 'daviplata'],
        ['code' => 'CAJA-BANCO', 'name' => 'Cuenta bancaria', 'type' => 'transferencia'],
    ];

    public function up(): void
    {
        Schema::table('payments', function (Blueprint $table) {
            $table->string('method', 20)->change();
            // + "voided": a payment registered by mistake and annulled by the admin.
            $table->string('status', 20)->default('pending')->change();
            $table->string('reference', 60)->nullable()->after('method');
            $table->foreignId('registered_by')->nullable()->after('officer_id')->constrained('users')->nullOnDelete();
            $table->unique(['method', 'reference'], 'payments_method_reference_unique');
        });

        Schema::table('cash_accounts', function (Blueprint $table) {
            $table->string('type', 20)->change();
        });

        $now = now();
        foreach (self::ACCOUNTS as $account) {
            if (! DB::table('cash_accounts')->where('type', $account['type'])->exists()) {
                DB::table('cash_accounts')->insert([
                    ...$account,
                    'currency' => 'COP',
                    'current_balance' => 0,
                    'opening_balance' => 0,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
        }

        $qrisId = DB::table('cash_accounts')->where('type', 'qris')->value('id');
        if ($qrisId && ! $this->accountIsReferenced($qrisId) && ! DB::table('payments')->where('method', 'qris')->exists()) {
            DB::table('cash_accounts')->where('id', $qrisId)->delete();
        }
    }

    public function down(): void
    {
        // Accounts with movements are kept: deleting them would lose ledger history.
        foreach (self::ACCOUNTS as $account) {
            $id = DB::table('cash_accounts')->where('type', $account['type'])->value('id');
            if ($id && ! $this->accountIsReferenced($id)) {
                DB::table('cash_accounts')->where('id', $id)->delete();
            }
        }

        Schema::table('payments', function (Blueprint $table) {
            $table->dropUnique('payments_method_reference_unique');
            $table->dropConstrainedForeignId('registered_by');
            $table->dropColumn('reference');
        });
        // method/type stay as strings: rows with new codes could not fit the old enums.
    }

    /** Ledger movements, expenses or transfers point to this account. */
    private function accountIsReferenced(int $id): bool
    {
        return DB::table('cash_transactions')->where('cash_account_id', $id)->exists()
            || DB::table('expenses')->where('cash_account_id', $id)->exists()
            || DB::table('cash_transfers')->where('from_cash_account_id', $id)->orWhere('to_cash_account_id', $id)->exists();
    }
};
