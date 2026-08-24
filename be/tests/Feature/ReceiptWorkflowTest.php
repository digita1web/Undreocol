<?php

namespace Tests\Feature;

use App\Models\Customer;
use App\Models\Receipt;
use App\Models\User;
use Database\Seeders\PamsimasSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ReceiptWorkflowTest extends TestCase
{
    use RefreshDatabase;

    public function test_meter_submission_queues_receipt_and_admin_prints_three_per_a4(): void
    {
        $this->seed(PamsimasSeeder::class);
        $admin = User::query()->where('role', 'admin')->firstOrFail();
        $officer = User::query()->where('role', 'petugas')->firstOrFail();
        $customer = $this->unmeteredCustomerFor($officer);

        Sanctum::actingAs($officer);
        $this->postJson('/api/petugas/meter-readings', [
            'current_meter' => 212,
            'customer_id' => $customer->id,
            'period_month' => 9,
            'period_year' => 2026,
            'previous_meter' => 200,
        ])->assertCreated();

        $receipt = Receipt::query()
            ->where('customer_id', $customer->id)
            ->where('period_month', 9)
            ->where('period_year', 2026)
            ->firstOrFail();

        $this->assertSame('queued', $receipt->status);
        $this->assertNotNull($receipt->bill_id);
        $this->assertSame($officer->id, $receipt->officer_id);

        Sanctum::actingAs($admin);
        $this->getJson("/api/admin/receipts?period=2026-09&officer_id={$officer->id}")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.meter_start', 200)
            ->assertJsonPath('data.0.meter_end', 212)
            ->assertJsonPath('data.0.meter_usage', 12)
            ->assertJsonPath('summary.slots_per_page', 3);

        $this->withHeader('Idempotency-Key', 'receipt-workflow-three-up')
            ->postJson('/api/admin/receipts/batches', [
                'include_empty_slots' => true,
                'officer_id' => $officer->id,
                'period' => '2026-09',
                'receipt_ids' => [$receipt->id],
                'template' => 'pamsimas-a4-3-up',
            ])
            ->assertCreated()
            ->assertJsonPath('data.receipt_count', 1)
            ->assertJsonPath('data.page_count', 1)
            ->assertJsonPath('data.slots_per_page', 3)
            ->assertJsonPath('data.empty_slots', 2)
            ->assertJsonPath('data.receipts.0.template_snapshot.signatory_name', 'ADE SOPIAN')
            ->assertJsonPath('data.receipts.0.template_snapshot.signatory_title', 'Ketua KPSPAMS TIRTA SARI');

        Sanctum::actingAs($officer);
        $this->post('/api/petugas/payments', [
            'bill_id' => $receipt->bill_id,
            'method' => 'tunai',
            'proof' => UploadedFile::fake()->create('kwitansi-cap.jpg', 100, 'image/jpeg'),
        ], ['Accept' => 'application/json'])->assertCreated();
    }

    public function test_payment_is_rejected_until_admin_prints_the_receipt(): void
    {
        $this->seed(PamsimasSeeder::class);
        $officer = User::query()->where('role', 'petugas')->firstOrFail();
        $customer = $this->unmeteredCustomerFor($officer);

        Sanctum::actingAs($officer);
        $this->postJson('/api/petugas/meter-readings', [
            'current_meter' => 307,
            'customer_id' => $customer->id,
            'period_month' => 10,
            'period_year' => 2026,
            'previous_meter' => 300,
        ])->assertCreated();

        $receipt = Receipt::query()
            ->where('customer_id', $customer->id)
            ->where('period_month', 10)
            ->where('period_year', 2026)
            ->firstOrFail();

        $this->post('/api/petugas/payments', [
            'bill_id' => $receipt->bill_id,
            'method' => 'tunai',
            'proof' => UploadedFile::fake()->create('kwitansi-cap.jpg', 100, 'image/jpeg'),
        ], ['Accept' => 'application/json'])
            ->assertStatus(422)
            ->assertJsonPath('message', 'Pembayaran belum dapat dicatat karena kwitansi fisik belum dicetak admin.');
    }

    public function test_printed_receipt_uses_the_signatory_configured_in_settings(): void
    {
        $this->seed(PamsimasSeeder::class);
        \App\Models\Setting::query()->updateOrCreate(
            ['key' => 'receipt_signatory'],
            ['value' => ['name' => 'BUDI SANTOSO', 'title' => 'Sekretaris KPSPAMS TIRTA SARI']],
        );
        $admin = User::query()->where('role', 'admin')->firstOrFail();
        $officer = User::query()->where('role', 'petugas')->firstOrFail();
        $customer = $this->unmeteredCustomerFor($officer);

        Sanctum::actingAs($officer);
        $this->postJson('/api/petugas/meter-readings', [
            'current_meter' => 220,
            'customer_id' => $customer->id,
            'period_month' => 11,
            'period_year' => 2026,
            'previous_meter' => 200,
        ])->assertCreated();
        $receipt = Receipt::query()
            ->where('customer_id', $customer->id)
            ->where('period_month', 11)
            ->where('period_year', 2026)
            ->firstOrFail();

        Sanctum::actingAs($admin);
        $this->withHeader('Idempotency-Key', 'receipt-workflow-dynamic-signatory')
            ->postJson('/api/admin/receipts/batches', [
                'officer_id' => $officer->id,
                'period' => '2026-11',
                'receipt_ids' => [$receipt->id],
            ])
            ->assertCreated()
            ->assertJsonPath('data.receipts.0.template_snapshot.signatory_name', 'BUDI SANTOSO')
            ->assertJsonPath('data.receipts.0.template_snapshot.signatory_title', 'Sekretaris KPSPAMS TIRTA SARI');
    }

    private function unmeteredCustomerFor(User $officer): Customer
    {
        return Customer::query()
            ->whereIn('rt_id', $officer->assignedRegions()->pluck('regions.id'))
            ->whereIn('status', ['aktif', 'menunggak'])
            ->whereDoesntHave('meterReadings')
            ->firstOrFail();
    }
}
