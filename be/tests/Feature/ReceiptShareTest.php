<?php

namespace Tests\Feature;

use App\Models\Customer;
use App\Models\ReceiptShare;
use App\Models\User;
use App\Services\ReceiptShareService;
use Database\Seeders\PamsimasSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Constancia de recibos enviados por el lector (WhatsApp o correo). */
class ReceiptShareTest extends TestCase
{
    use RefreshDatabase;

    private User $officer;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PamsimasSeeder::class);
        $this->officer = User::query()->where('role', 'petugas')->firstOrFail();
    }

    private function customer(bool $authorized = true): Customer
    {
        $customer = Customer::query()->whereIn('rt_id', $this->officer->assignedRegions()->pluck('regions.id'))->firstOrFail();
        if ($authorized) {
            $customer->forceFill(['contact_consent_at' => now(), 'contact_email' => 'ana.maria@correo.com', 'contact_phone' => '3001234567'])->save();
        }

        return $customer;
    }

    private function payload(Customer $customer, array $extra = []): array
    {
        return [
            'amount' => 25000,
            'channel' => 'whatsapp',
            'client_uuid' => (string) Str::uuid(),
            'customer_id' => $customer->id,
            'period' => now()->format('Y-m'),
            'shared_at' => now()->toIso8601String(),
            ...$extra,
        ];
    }

    private function send(array $payload)
    {
        Sanctum::actingAs($this->officer);

        return $this->postJson('/api/petugas/receipt-shares', $payload);
    }

    public function test_a_shared_receipt_is_recorded_with_the_destination_masked(): void
    {
        $customer = $this->customer();
        $payload = $this->payload($customer);

        $this->send($payload)->assertCreated()
            ->assertJsonPath('status', 'created')
            ->assertJsonPath('data.lastReceiptShare.channel', 'whatsapp')
            ->assertJsonPath('data.lastReceiptShare.period', $payload['period']);

        $share = ReceiptShare::query()->where('client_uuid', $payload['client_uuid'])->firstOrFail();
        $this->assertSame('300 *** 4567', $share->destination_masked);
        $this->assertSame($this->officer->id, $share->officer_id);
        $this->assertDatabaseHas('activity_logs', ['action' => 'receipt.shared']);

        $this->send($this->payload($customer, ['channel' => 'email']))->assertCreated();
        $this->assertSame('a***@correo.com', ReceiptShare::query()->latest('id')->firstOrFail()->destination_masked);
    }

    public function test_resending_the_same_share_does_not_duplicate_it(): void
    {
        $payload = $this->payload($this->customer());
        $this->send($payload)->assertCreated();
        $this->send($payload)->assertOk()->assertJsonPath('status', 'duplicate');

        $this->assertSame(1, ReceiptShare::query()->count());
    }

    public function test_without_consent_or_without_that_contact_the_share_is_rejected(): void
    {
        $customer = $this->customer(authorized: false);
        $this->send($this->payload($customer))->assertUnprocessable()->assertJsonValidationErrors('share');

        $customer->forceFill(['contact_consent_at' => now(), 'contact_email' => null, 'contact_phone' => '3001234567'])->save();
        $this->send($this->payload($customer, ['channel' => 'email']))->assertUnprocessable()->assertJsonValidationErrors('share');

        $this->assertSame(0, ReceiptShare::query()->count());
    }

    public function test_invalid_data_and_customers_outside_the_zone_are_rejected(): void
    {
        $customer = $this->customer();
        $this->send($this->payload($customer, ['channel' => 'sms']))->assertUnprocessable()->assertJsonValidationErrors('channel');
        $this->send($this->payload($customer, ['period' => '2026-13']))->assertUnprocessable()->assertJsonValidationErrors('period');

        $other = Customer::query()->whereNotIn('rt_id', $this->officer->assignedRegions()->pluck('regions.id'))->first();
        if ($other) {
            $other->forceFill(['contact_consent_at' => now(), 'contact_phone' => '3001234567'])->save();
            $this->send($this->payload($other))->assertUnprocessable()->assertJsonValidationErrors('share');
        }
        $this->assertSame(0, ReceiptShare::query()->count());
    }

    public function test_a_future_date_from_the_phone_is_clamped_to_now(): void
    {
        $payload = $this->payload($this->customer(), ['shared_at' => now()->addYear()->toIso8601String()]);
        $this->send($payload)->assertCreated();

        $this->assertTrue(ReceiptShare::query()->firstOrFail()->shared_at->lte(now()));
    }

    public function test_the_route_and_dashboard_give_the_phone_what_the_receipt_needs(): void
    {
        $customer = $this->customer();
        $this->send($this->payload($customer))->assertCreated();

        Sanctum::actingAs($this->officer);
        $route = $this->getJson('/api/petugas/customers?per_page=100')->assertOk();
        $row = collect($route->json('data'))->firstWhere('backendId', $customer->id);
        $this->assertSame('whatsapp', $row['lastReceiptShare']['channel']);

        $dashboard = $this->getJson('/api/petugas/dashboard')->assertOk();
        $this->assertContains('Nequi', $dashboard->json('data.payment_methods'));
        $this->assertArrayHasKey('organization_phone', $dashboard->json('data'));
    }

    public function test_masks(): void
    {
        $this->assertSame('300 *** 4567', ReceiptShareService::maskPhone('3001234567'));
        $this->assertSame('a***@correo.com', ReceiptShareService::maskEmail('ana@correo.com'));
    }
}
