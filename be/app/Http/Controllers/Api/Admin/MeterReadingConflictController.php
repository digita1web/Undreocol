<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\BusinessRuleException;
use App\Http\Controllers\Controller;
use App\Models\MeterReadingConflict;
use App\Services\AuditLogger;
use App\Services\MeterReadingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

/**
 * Readings that arrived from a phone for a customer/period that already had
 * one. The admin keeps the stored reading (discard) or applies the phone's
 * value (accept) through the normal correction rules.
 */
class MeterReadingConflictController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $status = $request->query('status', 'open');

        $conflicts = MeterReadingConflict::query()
            ->with(['customer:id,customer_code,name', 'officer:id,name', 'existingReading.bill:id,meter_reading_id,payment_status'])
            ->when($status !== 'all', fn ($query) => $query->where('status', $status))
            ->latest()
            ->limit(200)
            ->get();

        return response()->json(['data' => $conflicts->map(fn (MeterReadingConflict $conflict) => $this->present($conflict))->values()]);
    }

    public function accept(Request $request, MeterReadingConflict $conflict, MeterReadingService $readings, AuditLogger $audit): JsonResponse
    {
        $note = $request->validate(['note' => ['nullable', 'string', 'max:300']])['note'] ?? null;
        $this->assertOpen($conflict);
        $existing = $conflict->existingReading;
        if (! $existing) {
            throw new BusinessRuleException('La lectura original ya no existe.');
        }

        $readings->correct($existing, (int) $conflict->current_meter, (int) ($conflict->previous_meter ?? $existing->previous_meter));
        $conflict->update(['resolution_note' => $note, 'resolved_at' => now(), 'resolved_by' => $request->user()->id, 'status' => 'accepted']);
        $audit->write($request->user(), 'meter_conflict.accepted', "Conflicto de lectura #{$conflict->id}: se aplicó la lectura del celular.");

        return response()->json(['data' => $this->present($conflict->fresh()), 'message' => 'Se aplicó la lectura del celular; el recibo debe reimprimirse.']);
    }

    public function discard(Request $request, MeterReadingConflict $conflict, AuditLogger $audit): JsonResponse
    {
        $note = $request->validate(['note' => ['nullable', 'string', 'max:300']])['note'] ?? null;
        $this->assertOpen($conflict);

        $conflict->update(['resolution_note' => $note, 'resolved_at' => now(), 'resolved_by' => $request->user()->id, 'status' => 'discarded']);
        $audit->write($request->user(), 'meter_conflict.discarded', "Conflicto de lectura #{$conflict->id}: se conservó la lectura registrada.");

        return response()->json(['data' => $this->present($conflict->fresh()), 'message' => 'Se conservó la lectura registrada.']);
    }

    public function photo(MeterReadingConflict $conflict): \Symfony\Component\HttpFoundation\StreamedResponse
    {
        abort_unless($conflict->photo_path && Storage::disk('local')->exists($conflict->photo_path), 404, 'Esta lectura no tiene foto.');

        return Storage::disk('local')->response($conflict->photo_path);
    }

    private function assertOpen(MeterReadingConflict $conflict): void
    {
        if ($conflict->status !== 'open') {
            throw new BusinessRuleException('Este conflicto ya fue resuelto.');
        }
    }

    private function present(MeterReadingConflict $conflict): array
    {
        $existing = $conflict->existingReading;

        return [
            'created_at' => $conflict->created_at?->toIso8601String(),
            'customer_code' => $conflict->customer?->customer_code,
            'customer_name' => $conflict->customer?->name,
            'existing' => $existing ? [
                'bill_paid' => $existing->bill?->payment_status === 'lunas',
                'current_meter' => (int) $existing->current_meter,
                'previous_meter' => (int) $existing->previous_meter,
                'recorded_at' => $existing->recorded_at?->toDateString(),
            ] : null,
            'id' => $conflict->id,
            'existing_has_photo' => (bool) $existing?->photo_path,
            'existing_reading_id' => $existing?->id,
            'has_photo' => (bool) $conflict->photo_path,
            'ocr_value' => $conflict->ocr_value,
            'officer_name' => $conflict->officer?->name,
            'period' => sprintf('%04d-%02d', $conflict->period_year, $conflict->period_month),
            'phone' => [
                'current_meter' => (int) $conflict->current_meter,
                'previous_meter' => $conflict->previous_meter !== null ? (int) $conflict->previous_meter : null,
                'recorded_at' => $conflict->recorded_at?->toIso8601String(),
            ],
            'resolution_note' => $conflict->resolution_note,
            'status' => $conflict->status,
        ];
    }
}
