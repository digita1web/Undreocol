<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\DocumentTemplate;
use App\Models\Faq;
use App\Models\Setting;
use App\Models\Tariff;
use App\Services\AuditLogger;
use App\Support\PaymentMethods;
use App\Support\ReceiptLayout;
use App\Support\RealtimeNotifier;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

class SettingController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json([
            'data' => [
                'faqs' => Faq::orderBy('sort_order')->get(),
                'active_tariff' => Tariff::query()->where('is_active', true)->latest('effective_from')->first(),
                'settings' => [
                    ...Setting::all()->pluck('value', 'key')->all(),
                    ReceiptLayout::SETTING_KEY => $layout = ReceiptLayout::current(),
                ],
                'meter_drums' => (int) (Setting::query()->where('key', 'meter_drums')->value('value') ?? 5),
                'payment_methods' => PaymentMethods::forApi(),
                'receipt_logo' => [
                    'data_uri' => ReceiptLayout::logoDataUri($layout['logo_path']),
                    'is_custom' => $layout['logo_path'] !== null,
                ],
                'templates' => DocumentTemplate::latest()->get(),
            ],
        ]);
    }

    public function update(Request $request, AuditLogger $auditLogger): JsonResponse
    {
        $validated = $request->validate([
            'settings' => ['required', 'array'],
            'settings.base_tariff' => ['required', 'array'],
            'settings.base_tariff.admin_fee' => ['required', 'numeric', 'min:0'],
            'settings.base_tariff.water_rate_per_m3' => ['required', 'numeric', 'min:0'],
            'settings.billing_period' => ['required', 'array'],
            'settings.billing_period.due_day' => ['required', 'integer', 'between:1,31'],
            'settings.billing_period.month' => ['required', 'integer', 'between:1,12'],
            'settings.billing_period.year' => ['required', 'integer', 'between:2020,2100'],
            'settings.late_fee' => ['required', 'numeric', 'min:0'],
            'settings.receipt_signatory' => ['required', 'array'],
            'settings.receipt_signatory.name' => ['required', 'string', 'max:120'],
            'settings.receipt_signatory.title' => ['required', 'string', 'max:120'],
            ...ReceiptLayout::rules(),
            'settings.payment_methods' => ['sometimes', 'array'],
            'settings.payment_methods.*' => ['boolean'],
            'settings.meter_drums' => ['sometimes', 'integer', 'between:3,8'],
        ]);

        if (isset($validated['settings']['payment_methods'])) {
            $methods = array_map('boolval', array_intersect_key($validated['settings']['payment_methods'], PaymentMethods::CATALOG));
            $merged = [...PaymentMethods::current(), ...$methods];
            if (! in_array(true, $merged, true)) {
                throw \Illuminate\Validation\ValidationException::withMessages([
                    'settings.payment_methods' => ['Debe dejar al menos un medio de pago activo.'],
                ]);
            }
            $validated['settings']['payment_methods'] = $merged;
        }

        if (isset($validated['settings']['receipt_layout'])) {
            // logo_path is owned by uploadReceiptLogo(); never trust it from
            // the form payload (it is read from disk when rendering PDFs).
            $validated['settings']['receipt_layout'] = [
                ...ReceiptLayout::merge($validated['settings']['receipt_layout']),
                'logo_path' => ReceiptLayout::current()['logo_path'],
            ];
        }

        DB::transaction(function () use ($request, $validated) {
            foreach ($validated['settings'] as $key => $value) {
                Setting::updateOrCreate(['key' => $key], ['value' => $value]);
            }

            $tariffInput = $validated['settings']['base_tariff'];
            $activeTariff = Tariff::query()->where('is_active', true)->latest('effective_from')->first();
            $tariffChanged = ! $activeTariff
                || (float) $activeTariff->admin_fee !== (float) $tariffInput['admin_fee']
                || (float) $activeTariff->water_rate_per_m3 !== (float) $tariffInput['water_rate_per_m3'];

            if ($tariffChanged) {
                Tariff::query()->where('is_active', true)->update([
                    'effective_until' => now()->subDay()->toDateString(),
                    'is_active' => false,
                ]);
                Tariff::create([
                    'admin_fee' => $tariffInput['admin_fee'],
                    'created_by' => $request->user()->id,
                    'effective_from' => now()->toDateString(),
                    'is_active' => true,
                    'water_rate_per_m3' => $tariffInput['water_rate_per_m3'],
                ]);
            }
        });

        $auditLogger->write($request->user(), 'settings.updated', 'Ajustes de periodo, tarifa y cargos actualizados.');
        RealtimeNotifier::updated(['settings', 'dashboard', 'receipts', 'field'], 'admin.settings.updated');

        return $this->index();
    }

    public function uploadReceiptLogo(Request $request, AuditLogger $auditLogger): JsonResponse
    {
        $validated = $request->validate([
            // PNG/JPG only: SVG can carry scripts and dompdf renders it poorly.
            'logo' => ['required', 'file', 'mimes:png,jpg,jpeg', 'max:1024', 'dimensions:min_width=32,min_height=32,max_width=2000,max_height=2000'],
        ]);

        $file = $validated['logo'];
        $extension = $file->getMimeType() === 'image/png' ? 'png' : 'jpg';
        // Content-addressed name: old files are never overwritten or deleted,
        // so receipts already printed with a previous logo keep rendering it.
        $path = ReceiptLayout::LOGO_DIR.'/receipt-logo-'.sha1_file($file->getRealPath()).'.'.$extension;
        Storage::disk('local')->putFileAs(ReceiptLayout::LOGO_DIR, $file, basename($path));

        $this->storeLogoPath($path);
        $auditLogger->write($request->user(), 'settings.receipt_logo.updated', 'Logo del recibo actualizado.');
        RealtimeNotifier::updated(['settings', 'receipts'], 'admin.settings.updated');

        return $this->index();
    }

    public function deleteReceiptLogo(Request $request, AuditLogger $auditLogger): JsonResponse
    {
        // Only unlinks the logo from the layout; the file stays for old receipts.
        $this->storeLogoPath(null);
        $auditLogger->write($request->user(), 'settings.receipt_logo.removed', 'Logo del recibo restablecido al genérico.');
        RealtimeNotifier::updated(['settings', 'receipts'], 'admin.settings.updated');

        return $this->index();
    }

    private function storeLogoPath(?string $path): void
    {
        Setting::updateOrCreate(
            ['key' => ReceiptLayout::SETTING_KEY],
            ['value' => [...ReceiptLayout::current(), 'logo_path' => $path]],
        );
    }

    public function storeFaq(Request $request): JsonResponse
    {
        $faq = Faq::create($request->validate([
            'answer' => ['required', 'string'],
            'category' => ['nullable', 'string', 'max:100'],
            'question' => ['required', 'string', 'max:255'],
            'sort_order' => ['nullable', 'integer', 'min:0'],
        ]));
        RealtimeNotifier::updated(['public-content'], 'admin.public_faq.created');

        return response()->json($faq, 201);
    }

    public function replaceFaqs(Request $request, AuditLogger $auditLogger): JsonResponse
    {
        $validated = $request->validate([
            'faqs' => ['present', 'array', 'max:30'],
            'faqs.*.answer' => ['required', 'string'],
            'faqs.*.category' => ['nullable', 'string', 'max:100'],
            'faqs.*.id' => ['nullable', 'integer', 'exists:faqs,id'],
            'faqs.*.question' => ['required', 'string', 'max:255'],
        ]);

        $faqs = DB::transaction(function () use ($validated) {
            $keptIds = [];

            foreach ($validated['faqs'] as $index => $input) {
                $faq = isset($input['id']) ? Faq::findOrFail($input['id']) : new Faq;
                $faq->fill([
                    'answer' => $input['answer'],
                    'category' => $input['category'] ?? 'General',
                    'is_active' => true,
                    'question' => $input['question'],
                    'sort_order' => $index + 1,
                ])->save();
                $keptIds[] = $faq->id;
            }

            Faq::query()->whereNotIn('id', $keptIds)->delete();

            return Faq::query()->where('is_active', true)->orderBy('sort_order')->get();
        });

        $auditLogger->write($request->user(), 'public.faqs.updated', 'Preguntas frecuentes públicas actualizadas.');
        RealtimeNotifier::updated(['public-content'], 'admin.public_faqs.updated');

        return response()->json(['data' => $faqs]);
    }
}
