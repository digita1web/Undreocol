<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;

class Customer extends Model
{
    use SoftDeletes;

    protected $fillable = [
        'address',
        'customer_code',
        'document_number',
        'dusun_id',
        'joined_at',
        'lote',
        'meter_manufactured_on',
        'meter_serial',
        'name',
        'rt_id',
        'status',
    ];

    protected $casts = ['contact_consent_at' => 'datetime', 'joined_at' => 'date', 'meter_manufactured_on' => 'date'];

    // contact_phone, contact_email y contact_consent_at NO están en $fillable a propósito:
    // solo los escribe ConsentService (con autorización), nunca un formulario.

    public function consents(): HasMany
    {
        return $this->hasMany(CustomerConsent::class);
    }

    /** Último recibo enviado por el lector (WhatsApp o correo). */
    public function latestReceiptShare(): HasOne
    {
        return $this->hasOne(ReceiptShare::class)->latestOfMany('shared_at');
    }

    public function getRouteKeyName(): string
    {
        return 'customer_code';
    }

    /** Prefix of new subscriber codes (SUS-001, SUS-002...). */
    public const CODE_PREFIX = 'SUS';

    /**
     * Next sequential subscriber code. Codes inherited from PAMSIMAS
     * ("PAM-006", "PAM 009") still count for the sequence, so a database
     * that already has them never gets a repeated number.
     */
    public static function nextCustomerCode(): string
    {
        $lastNumber = static::query()
            ->withTrashed()
            ->where(fn ($query) => $query->where('customer_code', 'like', self::CODE_PREFIX.'%')->orWhere('customer_code', 'like', 'PAM%'))
            ->pluck('customer_code')
            ->reduce(function (int $max, string $code) {
                if (preg_match('/^(?:'.self::CODE_PREFIX.'|PAM)[- ](\d+)$/', $code, $matches) === 1) {
                    return max($max, (int) $matches[1]);
                }

                return $max;
            }, 0);

        return sprintf(self::CODE_PREFIX.'-%03d', $lastNumber + 1);
    }

    public function dusun(): BelongsTo
    {
        return $this->belongsTo(Region::class, 'dusun_id');
    }

    public function rt(): BelongsTo
    {
        return $this->belongsTo(Region::class, 'rt_id');
    }

    public function meterReadings(): HasMany
    {
        return $this->hasMany(MeterReading::class);
    }

    public function bills(): HasMany
    {
        return $this->hasMany(Bill::class);
    }
}
