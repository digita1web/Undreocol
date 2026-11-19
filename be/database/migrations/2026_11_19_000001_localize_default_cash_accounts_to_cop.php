<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Undrecol runs in Colombia: cash accounts are in COP.
 *
 * Earlier migrations (inherited from PAMSIMAS) default the currency to IDR
 * and create two accounts named "Kas Tunai" / "Kas QRIS". This migration
 * changes the column default and relabels those two accounts ONLY while they
 * still carry the original inherited values, so it never touches an account
 * an aqueduct has already renamed. The internal "type" codes are unchanged.
 */
return new class extends Migration
{
    private const RELABEL = [
        'KAS-TUNAI' => ['code' => 'CAJA-EFECTIVO', 'name' => 'Caja efectivo', 'old_name' => 'Kas Tunai'],
        'KAS-QRIS' => ['code' => 'CAJA-DIGITAL', 'name' => 'Caja digital', 'old_name' => 'Kas QRIS'],
    ];

    public function up(): void
    {
        if (! Schema::hasTable('cash_accounts')) {
            return;
        }

        Schema::table('cash_accounts', function (Blueprint $table) {
            $table->string('currency', 3)->default('COP')->change();
        });

        DB::table('cash_accounts')->where('currency', 'IDR')->update(['currency' => 'COP', 'updated_at' => now()]);

        foreach (self::RELABEL as $oldCode => $new) {
            DB::table('cash_accounts')
                ->where('code', $oldCode)
                ->where('name', $new['old_name'])
                ->update(['code' => $new['code'], 'name' => $new['name'], 'updated_at' => now()]);
        }
    }

    public function down(): void
    {
        if (! Schema::hasTable('cash_accounts')) {
            return;
        }

        Schema::table('cash_accounts', function (Blueprint $table) {
            $table->string('currency', 3)->default('IDR')->change();
        });

        foreach (self::RELABEL as $oldCode => $new) {
            DB::table('cash_accounts')
                ->where('code', $new['code'])
                ->where('name', $new['name'])
                ->update(['code' => $oldCode, 'name' => $new['old_name'], 'updated_at' => now()]);
        }
        // Currency values are left as COP: converting money back to IDR is meaningless.
    }
};
