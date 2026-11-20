<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class MeterReadingConflict extends Model
{
    protected $fillable = [
        'client_uuid', 'current_meter', 'ocr_confidence', 'ocr_value', 'photo_path', 'photo_uploaded_at', 'customer_id', 'existing_reading_id', 'officer_id', 'period_month',
        'period_year', 'previous_meter', 'recorded_at', 'resolution_note', 'resolved_at', 'resolved_by', 'status',
    ];

    protected $casts = ['photo_uploaded_at' => 'datetime', 'recorded_at' => 'datetime', 'resolved_at' => 'datetime'];

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function officer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'officer_id');
    }

    public function existingReading(): BelongsTo
    {
        return $this->belongsTo(MeterReading::class, 'existing_reading_id');
    }
}
