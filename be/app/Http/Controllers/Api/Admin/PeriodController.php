<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\Bill;
use App\Models\MeterReading;
use App\Models\OfficerDeposit;
use App\Models\Setting;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Collection;

/**
 * Daftar periode tagihan yang pernah dipakai.
 *
 * Digunakan frontend untuk mengisi dropdown periode di Verifikasi Setoran,
 * Cetak Kwitansi, Laporan, Transparansi, Input Meter, dll — agar periode
 * lama (mulai Agustus 2026) sampai bulan berjalan selalu tersedia, tidak
 * hanya dari setoran yang kebetulan tampil di halaman.
 */
class PeriodController extends Controller
{
    public function __invoke(): JsonResponse
    {
        $periods = collect();

        // Periode tagihan aktif dari pengaturan (sumber kebenaran "bulan berjalan").
        $billingPeriod = Setting::query()->where('key', 'billing_period')->value('value') ?? [];
        $activeMonth = (int) ($billingPeriod['month'] ?? now()->month);
        $activeYear = (int) ($billingPeriod['year'] ?? now()->year);

        if ($activeMonth >= 1 && $activeMonth <= 12 && $activeYear >= 2020) {
            $periods->push(sprintf('%04d-%02d', $activeYear, $activeMonth));
        }

        // Periode riil dari data transaksi (tagihan, meter, setoran).
        $periods = $this->mergePeriodColumns($periods, Bill::class);
        $periods = $this->mergePeriodColumns($periods, MeterReading::class);
        $periods = $this->mergePeriodColumns($periods, OfficerDeposit::class);

        $periods = $periods
            ->filter(fn ($value) => is_string($value) && preg_match('/^\d{4}-\d{2}$/', (string) $value))
            ->unique()
            ->sortDesc()
            ->values();

        return response()->json(['data' => $periods]);
    }

    /**
     * Ambil pasangan (period_year, period_month) dari model apa pun yang punya
     * kolom tersebut dan gabungkan ke koleksi periode.
     */
    private function mergePeriodColumns(Collection $periods, string $model): Collection
    {
        $rows = $model::query()
            ->select('period_year', 'period_month')
            ->whereNotNull('period_year')
            ->whereNotNull('period_month')
            ->distinct()
            ->get();

        foreach ($rows as $row) {
            $periods->push(sprintf('%04d-%02d', (int) $row->period_year, (int) $row->period_month));
        }

        return $periods;
    }
}