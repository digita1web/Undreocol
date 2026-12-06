<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\Customer;
use App\Models\CustomerConsent;
use App\Models\User;
use App\Services\ConsentService;
use Database\Seeders\PamsimasSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Autorización de datos personales y datos de contacto del suscriptor (Ley 1581). */
class CustomerConsentTest extends TestCase
{
    use RefreshDatabase;

    private User $officer;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        $this->seed(PamsimasSeeder::class);
        $this->officer = User::query()->where('role', 'petugas')->firstOrFail();
        $this->admin = User::query()->where('role', 'admin')->firstOrFail();
    }

    private function customer(): Customer
    {
        return Customer::query()->whereIn('rt_id', $this->officer->assignedRegions()->pluck('regions.id'))->firstOrFail();
    }

    private function payload(Customer $customer, array $extra = []): array
    {
        return [
            'client_uuid' => (string) Str::uuid(),
            'customer_id' => $customer->id,
            'method' => 'signature',
            'phone' => '300 123 4567',
            'signature' => UploadedFile::fake()->image('firma.png', 400, 200),
            'text_version' => 'v1',
            ...$extra,
        ];
    }

    private function send(array $payload)
    {
        Sanctum::actingAs($this->officer);

        return $this->postJson('/api/petugas/consents', $payload);
    }

    public function test_a_signed_consent_saves_the_contact_data_and_the_proof(): void
    {
        $customer = $this->customer();
        $payload = $this->payload($customer, ['email' => 'Ana@Correo.com']);

        $response = $this->send($payload)->assertCreated();

        $response->assertJsonPath('status', 'created')
            ->assertJsonPath('data.contactPhone', '3001234567')
            ->assertJsonPath('data.contactEmail', 'ana@correo.com');
        $consent = CustomerConsent::query()->where('client_uuid', $payload['client_uuid'])->firstOrFail();
        $this->assertSame($this->officer->id, $consent->officer_id);
        $this->assertSame('v1', $consent->text_version);
        Storage::disk('local')->assertExists($consent->signature_path);
        $this->assertNotNull($customer->fresh()->contact_consent_at);
        $this->assertDatabaseHas('activity_logs', ['action' => 'customer.consent.recorded']);
    }

    public function test_resending_the_same_consent_does_not_duplicate_it(): void
    {
        $payload = $this->payload($this->customer());
        $this->send($payload)->assertCreated();

        $again = $this->payload($this->customer(), ['client_uuid' => $payload['client_uuid'], 'phone' => '3999999999']);
        $this->send($again)->assertOk()->assertJsonPath('status', 'duplicate');

        $this->assertSame(1, CustomerConsent::query()->count());
        $this->assertSame('3001234567', $this->customer()->contact_phone, 'El reenvío no cambia lo ya guardado');
    }

    public function test_a_verbal_consent_needs_a_witness_and_no_signature(): void
    {
        $customer = $this->customer();
        $base = ['method' => 'verbal', 'signature' => null];

        $this->send($this->payload($customer, $base))->assertUnprocessable()->assertJsonValidationErrors('consent');
        $this->send($this->payload($customer, $base + ['witness_name' => 'Carlos Pérez']))->assertCreated();

        $this->assertSame('Carlos Pérez', CustomerConsent::query()->firstOrFail()->witness_name);
    }

    public function test_a_signature_method_without_signature_is_rejected(): void
    {
        $this->send($this->payload($this->customer(), ['signature' => null]))
            ->assertUnprocessable()->assertJsonValidationErrors('consent');
        $this->assertSame(0, CustomerConsent::query()->count());
    }

    public function test_invalid_contact_data_is_rejected(): void
    {
        $customer = $this->customer();

        $this->send($this->payload($customer, ['phone' => '12345']))->assertUnprocessable()->assertJsonValidationErrors('phone');
        $this->send($this->payload($customer, ['phone' => null, 'email' => 'no-es-correo']))->assertUnprocessable()->assertJsonValidationErrors('email');
        $this->send($this->payload($customer, ['phone' => null, 'email' => null]))->assertUnprocessable()->assertJsonValidationErrors('consent');
        $this->send($this->payload($customer, ['text_version' => 'v99']))->assertUnprocessable()->assertJsonValidationErrors('text_version');
    }

    public function test_a_reader_cannot_record_consent_outside_their_zone(): void
    {
        $other = Customer::query()->whereNotIn('rt_id', $this->officer->assignedRegions()->pluck('regions.id'))->first();
        if (! $other) {
            $this->markTestSkipped('La base de prueba no tiene suscriptores de otra zona.');
        }

        $this->send($this->payload($other))->assertUnprocessable()->assertJsonValidationErrors('consent');
        $this->assertNull($other->fresh()->contact_phone);
    }

    public function test_phone_normalization_accepts_colombian_formats_only(): void
    {
        foreach (['3001234567', '300 123 4567', '+57 300-123-4567', '573001234567'] as $valid) {
            $this->assertSame('3001234567', ConsentService::normalizePhone($valid), $valid);
        }
        foreach (['2001234567', '300123456', '30012345678', 'abc', '', null] as $invalid) {
            $this->assertNull(ConsentService::normalizePhone($invalid), (string) $invalid);
        }
    }

    public function test_admin_revokes_the_consent_and_the_contact_data_is_erased(): void
    {
        $customer = $this->customer();
        $payload = $this->payload($customer, ['email' => 'ana@correo.com']);
        $this->send($payload)->assertCreated();

        Sanctum::actingAs($this->admin);
        $this->deleteJson("/api/admin/customers/{$customer->customer_code}/consent")->assertOk();

        $fresh = $customer->fresh();
        $this->assertNull($fresh->contact_phone);
        $this->assertNull($fresh->contact_email);
        $this->assertNull($fresh->contact_consent_at);
        $consent = CustomerConsent::query()->where('client_uuid', $payload['client_uuid'])->firstOrFail();
        $this->assertNull($consent->phone);
        $this->assertNull($consent->email);
        $this->assertNotNull($consent->revoked_at);
        $this->assertSame($this->admin->id, $consent->revoked_by);
        Storage::disk('local')->assertExists($consent->signature_path); // la constancia se conserva
        $this->assertTrue(ActivityLog::query()->where('action', 'customer.consent.revoked')->exists());
    }

    public function test_a_reader_cannot_revoke_and_contact_data_is_not_mass_assignable(): void
    {
        $customer = $this->customer();
        Sanctum::actingAs($this->officer);
        $this->deleteJson("/api/admin/customers/{$customer->customer_code}/consent")->assertForbidden();

        Sanctum::actingAs($this->admin);
        // Sin marcar la autorización se rechaza explicando por qué (antes se ignoraba en silencio).
        $this->putJson("/api/admin/customers/{$customer->customer_code}", ['name' => $customer->name, 'contact_phone' => '3001234567'])
            ->assertUnprocessable()->assertJsonValidationErrors('office_consent');
        $this->assertNull($customer->fresh()->contact_phone, 'El celular solo entra con autorización firmada');
    }
}
