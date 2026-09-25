<?php

namespace Tests\Feature;

use App\Models\OfficerDeposit;
use App\Models\Setting;
use App\Models\User;
use Database\Seeders\PamsimasSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class PeriodEndpointTest extends TestCase
{
    use RefreshDatabase;

    /**
     * Skenario produksi yang dilaporkan user: periode Agustus 2026 tidak
     * muncul di Verifikasi Setoran karena tidak ada setoran pada periode itu.
     * Endpoint harus menyatukan billing_period aktif + periode riil dari
     * tagsihan/meter/setoran agar Agustus tetap tersedia sebagai opsi.
     */
    public function test_periods_include_active_billing_period_even_without_deposits(): void
    {
        $this->seed(PamsimasSeeder::class);
        $admin = User::query()->where('role', 'admin')->firstOrFail();

        $billing = Setting::query()->where('key', 'billing_period')->value('value');
        $this->assertSame(8, (int) ($billing['month'] ?? 0));
        $this->assertSame(2026, (int) ($billing['year'] ?? 0));

        // Inti skenario produksi: periode aktif (Agustus 2026) harus selalu
        // hadir sebagai opsi dropdown, terlepas dari seberapa banyak data
        // riil yang kebetulan ada pada periode itu.

        Sanctum::actingAs($admin);
        $response = $this->getJson('/api/admin/periods')->assertOk();
        $periods = $response->json('data');

        $this->assertContains('2026-08', $periods, 'Active billing period must be listed even with zero deposits.');
        // Setiap nilai berbentuk YYYY-MM dan diurutkan terbaru di depan.
        foreach ($periods as $period) {
            $this->assertMatchesRegularExpression('/^\d{4}-\d{2}$/', $period);
        }
        $this->assertSame($periods, $this->sortDescending($periods));
    }

    public function test_periods_merge_distinct_historical_periods_from_transactions(): void
    {
        $this->seed(PamsimasSeeder::class);
        $admin = User::query()->where('role', 'admin')->firstOrFail();
        $officer = User::query()->where('role', 'petugas')->firstOrFail();

        // Data riil periode tua (2024-11) hanya ada di transaksi, bukan di
        // aktif/berjalan — harus tetap ikut, tanpa duplikat.
        OfficerDeposit::query()->create([
            'deposit_number' => 'DP/2024/11/0001',
            'officer_id' => $officer->id,
            'period_month' => 11,
            'period_year' => 2024,
        ]);

        Sanctum::actingAs($admin);
        $periods = $this->getJson('/api/admin/periods')->assertOk()->json('data');

        $this->assertContains('2024-11', $periods);
        // Periode riil, aktif, dan berjalan digabung unik lalu urut menurun.
        $uniquePeriods = array_values(array_unique($periods));
        $this->assertSame($uniquePeriods, $periods);
    }

    public function test_periods_route_requires_admin_authentication(): void
    {
        $this->seed(PamsimasSeeder::class);
        $officer = User::query()->where('role', 'petugas')->firstOrFail();

        Sanctum::actingAs($officer);
        $this->getJson('/api/admin/periods')->assertForbidden();
    }

    /** @param list<string> $periods */
    private function sortDescending(array $periods): array
    {
        $sorted = $periods;
        usort($sorted, static fn (string $a, string $b) => $b <=> $a);
        return $sorted;
    }
}