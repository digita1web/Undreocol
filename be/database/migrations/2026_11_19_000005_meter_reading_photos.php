<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Photo evidence of each meter reading and the OCR suggestion.
 *
 * - photo_path: private file (storage/app/meter-photos/...), uploaded after
 *   the reading reaches the server, keyed by the reading's client_uuid.
 * - ocr_value / ocr_confidence: what the phone's OCR proposed before the
 *   reader confirmed. Comparing it with current_meter measures, with real
 *   field data, how often the OCR is right.
 */
return new class extends Migration
{
    public function up(): void
    {
        foreach (['meter_readings', 'meter_reading_conflicts'] as $table) {
            Schema::table($table, function (Blueprint $blueprint) {
                $blueprint->string('photo_path')->nullable();
                $blueprint->timestamp('photo_uploaded_at')->nullable();
                $blueprint->unsignedInteger('ocr_value')->nullable();
                $blueprint->unsignedTinyInteger('ocr_confidence')->nullable();
            });
        }
    }

    public function down(): void
    {
        foreach (['meter_readings', 'meter_reading_conflicts'] as $table) {
            Schema::table($table, function (Blueprint $blueprint) {
                $blueprint->dropColumn(['photo_path', 'photo_uploaded_at', 'ocr_value', 'ocr_confidence']);
            });
        }
    }
};
