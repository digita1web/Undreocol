<?php

namespace Tests\Feature;

use App\Models\Customer;
use App\Models\Receipt;
use App\Models\User;
use App\Support\ReceiptLayout;
use Database\Seeders\PamsimasSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ReceiptLogoTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        $this->seed(PamsimasSeeder::class);
    }

    private function admin(): User
    {
        return User::query()->where('role', 'admin')->firstOrFail();
    }

    private function settingsPayload(array $layout): array
    {
        return ['settings' => [
            'base_tariff' => ['admin_fee' => 5000, 'water_rate_per_m3' => 1500],
            'billing_period' => ['due_day' => 15, 'month' => 11, 'year' => 2026],
            'late_fee' => 3000,
            'receipt_signatory' => ['name' => 'X', 'title' => 'Y'],
            'receipt_layout' => $layout,
        ]];
    }

    public function test_fresh_install_serves_generic_logo(): void
    {
        Sanctum::actingAs($this->admin());

        $response = $this->getJson('/api/admin/settings')->assertOk()
            ->assertJsonPath('data.receipt_logo.is_custom', false);
        $this->assertStringStartsWith('data:image/png;base64,', $response->json('data.receipt_logo.data_uri'));
    }

    public function test_admin_uploads_png_logo(): void
    {
        Sanctum::actingAs($this->admin());

        $response = $this->post('/api/admin/settings/receipt-logo', [
            'logo' => UploadedFile::fake()->image('logo.png', 200, 200),
        ], ['Accept' => 'application/json'])->assertOk()
            ->assertJsonPath('data.receipt_logo.is_custom', true);

        $path = $response->json('data.settings.receipt_layout.logo_path');
        $this->assertMatchesRegularExpression('#^branding/receipt-logo-[0-9a-f]{40}\.png$#', $path);
        Storage::disk('local')->assertExists($path);
    }

    public function test_svg_and_oversized_files_are_rejected(): void
    {
        Sanctum::actingAs($this->admin());

        $this->post('/api/admin/settings/receipt-logo', [
            'logo' => UploadedFile::fake()->createWithContent('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
        ], ['Accept' => 'application/json'])->assertUnprocessable();

        $this->post('/api/admin/settings/receipt-logo', [
            'logo' => UploadedFile::fake()->image('big.png', 300, 300)->size(2048),
        ], ['Accept' => 'application/json'])->assertUnprocessable();
    }

    public function test_officer_cannot_upload_logo(): void
    {
        Sanctum::actingAs(User::query()->where('role', 'petugas')->firstOrFail());

        $this->post('/api/admin/settings/receipt-logo', [
            'logo' => UploadedFile::fake()->image('logo.png', 100, 100),
        ], ['Accept' => 'application/json'])->assertForbidden();
    }

    public function test_settings_form_cannot_inject_logo_path(): void
    {
        Sanctum::actingAs($this->admin());

        $this->patchJson('/api/admin/settings', $this->settingsPayload([
            ...ReceiptLayout::defaults(),
            'logo_path' => '../../.env',
        ]))->assertOk()
            ->assertJsonPath('data.settings.receipt_layout.logo_path', null);
    }

    public function test_tampered_snapshot_path_falls_back_to_generic_logo(): void
    {
        $generic = ReceiptLayout::logoDataUri(null);

        $this->assertSame($generic, ReceiptLayout::logoDataUri('../.env'));
        $this->assertSame($generic, ReceiptLayout::logoDataUri('branding/../../.env'));
        $this->assertSame($generic, ReceiptLayout::logoDataUri('branding/missing.png'));
    }

    public function test_printed_receipt_keeps_its_logo_after_logo_is_removed(): void
    {
        $admin = $this->admin();
        $officer = User::query()->where('role', 'petugas')->firstOrFail();
        Sanctum::actingAs($admin);
        $path = $this->post('/api/admin/settings/receipt-logo', [
            'logo' => UploadedFile::fake()->image('logo.jpg', 120, 120),
        ], ['Accept' => 'application/json'])->assertOk()
            ->json('data.settings.receipt_layout.logo_path');

        $customer = Customer::query()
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
        $this->withHeader('Idempotency-Key', 'logo-freeze')
            ->postJson('/api/admin/receipts/batches', [
                'officer_id' => $officer->id, 'period' => '2026-11', 'receipt_ids' => [$receipt->id],
            ])->assertCreated()
            ->assertJsonPath('data.receipts.0.template_snapshot.layout.logo_path', $path);

        $this->deleteJson('/api/admin/settings/receipt-logo')->assertOk()
            ->assertJsonPath('data.receipt_logo.is_custom', false);

        Storage::disk('local')->assertExists($path);
        $this->assertSame($path, $receipt->fresh()->template_snapshot['layout']['logo_path']);
    }
}
