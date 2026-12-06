<?php

namespace Tests\Feature;

use App\Models\Customer;
use App\Models\CustomerConsent;
use App\Models\MeterReading;
use App\Models\Region;
use App\Models\Setting;
use App\Models\User;
use Database\Seeders\PamsimasSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Medidor escaneado/escrito en campo: suscriptor nuevo, asignar a uno existente, y la oficina. */
class MeterRegistrationTest extends TestCase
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

    private function manzana(): int
    {
        return (int) $this->officer->assignedRegions()->where('type', 'rt')->value('regions.id');
    }

    private function registro(array $extra = []): array
    {
        $periodo = Setting::query()->where('key', 'billing_period')->value('value') ?? [];

        return [
            'client_uuid' => (string) Str::uuid(),
            'consent_uuid' => (string) Str::uuid(),
            'reading_uuid' => (string) Str::uuid(),
            'name' => 'Rosa Elena Suárez',
            'document_number' => '1.023.456.789',
            'phone' => '300 555 1234',
            'rt_id' => $this->manzana(),
            'lote' => '7',
            'meter_serial' => '26 012680',
            'meter_manufactured_on' => '2026-08-10',
            'consent_method' => 'signature',
            'text_version' => 'v1',
            'signature' => UploadedFile::fake()->image('firma.png', 400, 200),
            'current_meter' => 6,
            'period_month' => (int) ($periodo['month'] ?? now()->month),
            'period_year' => (int) ($periodo['year'] ?? now()->year),
            'photo' => UploadedFile::fake()->image('medidor.jpg', 640, 640),
            ...$extra,
        ];
    }

    private function registrar(array $payload)
    {
        Sanctum::actingAs($this->officer);

        return $this->post('/api/petugas/customers', $payload, ['Accept' => 'application/json']);
    }

    public function test_a_new_subscriber_with_meter_consent_and_first_reading_is_created_in_one_go(): void
    {
        $payload = $this->registro();
        $r = $this->registrar($payload)->assertCreated()
            ->assertJsonPath('status', 'created')->assertJsonPath('reading', 'created')
            ->assertJsonPath('data.meterSerial', '26012680')->assertJsonPath('data.lote', '7')
            ->assertJsonPath('data.contactPhone', '3005551234');
        $this->assertStringNotContainsString('1023456789', $r->getContent(), 'La cédula no viaja al celular');

        $c = Customer::query()->where('client_uuid', $payload['client_uuid'])->firstOrFail();
        $this->assertSame('1023456789', $c->document_number);
        $this->assertSame('aktif', $c->status);
        $this->assertSame('2026-08-10', $c->meter_manufactured_on->toDateString());
        $this->assertStringContainsString('Lote 7', $c->address);
        $this->assertSame(1, CustomerConsent::query()->where('customer_id', $c->id)->where('method', 'signature')->count());
        $lectura = MeterReading::query()->where('customer_id', $c->id)->firstOrFail();
        $this->assertSame(0, (int) $lectura->previous_meter);
        $this->assertSame(6, (int) $lectura->current_meter);
        Storage::disk('local')->assertExists($lectura->photo_path);
        $this->assertDatabaseHas('activity_logs', ['action' => 'customer.registered_field']);

        // Reenvío desde la cola: no duplica nada.
        $this->registrar($payload)->assertOk()->assertJsonPath('status', 'duplicate');
        $this->assertSame(1, Customer::query()->where('meter_serial', '26012680')->count());
        $this->assertSame(1, MeterReading::query()->where('customer_id', $c->id)->count());
    }

    public function test_repeated_document_or_meter_says_whose_it_is(): void
    {
        $this->registrar($this->registro())->assertCreated();
        $this->registrar($this->registro(['meter_serial' => '26012699']))->assertUnprocessable()
            ->assertJsonPath('errors.registro.0', fn ($m) => str_contains($m, 'Esa cédula ya es de Rosa Elena Suárez'));
        $this->registrar($this->registro(['document_number' => '99887766']))->assertUnprocessable()
            ->assertJsonPath('errors.registro.0', fn ($m) => str_contains($m, 'Ese medidor ya es de Rosa Elena Suárez'));
    }

    public function test_outside_zone_invalid_data_or_missing_signature_leave_nothing_half_done(): void
    {
        $otra = (int) \App\Models\Region::query()->where('type', 'rt')->whereNotIn('id', $this->officer->assignedRegions()->pluck('regions.id'))->value('id');
        if ($otra) {
            $this->registrar($this->registro(['rt_id' => $otra]))->assertUnprocessable()->assertJsonValidationErrors('registro');
        }
        $this->registrar($this->registro(['phone' => '12345']))->assertUnprocessable()->assertJsonValidationErrors('phone');
        $this->registrar($this->registro(['document_number' => '12']))->assertUnprocessable()->assertJsonValidationErrors('registro');
        $sinFirma = $this->registro(['signature' => null]);
        $this->registrar($sinFirma)->assertUnprocessable()->assertJsonPath('errors.registro.0', 'Falta la firma del suscriptor.');
        $this->assertNull(Customer::query()->where('client_uuid', $sinFirma['client_uuid'])->first(), 'Sin firma no queda suscriptor a medias');
        $this->assertSame(0, Customer::query()->where('meter_serial', '26012680')->count());
    }

    public function test_meter_is_assigned_to_an_existing_subscriber_and_replacing_needs_confirmation(): void
    {
        $c = Customer::query()->whereIn('rt_id', $this->officer->assignedRegions()->pluck('regions.id'))->firstOrFail();
        Sanctum::actingAs($this->officer);
        $this->postJson('/api/petugas/meters/assign', ['customer_id' => $c->id, 'meter_serial' => '26 012684', 'meter_manufactured_on' => '2026-08-10'])
            ->assertOk()->assertJsonPath('status', 'assigned')->assertJsonPath('data.meterSerial', '26012684');
        $this->postJson('/api/petugas/meters/assign', ['customer_id' => $c->id, 'meter_serial' => '26012684'])->assertOk()->assertJsonPath('status', 'duplicate');
        $this->postJson('/api/petugas/meters/assign', ['customer_id' => $c->id, 'meter_serial' => '26012685'])
            ->assertUnprocessable()->assertJsonPath('errors.medidor.0', fn ($m) => str_contains($m, 'confirme el reemplazo'));
        $this->postJson('/api/petugas/meters/assign', ['customer_id' => $c->id, 'meter_serial' => '26012685', 'replace' => true])->assertOk();
        $this->assertSame('26012685', $c->fresh()->meter_serial);
        $this->assertDatabaseHas('activity_logs', ['action' => 'customer.meter_assigned']);

        $otro = Customer::query()->whereIn('rt_id', $this->officer->assignedRegions()->pluck('regions.id'))->whereKeyNot($c->id)->firstOrFail();
        $this->postJson('/api/petugas/meters/assign', ['customer_id' => $otro->id, 'meter_serial' => '26012685'])
            ->assertUnprocessable()->assertJsonPath('errors.medidor.0', fn ($m) => str_contains($m, 'Ese medidor ya es de'));
    }

    public function test_office_requires_the_document_searches_by_it_and_records_office_consent(): void
    {
        Sanctum::actingAs($this->admin);
        $base = ['name' => 'Pedro Ramírez', 'address' => 'Calle 1', 'status' => 'aktif', 'rt_id' => $this->manzana()];
        $this->postJson('/api/admin/customers', $base)->assertUnprocessable()->assertJsonValidationErrors('document_number');
        $this->postJson('/api/admin/customers', [...$base, 'document_number' => '80.111.222', 'contact_phone' => '3104445566'])
            ->assertUnprocessable()->assertJsonValidationErrors('office_consent');
        $c = $this->postJson('/api/admin/customers', [...$base, 'document_number' => '80.111.222', 'meter_serial' => '26 012687', 'lote' => '3', 'contact_phone' => '3104445566', 'office_consent' => true])
            ->assertCreated()->json();
        $this->assertSame('80111222', $c['document_number']);
        $this->assertSame('3104445566', $c['contact_phone']);
        $this->assertSame(1, CustomerConsent::query()->where('customer_id', $c['id'])->where('method', 'oficina')->count());

        $this->postJson('/api/admin/customers', [...$base, 'document_number' => '80111222'])->assertUnprocessable()
            ->assertJsonPath('errors.document_number.0', 'Esa cédula ya es de otro suscriptor.');
        $this->getJson('/api/admin/customers?search=80.111.222')->assertOk()->assertJsonPath('data.0.customer_code', $c['customer_code']);
        $this->getJson('/api/admin/customers?search=26012687')->assertOk()->assertJsonPath('data.0.customer_code', $c['customer_code']);

        // Los suscriptores viejos se pueden editar sin cédula; si se escribe, se valida.
        $viejo = Customer::query()->whereNull('document_number')->firstOrFail();
        $this->putJson("/api/admin/customers/{$viejo->customer_code}", ['name' => $viejo->name])->assertOk();
        $this->putJson("/api/admin/customers/{$viejo->customer_code}", ['document_number' => '80111222'])->assertUnprocessable();
    }

    /** Manzana que no está en la ruta: se crea en la zona del lector, queda asignada y no se repite. */
    public function test_a_new_manzana_is_created_in_the_officer_zone_and_reused_without_duplicates(): void
    {
        $zona = Region::query()->find(Region::query()->find($this->manzana())->parent_id);
        $antes = Region::query()->where('type', 'rt')->count();

        $this->registrar($this->registro(['rt_id' => null, 'new_manzana' => 'MANZANA 21', 'new_barrio' => 'el prado']))
            ->assertCreated()->assertJsonPath('status', 'created');
        $nueva = Region::query()->where('type', 'rt')->where('name', 'Manzana 21')->firstOrFail();
        $this->assertSame($zona->id, $nueva->parent_id);
        $this->assertSame('El Prado', $nueva->kampung);
        $this->assertTrue($this->officer->assignedRegions()->whereKey($nueva->id)->exists());
        $cliente = Customer::query()->where('document_number', '1023456789')->firstOrFail();
        $this->assertSame($nueva->id, $cliente->rt_id);
        $this->assertSame('Manzana 21, Lote 7, Barrio El Prado', $cliente->address);
        $this->assertDatabaseHas('activity_logs', ['action' => 'region.created_field']);

        // Otro suscriptor en «mz 21» (escrito distinto): usa la misma manzana, no crea otra.
        $this->registrar($this->registro(['rt_id' => null, 'new_manzana' => 'mz 21', 'new_barrio' => 'El Prado', 'document_number' => '52111222', 'meter_serial' => '26012690']))
            ->assertCreated();
        $this->assertSame($antes + 1, Region::query()->where('type', 'rt')->count());
        $this->assertSame(2, Customer::query()->where('rt_id', $nueva->id)->count());
    }

    public function test_a_new_manzana_needs_a_barrio_and_never_takes_another_officers_manzana(): void
    {
        $this->registrar($this->registro(['rt_id' => null, 'new_manzana' => '21']))
            ->assertStatus(422)->assertJsonValidationErrors('new_barrio');

        // La manzana existe en la zona pero es de otro lector: se dice de quién es y no se registra nada.
        $zonaId = Region::query()->find($this->manzana())->parent_id;
        $ajena = Region::create(['code' => 'Manzana 30', 'kampung' => 'Centro', 'name' => 'Manzana 30', 'parent_id' => $zonaId, 'type' => 'rt']);
        $otro = User::factory()->create(['role' => 'petugas', 'name' => 'Otro Lector']);
        $otro->assignedRegions()->sync([$ajena->id]);
        $this->registrar($this->registro(['rt_id' => null, 'new_manzana' => 'Manzana 30', 'new_barrio' => 'Centro']))
            ->assertStatus(422)->assertJsonPath('errors.registro.0', 'La Manzana 30 ya está en la ruta de Otro Lector. Pida a la oficina que la revise.');
        $this->assertDatabaseMissing('customers', ['document_number' => '1023456789']);
        $this->assertFalse($this->officer->assignedRegions()->whereKey($ajena->id)->exists());
    }
}
