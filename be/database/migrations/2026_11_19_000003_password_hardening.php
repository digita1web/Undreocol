<?php

use App\Support\PasswordPolicy;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Forced password change on first login (no default passwords).
 *
 * Existing accounts whose password is a known default ("password") or the
 * user's own phone (old reader rule) are flagged so they must choose a new
 * password next time they log in.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->boolean('must_change_password')->default(false)->after('password');
        });

        PasswordPolicy::flagWeakDefaults();
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('must_change_password');
        });
    }
};
