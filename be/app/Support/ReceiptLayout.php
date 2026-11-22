<?php

namespace App\Support;

use App\Models\Setting;
use Illuminate\Support\Facades\Storage;

/**
 * Editable layout of the printed receipt (recibo/factura). Every installation
 * of UndreoCol belongs to a different community aqueduct, so nothing on the
 * receipt — organisation name, NIT, city, notes, fee labels — may be
 * hard-coded. Admins edit it from Ajustes (Setting key "receipt_layout"); this
 * class merges what is stored with sane defaults so a fresh install, or an
 * older receipt snapshot that predates a field, still renders.
 *
 * Notes support two placeholders, replaced at render time:
 *   {dia_vencimiento} -> billing_period.due_day
 *   {recargo}         -> formatted late_fee
 */
class ReceiptLayout
{
    public const SETTING_KEY = 'receipt_layout';

    public const MAX_NOTES = 5;

    /** Verde oscuro de UndreoCol (#007A55, contraste 5,4 sobre blanco). */
    public const DEFAULT_COLOR = '#007A55';

    /** Tamaños de factura que se pueden elegir (facturas por hoja carta). */
    public const PER_PAGE_OPTIONS = [1, 2, 4];

    /** Contraste mínimo (WCAG AA) del color de la factura contra el blanco. */
    public const MIN_CONTRAST = 4.5;

    /** Uploaded logos live on the private "local" disk under this folder. */
    public const LOGO_DIR = 'branding';

    /** @var array<string, string> per-request cache of logo data URIs */
    private static array $logoCache = [];

    public static function defaults(): array
    {
        return [
            'org_name' => 'ACUEDUCTO COMUNITARIO',
            'org_line1' => 'Asociación de usuarios del acueducto',
            'org_line2' => 'NIT: 000.000.000-0',
            // Contacto que va en el encabezado y el pie de la factura (opcional).
            'org_phone' => '',
            'org_email' => '',
            'org_web' => '',
            // Color de la factura (título, consumo y franja del total). Debe leerse
            // sobre blanco y en blanco y negro: contraste >= 4,5 (ver accentColor()).
            'accent_color' => self::DEFAULT_COLOR,
            // Facturas por hoja carta: 1 (grande), 2 (normal) o 4 (compactas, 2×2).
            'per_page' => 2,
            'city' => 'Municipio',
            'title' => 'Factura de servicio de acueducto',
            'fixed_fee_label' => 'Mantenimiento alcantarillado',
            'stamp_label' => 'Sello',
            'currency_symbol' => '$',
            // Set only by the logo upload endpoint, never from the settings
            // form payload (see SettingController::update()).
            'logo_path' => null,
            'notes' => [
                'Presentar un reclamo no suspende la obligación de pagar esta factura.',
                'Después del día {dia_vencimiento} de cada mes se cobra un recargo por mora de {recargo}.',
                'Con dos (2) meses de atraso el servicio se suspende hasta ponerse al día.',
            ],
        ];
    }

    /** Current layout from Settings merged over the defaults. */
    public static function current(): array
    {
        $stored = Setting::query()->where('key', self::SETTING_KEY)->value('value');

        return self::merge(is_array($stored) ? $stored : []);
    }

    /** Merge a (possibly partial, possibly old) layout over the defaults. */
    public static function merge(array $layout): array
    {
        $defaults = self::defaults();
        $merged = array_merge($defaults, array_intersect_key($layout, $defaults));
        $merged['notes'] = array_values(array_filter(
            array_map(fn ($note) => trim((string) $note), (array) $merged['notes']),
            fn (string $note) => $note !== '',
        ));

        return $merged;
    }

