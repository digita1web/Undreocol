<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Offline meter reading.
 *
 * - meter_readings.client_uuid: id generated on the phone when the reading is
 *   taken (possibly without signal). Unique, so re-sending the same reading
 *   during synchronisation never creates a duplicate.
 * - meter_readings.synced_at: when an offline reading reached the server.
 * - meter_reading_conflicts: readings that arrived for a customer/period that
 *   already had one (other device or admin). Nothing is overwritten; the
 *   admin decides: keep the stored one or apply the phone's value.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('meter_readings', function (Blueprint $table) {
            $table->uuid('client_uuid')->nullable()->unique()->after('id');
            $table->timestamp('synced_at')->nullable()->after('recorded_at');
        });

        Schema::create('meter_reading_conflicts', function (Blueprint $table) {
            $table->id();
            $table->uuid('client_uuid')->unique();
            $table->foreignId('officer_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('customer_id')->constrained()->cascadeOnDelete();
            $table->unsignedSmallInteger('period_month');
            $table->unsignedSmallInteger('period_year');
            $table->unsignedInteger('previous_meter')->nullable();
            $table->unsignedInteger('current_meter');
            $table->timestamp('recorded_at')->nullable();
            $table->foreignId('existing_reading_id')->nullable()->constrained('meter_readings')->nullOnDelete();
            $table->string('status', 20)->default('open'); // open | accepted | discarded
            $table->text('resolution_note')->nullable();
            $table->foreignId('resolved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('resolved_at')->nullable();
            $table->timestamps();
            $table->index(['status', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('meter_reading_conflicts');
        Schema::table('meter_readings', function (Blueprint $table) {
            $table->dropUnique(['client_uuid']);
            $table->dropColumn(['client_uuid', 'synced_at']);
        });
    }
};
