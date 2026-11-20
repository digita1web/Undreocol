<?php

namespace Tests\Feature;

use App\Models\Bill;
use App\Models\Customer;
use App\Models\MeterReading;
use App\Models\MeterReadingConflict;
use App\Models\Receipt;
use App\Models\User;
use Database\Seeders\PamsimasSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Readings taken without signal and synchronised later.
 */
class OfflineSyncTest extends TestCase
{
    use RefreshDatabase;

    private User $officer;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PamsimasSeeder::class);
        $this->officer = User::query()->where('role', 'petugas')->firstOrFail();
        $this->admin = User::query()->where('role', 'admin')->firstOrFail();
    }

    /** @return \Illuminate\Support\Collection<int, Customer> */
    private function unreadCustomers(int $count)
    {
        return Customer::query()
            ->whereIn('rt_id', $this->officer->assignedRegions()->pluck('regions.id'))
            ->whereIn('status', ['aktif', 'menunggak'])
            ->whereDoesntHave('meterReadings')
            ->take($count)
            ->get();
    }

    private function item(Customer $customer, int $current, array $extra = []): array
    {
        return [
            'client_uuid' => (string) Str::uuid(),
            'current_meter' => $current,
            'customer_id' => $customer->id,
            'period_month' => 9,
            'period_year' => 2026,
            'previous_meter' => 100,
            'recorded_at' => '2026-09-05T09:30:00-05:00',
            ...$extra,
        ];
    }

    private function sync(array $items)
    {
        Sanctum::actingAs($this->officer);

        return $this->postJson('/api/petugas/meter-readings/sync', ['readings' => $items]);
    }

    public function test_offline_readings_are_created_and_resending_never_duplicates(): void
    {
        [$a, $b] = $this->unreadCustomers(2)->all();
        $batch = [$this->item($a, 112), $this->item($b, 130)];

        $this->sync($batch)->assertOk()
            ->assertJsonPath('results.0.status', 'created')
            ->assertJsonPath('results.1.status', 'created')
            ->assertJsonPath('results.0.customer.backendId', $a->id);

        // Connection dropped before the phone got the answer: it sends again.
        $this->sync($batch)->assertOk()
            ->assertJsonPath('results.0.status', 'duplicate')
            ->assertJsonPath('results.1.status', 'duplicate');

        $this->assertSame(1, MeterReading::query()->where('customer_id', $a->id)->count());
        $this->assertSame(1, Bill::query()->where('customer_id', $a->id)->count());
        $this->assertSame(1, Receipt::query()->where('customer_id', $a->id)->count());

        $reading = MeterReading::query()->where('client_uuid', $batch[0]['client_uuid'])->firstOrFail();
        $this->assertSame('2026-09-05', $reading->recorded_at->toDateString());
        $this->assertNotNull($reading->synced_at);
        $this->assertSame(12, (int) $reading->usage);
    }

    public function test_evening_reading_sent_in_utc_keeps_the_colombian_date(): void
    {
        config(['app.timezone' => 'America/Bogota']);
        date_default_timezone_set('America/Bogota');
        [$customer, $other] = $this->unreadCustomers(2)->all();

        // 21:30 in Bogotá on 5 September = 02:30 UTC on 6 September.
        $this->sync([$this->item($customer, 115, ['recorded_at' => '2026-09-06T02:30:00.000Z'])])->assertOk();
        $this->assertSame('2026-09-05', MeterReading::query()->where('customer_id', $customer->id)->firstOrFail()->recorded_at->toDateString());

        $this->sync([$this->item($other, 120)]);
        $conflict = $this->item($other, 125, ['recorded_at' => '2026-09-06T02:30:00.000Z']);
        $this->sync([$conflict])->assertJsonPath('results.0.status', 'conflict');
        $this->assertSame('2026-09-05 21:30', MeterReadingConflict::query()->where('client_uuid', $conflict['client_uuid'])->firstOrFail()->recorded_at->format('Y-m-d H:i'));
    }

    public function test_reading_for_a_period_that_already_has_one_is_a_conflict_and_is_not_overwritten(): void
    {
        $customer = $this->unreadCustomers(1)->first();
        $this->sync([$this->item($customer, 120)])->assertOk()->assertJsonPath('results.0.status', 'created');

        $other = $this->item($customer, 125);
        $this->sync([$other])->assertOk()
            ->assertJsonPath('results.0.status', 'conflict')
            ->assertJsonPath('results.0.existing.current_meter', 120);
        // Re-sending the conflicted reading is also harmless.
        $this->sync([$other])->assertOk()->assertJsonPath('results.0.status', 'conflict');

        $this->assertSame(120, (int) MeterReading::query()->where('customer_id', $customer->id)->value('current_meter'));
        $this->assertSame(1, MeterReadingConflict::query()->where('client_uuid', $other['client_uuid'])->count());
    }

    public function test_one_bad_reading_does_not_block_the_rest(): void
    {
        [$good, $lower] = $this->unreadCustomers(2)->all();
        $outsideZone = Customer::query()->whereNotIn('rt_id', $this->officer->assignedRegions()->pluck('regions.id'))->firstOrFail();

        $this->sync([
            $this->item($good, 150),
            $this->item($lower, 50),          // lower than previous (100)
            $this->item($outsideZone, 200),   // not in this reader's zone
        ])->assertOk()
            ->assertJsonPath('results.0.status', 'created')
            ->assertJsonPath('results.1.status', 'rejected')
            ->assertJsonPath('results.2.status', 'rejected')
            ->assertJsonPath('results.2.message', 'El suscriptor no está en su zona asignada.');

        $this->assertSame(1, MeterReading::query()->whereIn('customer_id', [$good->id, $lower->id, $outsideZone->id])->where('period_month', 9)->where('period_year', 2026)->count());
    }

    public function test_invalid_payload_is_rejected_as_a_whole(): void
    {
        $customer = $this->unreadCustomers(1)->first();
        $item = $this->item($customer, 110);

        $this->sync([$item, $item])->assertUnprocessable()->assertJsonValidationErrors('readings.0.client_uuid');
        $this->sync([[...$item, 'client_uuid' => 'no-es-uuid']])->assertUnprocessable();
    }

    public function test_admin_accepts_the_phone_value_or_keeps_the_stored_one(): void
    {
        [$a, $b] = $this->unreadCustomers(2)->all();
        $this->sync([$this->item($a, 120), $this->item($b, 140)]);
        $phoneA = $this->item($a, 126);
        $phoneB = $this->item($b, 149);
        $this->sync([$phoneA, $phoneB]);

        Sanctum::actingAs($this->admin);
        $this->getJson('/api/admin/meter-reading-conflicts')->assertOk()->assertJsonCount(2, 'data');
        $conflictA = MeterReadingConflict::query()->where('client_uuid', $phoneA['client_uuid'])->firstOrFail();
        $conflictB = MeterReadingConflict::query()->where('client_uuid', $phoneB['client_uuid'])->firstOrFail();

        $this->withHeader('Idempotency-Key', 'accept-a')->postJson("/api/admin/meter-reading-conflicts/{$conflictA->id}/accept", ['note' => 'Foto confirma 126'])
            ->assertOk()->assertJsonPath('data.status', 'accepted');
        $readingA = MeterReading::query()->where('customer_id', $a->id)->firstOrFail();
        $this->assertSame(126, (int) $readingA->current_meter);
        $this->assertSame(26, (int) $readingA->bill->usage);

        $this->withHeader('Idempotency-Key', 'discard-b')->postJson("/api/admin/meter-reading-conflicts/{$conflictB->id}/discard")
            ->assertOk()->assertJsonPath('data.status', 'discarded');
        $this->assertSame(140, (int) MeterReading::query()->where('customer_id', $b->id)->value('current_meter'));

        $this->withHeader('Idempotency-Key', 'accept-a-again')->postJson("/api/admin/meter-reading-conflicts/{$conflictA->id}/accept")
            ->assertUnprocessable()->assertJsonPath('message', 'Este conflicto ya fue resuelto.');
        $this->getJson('/api/admin/meter-reading-conflicts')->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_a_reading_with_a_paid_bill_cannot_be_corrected(): void
    {
        $customer = $this->unreadCustomers(1)->first();
        $this->sync([$this->item($customer, 120)]);
        $reading = MeterReading::query()->where('customer_id', $customer->id)->firstOrFail();
        $reading->bill->update(['payment_status' => 'lunas']);

        Sanctum::actingAs($this->admin);
        $this->patchJson("/api/admin/meter-readings/{$reading->id}", ['current_meter' => 130, 'previous_meter' => 100])
            ->assertUnprocessable()
            ->assertJsonPath('message', 'La factura de esta lectura ya está pagada. Anule el pago antes de corregir la lectura.');
        $this->assertSame(120, (int) $reading->fresh()->current_meter);
    }

    public function test_reader_session_survives_hours_without_signal_but_admin_does_not(): void
    {
        $readerToken = $this->officer->createToken('t', ['petugas']);
        $readerToken->accessToken->forceFill(['last_used_at' => now()->subHours(5)])->save();
        $this->withHeader('Authorization', 'Bearer '.$readerToken->plainTextToken)->getJson('/api/petugas/dashboard')->assertOk();

        $this->app['auth']->forgetGuards();
        $adminToken = $this->admin->createToken('t', ['admin']);
        $adminToken->accessToken->forceFill(['last_used_at' => now()->subHours(2)])->save();
        $this->withHeader('Authorization', 'Bearer '.$adminToken->plainTextToken)->getJson('/api/admin/dashboard')->assertUnauthorized();
    }
}
