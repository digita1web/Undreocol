<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\Bill;
use App\Models\Payment;
use App\Services\OfficePaymentService;
use App\Support\PaymentMethods;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Payments received at the office (Nequi, Daviplata, transfer, cash if enabled).
 */
class OfficePaymentController extends Controller
{
    /** Unpaid bills, searchable by subscriber code, name or address. */
    public function payable(Request $request): JsonResponse
    {
        $search = trim((string) $request->query('search', ''));

        $bills = Bill::query()
            ->with(['customer', 'receipts' => fn ($query) => $query->where('status', 'printed')])
            ->whereIn('payment_status', OfficePaymentService::PAYABLE_STATUSES)
            ->when($search !== '', fn ($query) => $query->whereHas('customer', fn ($customer) => $customer
                ->where('customer_code', 'like', "%{$search}%")
                ->orWhere('name', 'like', "%{$search}%")
                ->orWhere('address', 'like', "%{$search}%")))
            ->orderBy('period_year')
            ->orderBy('period_month')
            ->limit(50)
            ->get();

        return response()->json([
            'data' => $bills->map(fn (Bill $bill) => [
                'amount_due' => (int) round($bill->amountDue()),
                'base_amount' => (int) round((float) $bill->total_amount),
                'bill_id' => $bill->id,
                'customer_address' => $bill->customer?->address,
                'customer_code' => $bill->customer?->customer_code,
                'customer_name' => $bill->customer?->name,
                'invoice_number' => $bill->invoice_number,
                'late_fee' => (int) round($bill->lateFeeAmount()),
                'period' => sprintf('%04d-%02d', $bill->period_year, $bill->period_month),
                'receipt_printed' => $bill->receipts->isNotEmpty(),
                'usage' => (int) $bill->usage,
            ])->values(),
            'methods' => PaymentMethods::forApi(),
        ]);
    }

    /** Payments registered in a month (default: current), for the daily/monthly cash check. */
    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate(['period' => ['nullable', 'date_format:Y-m']]);
        $period = $validated['period'] ?? now()->format('Y-m');
        $start = now()->createFromFormat('Y-m-d', $period.'-01')->startOfMonth();

        $payments = Payment::query()
            ->with(['bill.customer', 'registrar'])
            ->whereNotNull('registered_by')
            ->whereBetween('paid_at', [$start, $start->copy()->endOfMonth()])
            ->latest('paid_at')
            ->get();

        return response()->json([
            'data' => $payments->map(fn (Payment $payment) => $this->present($payment))->values(),
            'methods' => PaymentMethods::forApi(),
            'summary' => collect(PaymentMethods::codes())->mapWithKeys(fn (string $code) => [
                $code => (int) round((float) $payments->where('status', 'verified')->where('method', $code)->sum('amount')),
            ]),
        ]);
    }

    public function store(Request $request, OfficePaymentService $service): JsonResponse
    {
        $validated = $request->validate([
            'bill_id' => ['required', 'integer', 'exists:bills,id'],
            'method' => ['required', Rule::in(PaymentMethods::codes())],
            'reference' => ['nullable', 'string', 'max:60'],
            'paid_at' => ['nullable', 'date', 'before_or_equal:today'],
            'note' => ['nullable', 'string', 'max:500'],
            'proof' => ['nullable', 'file', 'mimes:jpg,jpeg,png,pdf', 'max:2048'],
        ]);

        $payment = $service->register(Bill::findOrFail($validated['bill_id']), $validated, $request->user(), $request->file('proof'));

        return response()->json(['data' => $this->present($payment), 'message' => 'Pago registrado.'], 201);
    }

    public function void(Request $request, Payment $payment, OfficePaymentService $service): JsonResponse
    {
        $validated = $request->validate(['reason' => ['required', 'string', 'min:5', 'max:300']]);

        return response()->json([
            'data' => $this->present($service->void($payment, $validated['reason'], $request->user())),
            'message' => 'Pago anulado; la factura vuelve a estar pendiente.',
        ]);
    }

    public function proof(Payment $payment): StreamedResponse
    {
        abort_unless($payment->proof_path && Storage::disk('local')->exists($payment->proof_path), 404, 'Este pago no tiene comprobante.');

        return Storage::disk('local')->response($payment->proof_path);
    }

    private function present(Payment $payment): array
    {
        $bill = $payment->bill;

        return [
            'amount' => (int) round((float) $payment->amount),
            'bill_id' => $payment->bill_id,
            'customer_code' => $bill?->customer?->customer_code,
            'customer_name' => $bill?->customer?->name,
            'has_proof' => (bool) $payment->proof_path,
            'id' => $payment->id,
            'method' => $payment->method,
            'method_label' => PaymentMethods::label($payment->method),
            'note' => $payment->note,
            'paid_at' => $payment->paid_at?->toIso8601String(),
            'period' => $bill ? sprintf('%04d-%02d', $bill->period_year, $bill->period_month) : null,
            'reference' => $payment->reference,
            'registered_by' => $payment->registrar?->name,
            'status' => $payment->status,
        ];
    }
}
