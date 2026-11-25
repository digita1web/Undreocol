<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Autorización de datos personales del suscriptor (prueba de Ley 1581). */
class CustomerConsent extends Model
{
    /** Versiones del texto que el celular puede haber leído en voz alta. */
    public const TEXT_VERSIONS = ['v1'];

    protected $fillable = [
        'accepted_at',
        'client_uuid',
        'customer_id',
        'email',
        'method',
        'officer_id',
        'phone',
        'revoked_at',
        'revoked_by',
        'signature_path',
        'text_version',
        'witness_name',
    ];

    protected $casts = ['accepted_at' => 'datetime', 'revoked_at' => 'datetime'];

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function officer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'officer_id');
    }
}
