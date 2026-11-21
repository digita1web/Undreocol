<?php

namespace App\Support;

use App\Models\User;
use Closure;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rules\Password;

/**
 * Password rules for UndreoCol accounts.
 *
 * - No default passwords: the initial admin and every new reader get a
 *   random temporary password that must be changed on first login.
 * - A reader's password is no longer their phone number.
 * - Minimum policy: 8+ characters with letters and numbers, different from
 *   the username and the phone.
 */
class PasswordPolicy
{
    /** No 0/O, 1/l/I: temporary passwords are read aloud or copied by hand. */
    private const ALPHABET_LETTERS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ';

    private const ALPHABET_DIGITS = '23456789';

    /** Known weak values that must never stay as a real password. */
    public const KNOWN_DEFAULTS = ['password', '0812-3456-7890'];

    /** Validation rules for a new password chosen by the user. */
    public static function rules(?User $user = null): array
    {
        return [
            'required',
            'string',
            'confirmed',
            'max:72',
            Password::min(8)->letters()->numbers(),
            function (string $attribute, mixed $value, Closure $fail) use ($user) {
                $plain = mb_strtolower(trim((string) $value));
                $forbidden = array_filter([
                    mb_strtolower((string) $user?->username),
                    preg_replace('/\D/', '', (string) $user?->phone),
                    ...self::KNOWN_DEFAULTS,
                ]);
                $digits = preg_replace('/\D/', '', $plain);
                foreach ($forbidden as $bad) {
                    if ($bad !== '' && ($plain === $bad || ($digits !== '' && $digits === $bad && strlen($bad) >= 7))) {
                        $fail('La contraseña no puede ser el usuario, el celular ni una contraseña por defecto.');

                        return;
                    }
                }
            },
        ];
    }

    /** Random temporary password like "Kp7m-Qx3t" (letters + digits, easy to dictate). */
    public static function temporary(): string
    {
        $pick = fn (string $alphabet) => $alphabet[random_int(0, strlen($alphabet) - 1)];
        $chunk = fn () => $pick(self::ALPHABET_LETTERS).$pick(self::ALPHABET_LETTERS).$pick(self::ALPHABET_DIGITS).$pick(self::ALPHABET_LETTERS);

        return $chunk().'-'.$chunk();
    }

    /** True when the stored hash is a known default or the user's own phone. */
    public static function isWeakDefault(User $user): bool
    {
        $candidates = [...self::KNOWN_DEFAULTS];
        if ($user->phone) {
            $candidates[] = $user->phone;
            $candidates[] = preg_replace('/\D/', '', $user->phone);
        }

        foreach (array_unique($candidates) as $candidate) {
            if ($candidate !== '' && Hash::check($candidate, $user->password)) {
                return true;
            }
        }

        return false;
    }

    /** Marks every account with a weak/default password for a forced change. */
    public static function flagWeakDefaults(): int
    {
        $flagged = 0;
        User::query()->where('must_change_password', false)->each(function (User $user) use (&$flagged) {
            if (self::isWeakDefault($user)) {
                $user->forceFill(['must_change_password' => true])->save();
                $flagged++;
            }
        });

        return $flagged;
    }
}
