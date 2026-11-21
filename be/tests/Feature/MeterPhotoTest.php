<?php

namespace Tests\Feature;

use App\Models\Customer;
use App\Models\MeterReading;
use App\Models\MeterReadingConflict;
use App\Models\Region;
use App\Models\User;
use Database\Seeders\PamsimasSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Photo evidence of readings and OCR suggestion, uploaded after sync. */
class MeterPhotoTest extends TestCase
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

    private function customer(int $skip = 0): Customer
    {
        return Customer::query()
            ->whereIn('rt_id', $this->officer->assignedRegions()->pluck('regions.id'))
            ->whereIn('status', ['aktif', 'menunggak'])
            ->whereDoesntHave('meterReadings')
            ->skip($skip)
            ->firstOrFail();
    }

    private function syncReading(Customer $customer, int $current, array $extra = []): string
    {
        $uuid = (string) Str::uuid();
        Sanctum::actingAs($this->officer);
        $this->postJson('/api/petugas/meter-readings/sync', ['readings' => [[
            'client_uuid' => $uuid, 'customer_id' => $customer->id, 'current_meter' => $current,
            'period_month' => 9, 'period_year' => 2026, 'previous_meter' => 100, ...$extra,
        ]]])->assertOk();

        return $uuid;
    }

    private function upload(string $uuid, ?UploadedFile $file = null)
    {
        return $this->post('/api/petugas/meter-readings/photo', [
            'client_uuid' => $uuid,
            'photo' => $file ?? UploadedFile::fake()->image('medidor.jpg', 1280, 960),
        ], ['Accept' => 'application/json']);
    }

    public function test_photo_waits_for_the_reading_then_is_stored_privately_once(): void
    {
        $uuid = (string) Str::uuid();
        Sanctum::actingAs($this->officer);
        $this->upload($uuid)->assertNotFound();

        $customer = $this->customer();
        $uuid = $this->syncReading($customer, 112, ['ocr_value' => 112, 'ocr_confidence' => 87]);
        $this->upload($uuid)->assertCreated()->assertJsonPath('status', 'stored');

        $reading = MeterReading::query()->where('client_uuid', $uuid)->firstOrFail();
        $this->assertSame('meter-photos/'.now()->format('Y/m')."/{$uuid}.jpg", $reading->photo_path);
        Storage::disk('local')->assertExists($reading->photo_path);
        $this->assertSame(112, $reading->ocr_value);
        $this->assertSame(87, $reading->ocr_confidence);

        // Re-upload (lost response): harmless, the evidence is not replaced.
        $firstContent = Storage::disk('local')->get($reading->photo_path);
        $this->upload($uuid, UploadedFile::fake()->image('otra.jpg', 800, 600))->assertOk()->assertJsonPath('status', 'already');
        $this->assertSame($firstContent, Storage::disk('local')->get($reading->photo_path));
    }

    public function test_another_reader_cannot_attach_a_photo_to_my_reading(): void
    {
        $uuid = $this->syncReading($this->customer(), 120);
        $intruder = User::create(['name' => 'Otro', 'username' => 'otro', 'email' => 'o@x.co', 'password' => Hash::make('Otro-2026x'), 'role' => 'petugas', 'status' => 'aktif']);
        $intruder->assignedRegions()->sync([Region::query()->where('type', 'rt')->value('id')]);

        $this->app['auth']->forgetGuards();
        Sanctum::actingAs($intruder);
        $this->upload($uuid)->assertNotFound();
    }

    public function test_invalid_files_are_rejected(): void
    {
        $uuid = $this->syncReading($this->customer(), 120);
        Sanctum::actingAs($this->officer);

        $this->upload($uuid, UploadedFile::fake()->create('lectura.pdf', 50, 'application/pdf'))->assertUnprocessable();
        $this->upload($uuid, UploadedFile::fake()->image('mini.jpg', 100, 80))->assertUnprocessable();
        $this->upload($uuid, UploadedFile::fake()->image('enorme.jpg', 1280, 960)->size(5000))->assertUnprocessable();
    }

    public function test_conflict_photo_goes_to_the_conflict_and_only_admin_sees_photos(): void
    {
        $customer = $this->customer();
        $readingUuid = $this->syncReading($customer, 120);
        $this->upload($readingUuid)->assertCreated();
        $conflictUuid = $this->syncReading($customer, 126, ['ocr_value' => 128, 'ocr_confidence' => 40]);
        $this->upload($conflictUuid)->assertCreated();

        $conflict = MeterReadingConflict::query()->where('client_uuid', $conflictUuid)->firstOrFail();
        $reading = MeterReading::query()->where('client_uuid', $readingUuid)->firstOrFail();
        Storage::disk('local')->assertExists($conflict->photo_path);
        $this->assertSame(128, $conflict->ocr_value);

        $this->getJson("/api/admin/meter-readings/{$reading->id}/photo")->assertForbidden();

        $this->app['auth']->forgetGuards();
        Sanctum::actingAs($this->admin);
        $this->get("/api/admin/meter-readings/{$reading->id}/photo")->assertOk();
        $this->get("/api/admin/meter-reading-conflicts/{$conflict->id}/photo")->assertOk();
        $this->getJson('/api/admin/meter-reading-conflicts')->assertOk()
            ->assertJsonPath('data.0.has_photo', true)
            ->assertJsonPath('data.0.existing_has_photo', true)
            ->assertJsonPath('data.0.ocr_value', 128);
        $this->getJson("/api/admin/officers/{$this->officer->id}")->assertOk()
            ->assertJsonPath('data.readings.0.has_photo', true);
    }

    public function test_reading_without_photo_reports_404_to_admin(): void
    {
        $uuid = $this->syncReading($this->customer(), 120);
        $reading = MeterReading::query()->where('client_uuid', $uuid)->firstOrFail();

        $this->app['auth']->forgetGuards();
        Sanctum::actingAs($this->admin);
        $this->getJson("/api/admin/meter-readings/{$reading->id}/photo")->assertNotFound()->assertJsonPath('message', 'Esta lectura no tiene foto.');
    }

    public function test_admin_sets_meter_drums_and_the_reader_dashboard_receives_it(): void
    {
        Sanctum::actingAs($this->admin);
        $base = [
            'base_tariff' => ['admin_fee' => 5000, 'water_rate_per_m3' => 3000],
            'billing_period' => ['due_day' => 25, 'month' => 9, 'year' => 2026],
            'late_fee' => 2000,
            'receipt_signatory' => ['name' => 'Tesorería', 'title' => 'Acueducto'],
        ];
        $this->patchJson('/api/admin/settings', ['settings' => [...$base, 'meter_drums' => 9]])->assertUnprocessable();
        $this->patchJson('/api/admin/settings', ['settings' => [...$base, 'meter_drums' => 6]])->assertOk();
        $this->getJson('/api/admin/settings')->assertOk()->assertJsonPath('data.settings.meter_drums', 6);

        Sanctum::actingAs($this->officer);
        $this->getJson('/api/petugas/dashboard')->assertOk()->assertJsonPath('data.meter_drums', 6);
    }
}
