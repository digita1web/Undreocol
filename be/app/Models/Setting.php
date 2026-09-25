<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Setting extends Model
{
    protected $fillable = ['key', 'value'];

    protected $casts = ['value' => 'array'];

    /**
     * Nilai setting yang di-cache selama satu request berjalan.
     *
     * Dipakai pemanggil yang membaca setting yang sama berkali-kali dalam
     * satu siklus — mis. Bill::lateFeeAmount() yang dijalankan per pelanggan
     * di FieldCustomerPresenter — supaya bukan N+1 query ke tabel settings.
     * Cache lokal statik ini hidup selama request dan otomatis hilang setelah
     * request selesai, jadi tidak perlu di-reset manual.
     *
     * @var array<string, mixed>
     */
    private static array $runtimeCache = [];

    public static function remember(string $key): mixed
    {
        if (! array_key_exists($key, self::$runtimeCache)) {
            self::$runtimeCache[$key] = self::query()->where('key', $key)->value('value');
        }

        return self::$runtimeCache[$key];
    }
}
