<?php

namespace Database\Seeders;

use App\Models\CashAccount;
use App\Models\OrganizationProfile;
use App\Models\PublicMapSetting;
use App\Models\Setting;
use App\Models\Tariff;
use App\Models\User;
use App\Support\PasswordPolicy;
use App\Support\PaymentMethods;
use App\Support\ReceiptLayout;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

/**
 * Clean start for a REAL installation of UndreoCol (SEED_DEMO_DATA=false).
 *
 * Deliberately minimal and generic, because every installation belongs to a
 * different community aqueduct:
 *  - only the initial administrator (readers/lectores are created by them);
 *  - no regions: each aqueduct defines its sectors / zones / blocks;
 *  - neutral public texts, no map, no phone numbers;
 *  - tariff and receipt values are placeholders to be set in Ajustes.
 *
 * Idempotent: safe to run more than once.
 *
 * Class name kept for compatibility with existing deploy scripts.
 */
class PamsimasCoreSeeder extends Seeder
{
    /**
     * The initial administrator never gets a default password: either a
     * strong INITIAL_ADMIN_PASSWORD from .env or a random one printed once
     * here. In both cases it must be changed on first login. Re-running the
     * seeder never touches an existing admin's password.
     */
    private function createInitialAdmin(): User
    {
        $fromEnv = trim((string) env('INITIAL_ADMIN_PASSWORD', ''));
        $usable = $fromEnv !== '' && ! in_array(strtolower($fromEnv), PasswordPolicy::KNOWN_DEFAULTS, true) && strlen($fromEnv) >= 8;
        $password = $usable ? $fromEnv : PasswordPolicy::temporary();

        $admin = User::create([
            'avatar' => 'AD',
            'email' => 'admin@acueducto.local',
            'must_change_password' => true,
            'name' => 'Administrador',
            'password' => Hash::make($password),
            'role' => 'admin',
            'status' => 'aktif',
            'username' => 'admin',
        ]);

        if (! $usable) {
            $this->command?->warn('==================================================================');
            $this->command?->warn('  Usuario administrador: admin');
            $this->command?->warn("  Contraseña temporal:   {$password}");
            $this->command?->warn('  Anótela ahora: no se vuelve a mostrar. Se pedirá cambiarla al ingresar.');
            $this->command?->warn('==================================================================');
        }

        return $admin;
    }

    public function run(): void
    {
        $admin = User::query()->where('username', 'admin')->first() ?? $this->createInitialAdmin();

        Tariff::firstOrCreate([
            'is_active' => true,
        ], [
            // Fixed charge: mantenimiento alcantarillado. Water rate is a
            // placeholder: each aqueduct sets its own value in Ajustes.
            'admin_fee' => 5000,
            'created_by' => $admin->id,
            'effective_from' => now()->startOfMonth()->toDateString(),
            'water_rate_per_m3' => 3000,
        ]);

        // One account per payment method (see App\Support\PaymentMethods).
        // "type" values are internal codes; only the names are visible.
        collect([
            ['code' => 'CAJA-EFECTIVO', 'name' => 'Caja efectivo', 'type' => 'tunai'],
            ['code' => 'CAJA-NEQUI', 'name' => 'Nequi', 'type' => 'nequi'],
            ['code' => 'CAJA-DAVIPLATA', 'name' => 'Daviplata', 'type' => 'daviplata'],
            ['code' => 'CAJA-BANCO', 'name' => 'Cuenta bancaria', 'type' => 'transferencia'],
        ])->map(fn (array $account) => [...$account, 'currency' => 'COP', 'current_balance' => 0, 'opening_balance' => 0])->each(fn (array $account) => CashAccount::firstOrCreate(['type' => $account['type']], $account));

        OrganizationProfile::firstOrCreate(['id' => 1], [
            'address' => 'Dirección por definir',
            'contact_whatsapp' => null,
            'description' => 'Acueducto comunitario administrado por sus usuarios. Actualice este texto desde el panel de administración.',
            'footer_contact_label' => 'Contacte a la administración para solicitar una conexión nueva',
            'name' => 'Acueducto comunitario',
            'office_hours_days' => 'Lunes a viernes',
            'office_hours_time' => '08:00 - 16:00',
            'service_cards' => [
                ['desc' => 'Agua para cada hogar, administrada por la comunidad.', 'icon' => 'drop', 'title' => 'Servicio de agua'],
                ['desc' => 'Lecturas y cobros registrados cada mes.', 'icon' => 'receipt', 'title' => 'Cobro ordenado'],
                ['desc' => 'Ingresos y gastos a la vista de los usuarios.', 'icon' => 'chart', 'title' => 'Transparencia'],
            ],
            'title' => 'Sobre el acueducto',
        ]);

        PublicMapSetting::firstOrCreate(['id' => 1], [
            'contact_label' => 'Contacte a la administración para solicitar una conexión nueva',
            'contact_whatsapp' => null,
            'description' => 'Mapa de la red publicado por la administración.',
            'guide_steps' => [
                'Escriba a la administración con su nombre y la dirección de la vivienda.',
                'Un lector revisa si la vivienda está cerca de la red de tubería.',
                'La administración programa la visita técnica o la instalación del medidor.',
                'Espere la confirmación para la conexión.',
            ],
            'guide_title' => 'Guía para conectarse al servicio',
            'map_image_path' => null,
            'map_note' => 'La administración actualiza el mapa según el estado de la red.',
            'status' => 'normal',
            'title' => 'Red de agua',
        ]);

        // Plain PHP values: the Setting model casts "value" to JSON itself.
        // (Passing json_encode() strings here double-encoded them and every
        // reader silently fell back to its defaults.)
        $settings = [
            'billing_period' => ['month' => now()->month, 'year' => now()->year, 'due_day' => 25],
            'base_tariff' => ['water_rate_per_m3' => 3000, 'admin_fee' => 5000],
            'late_fee' => 2000,
            'receipt_signatory' => ['name' => 'Nombre del representante', 'title' => 'Presidente de la junta'],
            ReceiptLayout::SETTING_KEY => ReceiptLayout::defaults(),
            PaymentMethods::SETTING_KEY => PaymentMethods::defaults(),
            // Black (integer m³) drums of the installed meter model: Rain Meter LXSG-13D1 = 5.
            'meter_drums' => 5,
        ];

        foreach ($settings as $key => $value) {
            // firstOrCreate: never overwrite what an aqueduct already configured.
            Setting::firstOrCreate(['key' => $key], ['value' => $value]);
        }
    }
}