    /**
     * Logo as a data URI, for dompdf and for the admin preview (the API uses
     * Bearer tokens, so the browser cannot fetch a protected image by URL).
     * Falls back to the generic UndreoCol logo when no logo was uploaded, the
     * file is gone, or the path is not inside LOGO_DIR (a tampered snapshot).
     */
    public static function logoDataUri(?string $path): string
    {
        $key = $path ?? '';
        if (isset(self::$logoCache[$key])) {
            return self::$logoCache[$key];
        }

        $isSafe = is_string($path)
            && str_starts_with($path, self::LOGO_DIR.'/')
            && ! str_contains($path, '..')
            && Storage::disk('local')->exists($path);

        if ($isSafe) {
            $bytes = Storage::disk('local')->get($path);
            $mime = str_ends_with(strtolower($path), '.png') ? 'image/png' : 'image/jpeg';
        } else {
            $bytes = file_get_contents(resource_path('images/logo-undreocol.png'));
            $mime = 'image/png';
        }

        return self::$logoCache[$key] = 'data:'.$mime.';base64,'.base64_encode($bytes);
    }

    /** Contraste de un color #RRGGBB contra el blanco (1 a 21). */
    public static function contrastOnWhite(string $hex): float
    {
        if (! preg_match('/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i', $hex, $m)) {
            return 1.0;
        }
        $canal = function (string $par): float {
            $c = hexdec($par) / 255;

            return $c <= 0.03928 ? $c / 12.92 : (($c + 0.055) / 1.055) ** 2.4;
        };
        $luz = 0.2126 * $canal($m[1]) + 0.7152 * $canal($m[2]) + 0.0722 * $canal($m[3]);

        return round(1.05 / ($luz + 0.05), 2);
    }

    /** Color de la factura, o el de UndreoCol si el guardado no es válido o no se lee bien. */
    public static function accentColor(array $layout): string
    {
        $color = strtoupper((string) ($layout['accent_color'] ?? ''));

        return self::contrastOnWhite($color) >= self::MIN_CONTRAST ? $color : self::DEFAULT_COLOR;
    }

    /** Facturas por hoja elegidas (1, 2 o 4); 2 si el dato no es válido. */
    public static function perPage(array $layout): int
    {
        $n = (int) ($layout['per_page'] ?? 2);

        return in_array($n, self::PER_PAGE_OPTIONS, true) ? $n : 2;
    }

    public static function money(int|float $value, array $layout): string
    {
        return trim(($layout['currency_symbol'] ?? '$').' '.number_format((float) $value, 0, ',', '.'));
    }

    public static function renderNote(string $note, int $dueDay, int|float $lateFee, array $layout): string
    {
        return strtr($note, [
            '{dia_vencimiento}' => (string) $dueDay,
            '{recargo}' => self::money($lateFee, $layout),
        ]);
    }

    /** Validation rules for the "settings.receipt_layout" payload. */
    public static function rules(string $prefix = 'settings.receipt_layout'): array
    {
        return [
            $prefix => ['sometimes', 'array'],
            "{$prefix}.org_name" => ['required_with:'.$prefix, 'string', 'max:120'],
            "{$prefix}.org_line1" => ['nullable', 'string', 'max:160'],
            "{$prefix}.org_line2" => ['nullable', 'string', 'max:160'],
            "{$prefix}.city" => ['nullable', 'string', 'max:80'],
            "{$prefix}.org_phone" => ['nullable', 'string', 'max:40'],
            "{$prefix}.per_page" => ['nullable', 'integer', 'in:'.implode(',', self::PER_PAGE_OPTIONS)],
            "{$prefix}.org_email" => ['nullable', 'email', 'max:120'],
            "{$prefix}.org_web" => ['nullable', 'string', 'max:120'],
            "{$prefix}.accent_color" => ['nullable', 'regex:/^#[0-9a-fA-F]{6}$/', function (string $atributo, mixed $valor, \Closure $fallar) {
                if (is_string($valor) && self::contrastOnWhite($valor) < self::MIN_CONTRAST) {
                    $fallar('Ese color es muy claro: no se leería bien impreso. Elija uno más oscuro.');
                }
            }],
            "{$prefix}.title" => ['required_with:'.$prefix, 'string', 'max:120'],
            "{$prefix}.fixed_fee_label" => ['required_with:'.$prefix, 'string', 'max:60'],
            "{$prefix}.stamp_label" => ['nullable', 'string', 'max:40'],
            "{$prefix}.currency_symbol" => ['nullable', 'string', 'max:5'],
            "{$prefix}.notes" => ['nullable', 'array', 'max:'.self::MAX_NOTES],
            "{$prefix}.notes.*" => ['nullable', 'string', 'max:300'],
        ];
    }
}
