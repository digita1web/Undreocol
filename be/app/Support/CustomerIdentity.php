<?php

namespace App\Support;

/** Normalización de cédula y serie del medidor (lo mismo en el servidor y en el celular). */
final class CustomerIdentity
{
    /** Cédula: solo dígitos, de 5 a 11 («1.023.456.789» → «1023456789»). */
    public static function document(?string $value): ?string
    {
        $digits = preg_replace('/\D+/', '', (string) $value);

        return preg_match('/^\d{5,11}$/', $digits) === 1 ? $digits : null;
    }

    /** Serie del medidor: solo dígitos, de 6 a 14 («26 012680» → «26012680»). */
    public static function meterSerial(?string $value): ?string
    {
        $digits = preg_replace('/\D+/', '', (string) $value);

        return preg_match('/^\d{6,14}$/', $digits) === 1 ? $digits : null;
    }

    /** «26012680» → «26 012680» (como viene impresa). */
    public static function formatSerial(?string $serial): ?string
    {
        return $serial && strlen($serial) === 8 ? substr($serial, 0, 2).' '.substr($serial, 2) : $serial;
    }
}
