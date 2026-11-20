<?php

namespace App\Http\Controllers\Api\Petugas;

use App\Exceptions\ReadingConflict;
use App\Exceptions\ReadingRejected;
use App\Http\Controllers\Controller;
use App\Http\Requests\Api\Petugas\StoreMeterReadingRequest;
use App\Models\MeterReading;
use App\Models\MeterReadingConflict;
use App\Services\MeterReadingService;
use App\Support\FieldCustomerPresenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;

class MeterReadingController extends Controller
{
    public function __construct(private readonly MeterReadingService $readings) {}

    /** One reading taken with signal. */
    public function store(StoreMeterReadingRequest $request): JsonResponse
    {
        try {
            $result = $this->readings->record($request->user(), $request->validated());
        } catch (ReadingConflict) {
            throw ValidationException::withMessages(['period_month' => 'La lectura de este suscriptor para este periodo ya fue registrada.']);
        } catch (ReadingRejected $rejected) {
            if ($rejected->field) {
                throw ValidationException::withMessages([$rejected->field => $rejected->getMessage()]);
            }
            abort(str_contains($rejected->getMessage(), 'zona') ? 403 : 422, $rejected->getMessage());
        }

        return response()->json(
            ['data' => FieldCustomerPresenter::make($result['reading']->customer->fresh())],
            $result['created'] ? 201 : 200,
        );
    }

    /**
     * Synchronisation of readings taken offline. Each item is processed on
     * its own (one bad reading never blocks the rest) and gets a status:
     *  created   – stored now
     *  duplicate – this client_uuid was already stored (safe re-send)
     *  conflict  – the customer already has a reading for that period; the
     *              phone value is kept for the admin to review, nothing is
     *              overwritten
     *  rejected  – breaks a rule; the reader can correct it and resend
     * The phone only deletes an item from its queue after a final status.
     */
    public function sync(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'readings' => ['required', 'array', 'min:1', 'max:200'],
            'readings.*.client_uuid' => ['required', 'uuid', 'distinct'],
            'readings.*.customer_id' => ['required', 'integer'],
            'readings.*.period_month' => ['required', 'integer', 'between:1,12'],
            'readings.*.period_year' => ['required', 'integer', 'between:2020,2100'],
            'readings.*.current_meter' => ['required', 'integer', 'min:0', 'max:99999999'],
            'readings.*.previous_meter' => ['nullable', 'integer', 'min:0', 'max:99999999'],
            'readings.*.recorded_at' => ['nullable', 'date'],
            'readings.*.ocr_value' => ['nullable', 'integer', 'min:0', 'max:99999999'],
            'readings.*.ocr_confidence' => ['nullable', 'integer', 'between:0,100'],
        ]);
        $officer = $request->user();
        $results = [];

        foreach ($validated['readings'] as $item) {
            $uuid = $item['client_uuid'];
            try {
                $result = $this->readings->record($officer, $item);
                $results[] = [
                    'client_uuid' => $uuid,
                    'customer' => FieldCustomerPresenter::make($result['reading']->customer->fresh()),
                    'status' => $result['created'] ? 'created' : 'duplicate',
                ];
            } catch (ReadingConflict $conflict) {
                $record = MeterReadingConflict::query()->firstOrCreate(['client_uuid' => $uuid], [
                    'current_meter' => $item['current_meter'],
                    'customer_id' => $item['customer_id'],
                    'existing_reading_id' => $conflict->existing->id,
                    'ocr_confidence' => $item['ocr_confidence'] ?? null,
                    'ocr_value' => $item['ocr_value'] ?? null,
                    'officer_id' => $officer->id,
                    'period_month' => $item['period_month'],
                    'period_year' => $item['period_year'],
                    'previous_meter' => $item['previous_meter'] ?? null,
                    'recorded_at' => MeterReadingService::normalizeRecordedAt($item['recorded_at'] ?? null),
                ]);
                $results[] = [
                    'client_uuid' => $uuid,
                    'conflict_id' => $record->id,
                    'existing' => [
                        'current_meter' => (int) $conflict->existing->current_meter,
                        'previous_meter' => (int) $conflict->existing->previous_meter,
                        'recorded_at' => $conflict->existing->recorded_at?->toDateString(),
                    ],
                    'message' => 'Ya había una lectura de este suscriptor en ese mes. Quedó para revisión de la administración.',
                    'status' => 'conflict',
                ];
            } catch (ReadingRejected $rejected) {
                $results[] = ['client_uuid' => $uuid, 'message' => $rejected->getMessage(), 'status' => 'rejected'];
            }
        }

        return response()->json(['results' => $results]);
    }

    /**
     * Photo of a reading, uploaded after the reading reached the server (same
     * client_uuid). 404 = the reading is not on the server yet: the phone keeps
     * the photo and retries. A photo already stored is never replaced
     * (evidence), so re-uploading is harmless.
     */
    public function photo(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'client_uuid' => ['required', 'uuid'],
            'photo' => ['required', 'file', 'mimes:jpg,jpeg,png,webp', 'max:3072', 'dimensions:min_width=320,min_height=240,max_width=4000,max_height=4000'],
        ]);
        $officerId = $request->user()->id;
        $target = MeterReading::query()->where('client_uuid', $validated['client_uuid'])->where('officer_id', $officerId)->first()
            ?? MeterReadingConflict::query()->where('client_uuid', $validated['client_uuid'])->where('officer_id', $officerId)->first();

        abort_unless($target, 404, 'La lectura de esta foto todavía no está en el servidor.');

        if ($target->photo_path && Storage::disk('local')->exists($target->photo_path)) {
            return response()->json(['status' => 'already']);
        }

        $extension = $request->file('photo')->getMimeType() === 'image/png' ? 'png' : ($request->file('photo')->getMimeType() === 'image/webp' ? 'webp' : 'jpg');
        $path = $request->file('photo')->storeAs('meter-photos/'.now()->format('Y/m'), $validated['client_uuid'].'.'.$extension, 'local');
        $target->forceFill(['photo_path' => $path, 'photo_uploaded_at' => now()])->save();

        return response()->json(['status' => 'stored'], 201);
    }
}
