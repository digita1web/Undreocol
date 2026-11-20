<?php

namespace Tests\Feature;

use App\Models\CashAccount;
use App\Models\Region;
use App\Models\Setting;
use App\Models\User;
use Database\Seeders\PamsimasCoreSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * The seeder used by a real installation (SEED_DEMO_DATA=false).
 */
class CleanInstallSeederTest extends TestCase
{
    use RefreshDatabase;

    public function test_settings_are_stored_as_structured_values_not_double_encoded_strings(): void
    {
        $this->seed(PamsimasCoreSeeder::class);

        $period = Setting::query()->where('key', 'billing_period')->value('value');
        $this->assertIsArray($period);
        $this->assertSame(25, $period['due_day']);
        $this->assertSame(2000, Setting::query()->where('key', 'late_fee')->value('value'));
        $this->assertSame('Mantenimiento alcantarillado', Setting::query()->where('key', 'receipt_layout')->value('value')['fixed_fee_label']);
    }

    public function test_clean_install_has_only_the_admin_and_no_demo_regions(): void
    {
        $this->seed(PamsimasCoreSeeder::class);

        $this->assertSame(['admin'], User::query()->pluck('role')->all());
        $this->assertSame(0, Region::query()->count());
        $this->assertSame(['COP'], CashAccount::query()->distinct()->pluck('currency')->all());
    }

    public function test_seeding_twice_does_not_overwrite_what_the_aqueduct_configured(): void
    {
        $this->seed(PamsimasCoreSeeder::class);
        Setting::query()->where('key', 'late_fee')->first()->update(['value' => 3500]);

        $this->seed(PamsimasCoreSeeder::class);

        $this->assertSame(3500, Setting::query()->where('key', 'late_fee')->value('value'));
        $this->assertSame(1, User::query()->count());
        // One cash account per payment method: efectivo, Nequi, Daviplata, banco.
        $this->assertSame(4, CashAccount::query()->count());
    }

    public function test_main_screens_respond_on_a_clean_install_without_regions(): void
    {
        $this->seed(PamsimasCoreSeeder::class);

        foreach (['/api/publik/summary', '/api/publik/faqs', '/api/publik/map', '/api/publik/profile', '/api/publik/transparency'] as $url) {
            $this->getJson($url)->assertOk();
        }

        $admin = User::query()->where('role', 'admin')->firstOrFail();
        Sanctum::actingAs($admin);
        // The initial admin must replace the temporary password first.
        $this->getJson('/api/admin/dashboard')->assertStatus(423)->assertJsonPath('code', 'PASSWORD_CHANGE_REQUIRED');
        $admin->forceFill(['must_change_password' => false])->save();

        foreach ([
            '/api/admin/dashboard', '/api/admin/settings', '/api/admin/customers', '/api/admin/officers',
            '/api/admin/regions', '/api/admin/receipts', '/api/admin/periods', '/api/admin/deposits',
            '/api/admin/cash-accounts', '/api/admin/expenses', '/api/admin/reports/monthly?period='.now()->format('Y-m'), '/api/admin/transparency',
        ] as $url) {
            $this->getJson($url)->assertOk();
        }

        $this->getJson('/api/admin/settings')
            ->assertJsonPath('data.settings.billing_period.due_day', 25)
            ->assertJsonPath('data.settings.receipt_layout.currency_symbol', '$');
    }
}
