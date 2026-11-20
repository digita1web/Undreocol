<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\Admin\StoreReceiptBatchRequest;
use App\Http\Resources\ReceiptResource;
use App\Models\MeterReading;
use App\Models\ReceiptBatch;
use App\Services\MeterReadingService;
use App\Services\ReceiptBatchService;
use App\Support\RealtimeNotifier;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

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
            'message' => 'Lote de recibos creado y marcado como impreso.',
        ], 201);
    }

    public function showBatch(ReceiptBatch $batch): JsonResponse
    {
        return response()->json([
            'data' => $this->batchPayload($batch->load(['officer', 'printer', 'receipts.customer', 'receipts.bill.meterReading'])),
        ]);
    }

    public function downloadPdf(ReceiptBatch $batch): StreamedResponse|JsonResponse
    {
        // Served through this authenticated route (auth:sanctum + role:admin,
        // same as the rest of /admin) rather than a public storage URL —
        // batch_number is sequential and guessable, and the PDF carries
        // every receipt's name, address and billing amount for the batch.
        // See the comment in ReceiptPdfService::generateForBatch().
        if (! $batch->file_path || ! Storage::disk('local')->exists($batch->file_path)) {
            return response()->json(['message' => 'El PDF de este lote todavía no está disponible.'], 404);
        }

        return Storage::disk('local')->response($batch->file_path, "{$batch->batch_number}.pdf", [
            'Content-Type' => 'application/pdf',
        ]);
    }

    public function regeneratePdf(ReceiptBatch $batch): JsonResponse
    {
        try {
            $batch = $this->receiptService->regeneratePdf($batch->load(['receipts.customer', 'receipts.bill.meterReading']));
        } catch (\Throwable $exception) {
            // Full detail (dompdf/Blade error, may include local paths) goes
            // to the log only — an admin's browser doesn't need that surface.
            report($exception);

            return response()->json(['message' => 'No se pudo generar el PDF de recibos. Intente de nuevo o contacte soporte técnico si persiste.'], 500);
        }

        return response()->json([
            'data' => $this->batchPayload($batch->load(['officer', 'printer', 'receipts.customer', 'receipts.bill.meterReading'])),
            'message' => 'PDF de recibos generado de nuevo.',
        ]);
    }

    public function cancelReceipt(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'receipt_id' => ['required', 'integer', 'exists:receipts,id'],
        ]);

        $receipt = $this->receiptService->cancelPrintedReceipt($validated['receipt_id']);
        RealtimeNotifier::updated(['receipts', 'field', 'dashboard'], 'admin.receipt.cancelled');

        return response()->json([
            'data' => $receipt,
            'message' => 'Recibo anulado; vuelve a estado sin imprimir.',
        ]);
    }

    /** Private photo evidence of a reading (admin only). */
    public function meterReadingPhoto(MeterReading $meterReading): \Symfony\Component\HttpFoundation\StreamedResponse
    {
        abort_unless($meterReading->photo_path && Storage::disk('local')->exists($meterReading->photo_path), 404, 'Esta lectura no tiene foto.');

        return Storage::disk('local')->response($meterReading->photo_path);
    }

    public function updateMeterReading(Request $request, MeterReading $meterReading, MeterReadingService $readings): JsonResponse
    {
        $validated = $request->validate([
            'current_meter' => ['required', 'integer', 'min:0'],
            'previous_meter' => ['required', 'integer', 'min:0'],
        ]);

        return response()->json(['data' => $readings->correct($meterReading, (int) $validated['current_meter'], (int) $validated['previous_meter'])]);
    }

    private function batchPayload(ReceiptBatch $batch): array
    {
        return [
            'batch_number' => $batch->batch_number,
            'empty_slots' => $batch->empty_slots,
            'has_pdf' => (bool) $batch->file_path,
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
