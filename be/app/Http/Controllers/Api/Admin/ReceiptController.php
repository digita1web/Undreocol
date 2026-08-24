<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\Admin\StoreReceiptBatchRequest;
use App\Http\Resources\ReceiptResource;
use App\Models\MeterReading;
use App\Models\ReceiptBatch;
use App\Services\ReceiptBatchService;
use App\Support\RealtimeNotifier;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class ReceiptController extends Controller
{
    public function __construct(private readonly ReceiptBatchService $receiptService) {}

    public function index(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'officer_id' => ['nullable', 'integer', 'exists:users,id'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
            'period' => ['nullable', 'date_format:Y-m'],
            'status' => ['nullable', 'in:queued,printed,cancelled'],
        ]);
        $receipts = $this->receiptService->list($filters);

        return ReceiptResource::collection($receipts)
            ->additional([
                'summary' => [
                    ...$this->receiptService->summary($filters),
                ],
            ])
            ->response();
    }

    public function store(StoreReceiptBatchRequest $request): JsonResponse
    {
        $batch = $this->receiptService->createBatch($request->validated(), $request->user());
        RealtimeNotifier::updated(['receipts', 'field', 'dashboard'], 'admin.receipt_batch.printed');

        return response()->json([
            'data' => $this->batchPayload($batch),
            'message' => 'Batch kwitansi berhasil dibuat dan dicatat sebagai sudah dicetak.',
        ], 201);
    }

    public function showBatch(ReceiptBatch $batch): JsonResponse
    {
        return response()->json([
            'data' => $this->batchPayload($batch->load(['officer', 'printer', 'receipts.customer', 'receipts.bill.meterReading'])),
        ]);
    }

    public function updateMeterReading(Request $request, MeterReading $meterReading): JsonResponse
    {
        $validated = $request->validate([
            'current_meter' => ['required', 'integer', 'min:0'],
            'previous_meter' => ['required', 'integer', 'min:0'],
        ]);
        abort_if($validated['current_meter'] < $validated['previous_meter'], 422, 'Meter akhir tidak boleh lebih kecil dari meter awal.');
        $usage = $validated['current_meter'] - $validated['previous_meter'];

        DB::transaction(function () use ($meterReading, $validated, $usage) {
            $receipt = $meterReading->bill?->receipts()->first();
            abort_if($receipt?->status === 'printed', 422, 'Meter tidak dapat dikoreksi setelah kwitansi dicetak. Batalkan proses cetak terlebih dahulu.');

            $meterReading->update([...$validated, 'usage' => $usage]);
            $bill = $meterReading->bill;

            if (! $bill) {
                return;
            }

            $bill->update([
                'total_amount' => ($usage * (float) $bill->water_rate) + (float) $bill->admin_fee,
                'usage' => $usage,
            ]);
            $this->receiptService->queueForBill($bill->fresh(['customer', 'meterReading.officer']));
        });

        RealtimeNotifier::updated(['receipts', 'field', 'dashboard', 'public-summary'], 'admin.meter_reading.updated');

        return response()->json(['data' => $meterReading->fresh(['bill.customer'])]);
    }

    private function batchPayload(ReceiptBatch $batch): array
    {
        return [
            'batch_number' => $batch->batch_number,
            'empty_slots' => $batch->empty_slots,
            'file_url' => $batch->file_path ? asset('storage/'.$batch->file_path) : null,
            'id' => $batch->id,
            'officer_id' => $batch->officer_id,
            'officer_name' => $batch->officer?->name,
            'page_count' => $batch->page_count,
            'period' => sprintf('%04d-%02d', $batch->period_year, $batch->period_month),
            'printed_at' => $batch->printed_at?->toIso8601String(),
            'printed_by' => $batch->printer?->only(['id', 'name']),
            'receipt_count' => $batch->receipt_count,
            'receipts' => ReceiptResource::collection($batch->receipts)->resolve(),
            'slots_per_page' => $batch->slots_per_page,
            'status' => $batch->status,
        ];
    }
}
