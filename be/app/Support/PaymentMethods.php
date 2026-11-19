<?php

namespace App\Support;

use App\Models\Setting;

/**
 * Payment methods accepted at the aqueduct office.
 *
 * The code is what is stored in payments.method and is also the type of the
 * cash account that receives the money (cash_accounts.type). "tunai" is the
 * code inherited from PAMSIMAS for cash and is kept for compatibility.
 *
 * Each aqueduct enables/disables methods in Ajustes (Setting
 * "payment_methods"). By default: Nequi, Daviplata and bank transfer; cash
 * is available but disabled. "qris" (Indonesia) is history only: it is never
 * offered for new payments.
 */
class PaymentMethods
{
    public const SETTING_KEY = 'payment_methods';

    /** @var array<string, array{label: string, requires_reference: bool, default_enabled: bool}> */
    public const CATALOG = [
        'nequi' => ['label' => 'Nequi', 'requires_reference' => true, 'default_enabled' => true],
        'daviplata' => ['label' => 'Daviplata', 'requires_reference' => true, 'default_enabled' => true],
        'transferencia' => ['label' => 'Transferencia bancaria', 'requires_reference' => true, 'default_enabled' => true],
        'tunai' => ['label' => 'Efectivo', 'requires_reference' => false, 'default_enabled' => false],
    ];

    /** Codes that may appear in old records but are never offered. */
    public const LEGACY_LABELS = ['qris' => 'QRIS (histórico)'];

    public static function codes(): array
    {
        return array_keys(self::CATALOG);
    }

    public static function defaults(): array
    {
        return array_map(fn (array $method) => $method['default_enabled'], self::CATALOG);
    }

    /** @return array<string, bool> enabled flag per code, merged over the defaults */
    public static function current(): array
    {
        $stored = Setting::query()->where('key', self::SETTING_KEY)->value('value');
        $stored = is_array($stored) ? $stored : [];

        return array_map('boolval', array_merge(self::defaults(), array_intersect_key($stored, self::CATALOG)));
    }

    /** @return list<string> */
    public static function enabledCodes(): array
    {
        return array_keys(array_filter(self::current()));
    }

    public static function requiresReference(string $code): bool
    {
        return self::CATALOG[$code]['requires_reference'] ?? false;
    }

    public static function label(string $code): string
    {
        return self::CATALOG[$code]['label'] ?? self::LEGACY_LABELS[$code] ?? $code;
    }

    /** Shape returned to the admin UI. */
    public static function forApi(): array
    {
        $current = self::current();

        return array_map(fn (string $code) => [
            'code' => $code,
            'enabled' => $current[$code],
            'label' => self::CATALOG[$code]['label'],
            'requires_reference' => self::CATALOG[$code]['requires_reference'],
        ], self::codes());
    }
}
