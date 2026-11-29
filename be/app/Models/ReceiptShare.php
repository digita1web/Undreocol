<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Constancia de un recibo enviado por el lector (WhatsApp o correo). */
class ReceiptShare extends Model
{
    public const CHANNELS = ['whatsapp', 'email'];

    protected $fillable = [
        'amount',
        'bill_id',
        'channel',
        'client_uuid',
        'customer_id',
        'destination_masked',
        'officer_id',
        'period',
        'shared_at',
    ];

    protected $casts = ['amount' => 'float', 'shared_at' => 'datetime'];

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function officer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'officer_id');
    }
}
