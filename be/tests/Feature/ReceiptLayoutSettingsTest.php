<?php

namespace Tests\Feature;

use App\Models\Receipt;
use App\Models\User;
use App\Support\ReceiptLayout;
use Database\Seeders\PamsimasSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ReceiptLayoutSettingsTest extends TestCase
{
    use RefreshDatabase;

    private function settingsPayload(array $layout): array
    {
        return ['settings' => [
            'base_tariff' => ['admin_fee' => 5000, 'water_rate_per_m3' => 1500],
            'billing_period' => ['due_day' => 15, 'month' => 11, 'year' => 2026],
            'late_fee' => 3000,
            'receipt_signatory' => ['name' => 'MATEO CASTRO', 'title' => 'Presidente'],
            'receipt_layout' => $layout,
        ]];
    }

    public function test_settings_expose_default_layout_on_a_fresh_install(): void
    {
        $this->seed(PamsimasSeeder::class);
        Sanctum::actingAs(User::query()->where('role', 'admin')->firstOrFail());

        $this->getJson('/api/admin/settings')
            ->assertOk()
            ->assertJsonPath('data.settings.receipt_layout.fixed_fee_label', 'Mantenimiento alcantarillado')
            ->assertJsonPath('data.settings.receipt_layout.currency_symbol', '$');
    }

    public function test_admin_edits_layout_and_printed_receipt_freezes_it(): void
    {
        $this->seed(PamsimasSeeder::class);
        $admin = User::query()->where('role', 'admin')->firstOrFail();
        $officer = User::query()->where('role', 'petugas')->firstOrFail();

        Sanctum::actingAs($admin);
        $this->patchJson('/api/admin/settings', $this->settingsPayload([
            'org_name' => 'ACUEDUCTO BARRIO NUEVO',
            'org_line1' => 'Junta Administradora',
            'org_line2' => 'NIT 901.234.567-8',
            'city' => 'Villavicencio',
            'title' => 'Recibo de agua',
            'fixed_fee_label' => 'Mant. alcantarillado',
            'notes' => ['Pague antes del día {dia_vencimiento}; luego recargo de {recargo}.', '   '],
        ]))->assertOk()
            ->assertJsonPath('data.settings.receipt_layout.org_name', 'ACUEDUCTO BARRIO NUEVO')
            ->assertJsonCount(1, 'data.settings.receipt_layout.notes')
            // Fields not sent keep their defaults.
            ->assertJsonPath('data.settings.receipt_layout.stamp_label', 'Sello');

        $customer = \App\Models\Customer::query()
            ->whereIn('rt_id', $officer->assignedRegions()->pluck('regions.id'))
            ->whereIn('status', ['aktif', 'menunggak'])
            ->whereDoesntHave('meterReadings')
            ->firstOrFail();

        Sanctum::actingAs($officer);
        $this->postJson('/api/petugas/meter-readings', [
            'current_meter' => 210, 'customer_id' => $customer->id,
            'period_month' => 11, 'period_year' => 2026, 'previous_meter' => 200,
        ])->assertCreated();
        $receipt = Receipt::query()->where('customer_id', $customer->id)->firstOrFail();

        Sanctum::actingAs($admin);
        $batchId = $this->withHeader('Idempotency-Key', 'receipt-layout-freeze')
            ->postJson('/api/admin/receipts/batches', [
                'officer_id' => $officer->id, 'period' => '2026-11', 'receipt_ids' => [$receipt->id],
            ])->assertCreated()
            ->assertJsonPath('data.receipts.0.template_snapshot.layout.org_name', 'ACUEDUCTO BARRIO NUEVO')
            ->assertJsonPath('data.receipts.0.template_snapshot.month_label', 'Noviembre 2026')
            ->json('data.id');

        $this->getJson("/api/admin/receipts/batches/{$batchId}/pdf")->assertOk();
    }

    public function test_contact_fields_and_a_readable_color_are_saved(): void
    {
        $this->seed(\Database\Seeders\PamsimasSeeder::class);
        \Laravel\Sanctum\Sanctum::actingAs(\App\Models\User::query()->where('role', 'admin')->firstOrFail());
        $layout = ['org_name' => 'ACUEDUCTO DEL SUR', 'title' => 'Factura', 'fixed_fee_label' => 'Cargo fijo',
            'org_phone' => '300 000 0000', 'org_email' => 'acueducto@correo.com', 'org_web' => 'www.acueducto.com', 'accent_color' => '#2537B8'];
        $this->patchJson('/api/admin/settings', $this->settingsPayload($layout))->assertOk();
        $this->getJson('/api/admin/settings')->assertOk()
            ->assertJsonPath('data.settings.receipt_layout.org_phone', '300 000 0000')
            ->assertJsonPath('data.settings.receipt_layout.org_email', 'acueducto@correo.com')
            ->assertJsonPath('data.settings.receipt_layout.accent_color', '#2537B8');
    }

    public function test_invoices_per_page_accepts_only_one_two_or_four(): void
    {
        $this->seed(\Database\Seeders\PamsimasSeeder::class);
        \Laravel\Sanctum\Sanctum::actingAs(\App\Models\User::query()->where('role', 'admin')->firstOrFail());
        $base = ['org_name' => 'X', 'title' => 'Factura', 'fixed_fee_label' => 'Cargo fijo'];
        foreach ([1, 2, 4] as $bien) {
            $this->patchJson('/api/admin/settings', $this->settingsPayload([...$base, 'per_page' => $bien]))->assertOk();
            $this->assertSame($bien, \App\Support\ReceiptLayout::perPage(\App\Support\ReceiptLayout::current()));
        }
        foreach ([3, 6, 0] as $malo) {
            $this->patchJson('/api/admin/settings', $this->settingsPayload([...$base, 'per_page' => $malo]))
                ->assertUnprocessable()->assertJsonValidationErrors('settings.receipt_layout.per_page');
        }
    }

    public function test_light_or_invalid_colors_are_rejected(): void
    {
        $this->seed(\Database\Seeders\PamsimasSeeder::class);
        \Laravel\Sanctum\Sanctum::actingAs(\App\Models\User::query()->where('role', 'admin')->firstOrFail());
        $base = ['org_name' => 'X', 'title' => 'Factura', 'fixed_fee_label' => 'Cargo fijo'];
        foreach (['#FFFF00', '#06A96F', 'verde', '#12345'] as $malo) {   // amarillo y el verde claro del kit no se leen al imprimir
            $this->patchJson('/api/admin/settings', $this->settingsPayload([...$base, 'accent_color' => $malo]))
                ->assertUnprocessable()->assertJsonValidationErrors('settings.receipt_layout.accent_color');
        }
        $this->assertSame(\App\Support\ReceiptLayout::DEFAULT_COLOR, \App\Support\ReceiptLayout::accentColor(['accent_color' => '#FFFF00']));
        $this->assertGreaterThanOrEqual(4.5, \App\Support\ReceiptLayout::contrastOnWhite(\App\Support\ReceiptLayout::DEFAULT_COLOR));
    }

    public function test_layout_validation_rejects_too_many_notes(): void
    {
        $this->seed(PamsimasSeeder::class);
        Sanctum::actingAs(User::query()->where('role', 'admin')->firstOrFail());

        $this->patchJson('/api/admin/settings', $this->settingsPayload([
            ...ReceiptLayout::defaults(),
            'notes' => array_fill(0, ReceiptLayout::MAX_NOTES + 1, 'nota'),
        ]))->assertUnprocessable();
    }

    public function test_note_placeholders_are_rendered_with_colombian_format(): void
    {
        $layout = ReceiptLayout::defaults();

        $this->assertSame(
            'Hasta el 15, luego $ 12.500',
            ReceiptLayout::renderNote('Hasta el {dia_vencimiento}, luego {recargo}', 15, 12500, $layout),
        );
    }
}
