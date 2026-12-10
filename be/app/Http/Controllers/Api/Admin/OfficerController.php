<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\Admin\StoreOfficerRequest;
use App\Http\Requests\Api\Admin\UpdateOfficerRequest;
use App\Models\Bill;
use App\Models\Customer;
use App\Models\MeterReading;
use App\Models\OfficerDeposit;
use App\Models\Setting;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\PairingService;
use App\Support\PasswordPolicy;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;

class OfficerController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $officers = User::query()
            ->where('role', 'petugas')
            ->with(['assignedRegions.parent.parent'])
            ->when($request->search, function ($query, string $search) {
                $query->where(function ($nestedQuery) use ($search) {
                    $nestedQuery->where('name', 'like', "%{$search}%")
                        ->orWhere('username', 'like', "%{$search}%")
                        ->orWhere('phone', 'like', "%{$search}%");
                });
            })
            ->latest()
            ->get()
            ->map(fn (User $officer) => $this->formatOfficer($officer));

        return response()->json(['data' => $officers]);
    }

    public function store(StoreOfficerRequest $request): JsonResponse
    {
        $validated = $request->validated();
        $photoPath = $request->file('photo')?->store('officer-photos', 'public');

        // A random temporary password, shown to the admin only once. The
        // reader must change it on first login (no more "password = phone").
        $temporaryPassword = PasswordPolicy::temporary();

        $officer = User::create([
            'avatar' => $this->makeAvatar($validated['name']),
            'email' => $validated['username'].'@pamsimas.local',
            'gender' => $validated['gender'] ?? null,
            'name' => $validated['name'],
            'must_change_password' => true,
            'password' => Hash::make($temporaryPassword),
            'phone' => $validated['phone'],
            'photo_path' => $photoPath,
            'role' => 'petugas',
            'status' => $validated['status'],
            'username' => $validated['username'],
        ]);

        $officer->assignedRegions()->sync($validated['region_ids']);

        return response()->json([
            ...$this->formatOfficer($officer->fresh(['assignedRegions.parent.parent'])),
            // Shown only in this response: it is never stored in plain text.
            'temporary_password' => $temporaryPassword,
        ], 201);
    }

    /**
     * Cómo se emparejan los celulares en ESTE servidor (la pantalla lo pregunta antes de pedir un código):
     * «publico» (dirección pública con certificado público, QR sin huella), «red_local» (QR con la huella
     * de la CA propia) o «sin_configurar».
     */
    public function pairingMode(PairingService $pairing): JsonResponse
    {
        $publica = $pairing->publicUrl();
        $huella = $publica ? null : $pairing->caFingerprint();

        return response()->json([
            'modo' => $publica ? 'publico' : ($huella ? 'red_local' : 'sin_configurar'),
            'url_publica' => $publica,
        ]);
    }

    /** Código de emparejamiento (QR) para la app del lector. Vale pocos minutos y se gasta al usarse. */
    public function pairingCode(Request $request, User $officer, PairingService $pairing, AuditLogger $auditLogger): JsonResponse
    {
        abort_unless($officer->role === 'petugas' && $officer->status === 'aktif', 404);
        // Con dirección pública (certificado público) el QR no lleva huella; si no, hace falta la CA propia.
        $publica = $pairing->publicUrl();
        $fingerprint = $publica ? null : $pairing->caFingerprint();
        if ($publica === null && $fingerprint === null) {
            return response()->json(['message' => 'Este servidor todavía no tiene el certificado de la red local listo. Ejecute la reparación del servidor y vuelva a intentar.'], 409);
        }
        $issued = $pairing->issue($officer, $request->user());
        $auditLogger->write($request->user(), 'officer.pairing_code', "Código de emparejamiento para {$officer->name}.");

        return response()->json([
            'code' => $issued['code'],
            'expires_at' => $issued['expires_at']->toIso8601String(),
            'ca_fingerprint' => $fingerprint,
            'url_publica' => $publica,
            'officer' => $officer->only(['id', 'name', 'username']),
        ]);
    }

    public function show(User $officer): JsonResponse
    {
        abort_unless($officer->role === 'petugas', 404);
        $officer->load(['assignedRegions.parent.parent']);
        $data = $this->formatOfficer($officer);
        $period = Setting::query()->where('key', 'billing_period')->value('value') ?? [];
        $month = (int) ($period['month'] ?? now()->month);
        $year = (int) ($period['year'] ?? now()->year);
        $customerIds = Customer::query()->whereIn('rt_id', $officer->assignedRegions->pluck('id'))->pluck('id');
        $deposits = OfficerDeposit::query()
            ->where('officer_id', $officer->id)
            ->withCount('payments')
            ->latest('submitted_at')
            ->get();

        // The reader only reads meters (payments are made at the office).
        $recordedReadings = MeterReading::query()
            ->whereIn('customer_id', $customerIds)
            ->where('period_month', $month)
            ->where('period_year', $year)
            ->count();

        $data['summary'] = [
            'customers' => $customerIds->count(),
            'pending_readings' => max($customerIds->count() - $recordedReadings, 0),
            'recorded_readings' => $recordedReadings,
            'pending_deposit' => (int) round((float) $deposits->where('status', 'pending')->sum('total_amount')),
            'total_bill' => (int) round((float) Bill::query()
                ->whereIn('customer_id', $customerIds)
                ->where('period_month', $month)
                ->where('period_year', $year)
                ->sum('total_amount')),
            'verified_deposit' => (int) round((float) $deposits
                ->where('status', 'verified')
                ->where('period_month', $month)
                ->where('period_year', $year)
                ->sum('received_amount')),
        ];
        $data['readings'] = MeterReading::query()
            ->with('customer:id,customer_code,name')
            ->where('officer_id', $officer->id)
            ->latest('recorded_at')
            ->latest('id')
            ->limit(100)
            ->get()
            ->map(fn (MeterReading $reading) => [
                'current_meter' => (int) $reading->current_meter,
                'customer_code' => $reading->customer?->customer_code,
                'customer_name' => $reading->customer?->name,
                'has_photo' => (bool) $reading->photo_path,
                'id' => $reading->id,
                'ocr_value' => $reading->ocr_value,
                'period' => sprintf('%04d-%02d', $reading->period_year, $reading->period_month),
                'previous_meter' => (int) $reading->previous_meter,
                'recorded_at' => $reading->recorded_at?->toDateString(),
                'usage' => (int) $reading->usage,
            ])->values();
        // Legacy field-collection history (kept for old databases).
        $data['deposits'] = $deposits->map(fn (OfficerDeposit $deposit) => [
            'cash' => (int) round((float) $deposit->cash_total),
            'customer_count' => (int) $deposit->payments_count,
            'date' => $deposit->submitted_at?->toIso8601String(),
            'id' => $deposit->id,
            'period' => sprintf('%04d-%02d', $deposit->period_year, $deposit->period_month),
            'qris' => (int) round((float) $deposit->qris_total),
            'status' => $deposit->status,
            'total' => (int) round((float) $deposit->total_amount),
        ])->values();

        return response()->json(['data' => $data]);
    }

    public function update(UpdateOfficerRequest $request, User $officer): JsonResponse
    {
        abort_unless($officer->role === 'petugas', 404);

        $validated = $request->validated();
        $photoPath = $request->file('photo')?->store('officer-photos', 'public');

        $officer->update([
            ...collect($validated)->except(['photo', 'region_ids'])->all(),
            'email' => isset($validated['username']) ? $validated['username'].'@pamsimas.local' : $officer->email,
            'photo_path' => $photoPath ?? $officer->photo_path,
        ]);

        if (array_key_exists('region_ids', $validated)) {
            $officer->assignedRegions()->sync($validated['region_ids']);
        }

        return response()->json($this->formatOfficer($officer->fresh(['assignedRegions.parent.parent'])));
    }

    /** New temporary password (shown once); all the reader's sessions are closed. */
    public function resetPassword(User $officer, AuditLogger $auditLogger): JsonResponse
    {
        abort_unless($officer->role === 'petugas', 404);

        $temporaryPassword = PasswordPolicy::temporary();
        $officer->forceFill(['must_change_password' => true, 'password' => Hash::make($temporaryPassword)])->save();
        $officer->tokens()->delete();
        $auditLogger->write(request()->user(), 'officer.password_reset', "Contraseña restablecida para {$officer->username}.");

        return response()->json([
            'message' => 'Contraseña temporal generada. Entréguela al lector; deberá cambiarla al ingresar.',
            'temporary_password' => $temporaryPassword,
        ]);
    }

    public function destroy(User $officer): JsonResponse
    {
        abort_unless($officer->role === 'petugas', 404);

        $officer->update(['status' => 'nonaktif']);

        return response()->json(['message' => 'Lector desactivado.']);
    }

    private function formatOfficer(User $officer): array
    {
        $regions = $officer->assignedRegions;
        $regionIds = $regions->pluck('id');
        $customerCounts = Customer::query()
            ->selectRaw('rt_id, COUNT(*) as total')
            ->whereIn('rt_id', $regionIds)
            ->groupBy('rt_id')
            ->pluck('total', 'rt_id');

        return [
            'id' => $officer->id,
            'officer_code' => 'LEC-'.str_pad((string) $officer->id, 3, '0', STR_PAD_LEFT),
            'name' => $officer->name,
            'username' => $officer->username,
            'phone' => $officer->phone,
            'gender' => $officer->gender,
            'photo_url' => $officer->photo_path ? asset('storage/'.$officer->photo_path) : null,
            'status' => $officer->status,
            'customers_count' => (int) $customerCounts->sum(),
            'regions' => $regions->map(function ($region) use ($customerCounts) {
                $rw = $region->parent;
                $dusun = $rw?->parent;

                return [
                    'capacity_households' => (int) $customerCounts->get($region->id, 0),
                    'dusun' => $dusun?->name,
                    'households' => (int) $customerCounts->get($region->id, 0),
                    'id' => $region->id,
                    'kampung' => $region->kampung,
                    'name' => $region->name,
                    'rt' => $region->code,
                    'rw' => $rw?->code ?? $rw?->name,
                ];
            })->values(),
        ];
    }

    private function makeAvatar(string $name): string
    {
        return collect(explode(' ', $name))
            ->filter()
            ->take(2)
            ->map(fn ($part) => mb_substr($part, 0, 1))
            ->join('');
    }
}
