<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\Admin\StoreCustomerRequest;
use App\Http\Requests\Api\Admin\UpdateCustomerRequest;
use App\Models\Bill;
use App\Models\Customer;
use App\Services\ConsentService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class CustomerController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'dusun_id' => ['nullable', 'integer', 'exists:regions,id'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
            'search' => ['nullable', 'string', 'max:120'],
            'status' => ['nullable', 'in:aktif,menunggak,nonaktif'],
        ]);
        $customers = Customer::query()
            ->with(['dusun', 'rt.parent'])
            ->when($validated['search'] ?? null, function ($query, string $search) {
                $query->where(function ($nested) use ($search) {
                    $digitos = preg_replace('/\D+/', '', $search);
                    $nested->where('name', 'like', "%{$search}%")
                        ->orWhere('customer_code', 'like', "%{$search}%")
                        ->orWhere('address', 'like', "%{$search}%")
                        // Por cédula o serie del medidor (con o sin puntos y espacios).
                        ->when(strlen($digitos) >= 4, fn ($q) => $q->orWhere('document_number', 'like', "%{$digitos}%")->orWhere('meter_serial', 'like', "%{$digitos}%"));
                });
            })
            ->when($validated['dusun_id'] ?? null, fn ($query, $dusunId) => $query->where('dusun_id', $dusunId))
            ->when($validated['status'] ?? null, fn ($query, $status) => $query->where('status', $status))
            ->latest()
            ->paginate(min((int) ($validated['per_page'] ?? 15), 100));

        return response()->json([
            ...$customers->toArray(),
            'summary' => [
                'active' => Customer::query()->where('status', 'aktif')->count(),
                'attention' => Customer::query()->where('status', '!=', 'aktif')->count(),
                'total' => Customer::query()->count(),
            ],
        ]);
    }

    public function store(StoreCustomerRequest $request, ConsentService $consents): JsonResponse
    {
        $datos = $this->conSector($request->validated());
        $this->exigirAutorizacion($datos);
        $customer = DB::transaction(function () use ($datos, $request, $consents) {
            $customer = Customer::create([
                ...collect($datos)->except(self::CONTACTO)->all(),
                'customer_code' => Customer::nextCustomerCode(),
            ]);
            $this->guardarContacto($customer, $datos, $request, $consents);

            return $customer;
        });

        return response()->json($customer->fresh(['dusun', 'rt.parent']), 201);
    }

    private const CONTACTO = ['contact_phone', 'contact_email', 'office_consent'];

    /**
     * El sector (dusun) se deriva de la manzana si no viene: sin él, el formulario de edición no
     * puede mostrar sector y zona, y los filtros por sector no lo encuentran.
     */
    private function conSector(array $datos): array
    {
        if (empty($datos['dusun_id']) && ! empty($datos['rt_id'])) {
            $manzana = \App\Models\Region::query()->with('parent')->find($datos['rt_id']);
            $sector = $manzana?->parent?->parent_id;
            if ($sector) {
                $datos['dusun_id'] = $sector;
            }
        }

        return $datos;
    }

    /** Celular o correo escritos en la oficina: solo si el suscriptor lo autorizó (Ley 1581). */
    private function exigirAutorizacion(array $datos): void
    {
        $hayContacto = ! empty($datos['contact_phone']) || ! empty($datos['contact_email']);
        if ($hayContacto && empty($datos['office_consent'])) {
            throw ValidationException::withMessages(['office_consent' => 'Para guardar el celular o el correo, marque que el suscriptor lo autorizó.']);
        }
        if (! empty($datos['contact_phone']) && ConsentService::normalizePhone($datos['contact_phone']) === null) {
            throw ValidationException::withMessages(['contact_phone' => 'El celular debe tener 10 dígitos y empezar por 3.']);
        }
    }

    private function guardarContacto(Customer $customer, array $datos, Request $request, ConsentService $consents): void
    {
        if (! empty($datos['office_consent']) && (! empty($datos['contact_phone']) || ! empty($datos['contact_email']))) {
            $consents->recordOffice($request->user(), $customer, $datos['contact_phone'] ?? null, $datos['contact_email'] ?? null);
        }
    }

    public function show(Customer $customer): JsonResponse
    {
        $customer->load([
            'dusun',
            'rt.parent',
            'bills' => fn ($query) => $query
                ->with(['meterReading', 'payments', 'receipts'])
                ->orderByDesc('period_year')
                ->orderByDesc('period_month'),
        ]);
        $history = $customer->bills->map(fn (Bill $bill) => $this->formatBill($bill));

        return response()->json([
            'data' => [
                'customer' => [
                    'address' => $customer->address,
                    'customer_code' => $customer->customer_code,
                    'dusun' => $customer->dusun?->name,
                    'joined_at' => $customer->joined_at?->toDateString(),
                    'kampung' => $customer->rt?->kampung,
                    'name' => $customer->name,
                    'rt' => $customer->rt?->code ?? $customer->rt?->name,
                    'rw' => $customer->rt?->parent?->code ?? $customer->rt?->parent?->name,
                    'status' => $customer->status,
                    // Identidad y medidor (solo la oficina ve la cédula).
                    'document_number' => $customer->document_number,
                    'lote' => $customer->lote,
                    'meter_serial' => $customer->meter_serial,
                    'meter_manufactured_on' => $customer->meter_manufactured_on?->toDateString(),
                    'contact_phone' => $customer->contact_phone,
                    'contact_email' => $customer->contact_email,
                    'contact_consent_at' => $customer->contact_consent_at?->toIso8601String(),
                ],
                'current_bill' => $history->first(),
                'history' => $history,
            ],
        ]);
    }

    public function update(UpdateCustomerRequest $request, Customer $customer, ConsentService $consents): JsonResponse
    {
        $datos = $this->conSector($request->validated());
        $this->exigirAutorizacion($datos);
        DB::transaction(function () use ($customer, $datos, $request, $consents) {
            $customer->update(collect($datos)->except(self::CONTACTO)->all());
            $this->guardarContacto($customer, $datos, $request, $consents);
        });

        return response()->json($customer->fresh(['dusun', 'rt.parent']));
    }

    public function destroy(Customer $customer): JsonResponse
    {
        $customer->delete();

        return response()->json(['message' => 'Suscriptor eliminado']);
    }

    private function formatBill(Bill $bill): array
    {
        $payment = $bill->payments->sortByDesc('paid_at')->first();
        $meter = $bill->meterReading;

        return [
            'amount' => (int) round((float) $bill->amountDue()),
            'base_amount' => (int) round((float) $bill->total_amount),
            'deposit_id' => $payment?->officer_deposit_id,
            'invoice_number' => $bill->invoice_number,
            'late_fee' => (int) round((float) $bill->lateFeeAmount()),
            'meter_current' => (int) ($meter?->current_meter ?? 0),
            'meter_previous' => (int) ($meter?->previous_meter ?? 0),
            'paid_at' => $payment?->paid_at?->toIso8601String(),
            'payment_method' => $payment?->method,
            'period' => sprintf('%04d-%02d', $bill->period_year, $bill->period_month),
            'print_status' => $bill->print_status,
            'status' => $bill->payment_status,
            'usage' => (int) $bill->usage,
        ];
    }
}
