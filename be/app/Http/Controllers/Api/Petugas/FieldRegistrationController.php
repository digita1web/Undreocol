<?php

namespace App\Http\Controllers\Api\Petugas;

use App\Exceptions\BusinessRuleException;
use App\Http\Controllers\Controller;
use App\Models\CustomerConsent;
use App\Services\FieldRegistrationService;
use App\Support\FieldCustomerPresenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class FieldRegistrationController extends Controller
{
    public function __construct(private readonly FieldRegistrationService $registros) {}

    /** Suscriptor nuevo desde campo (con medidor, autorización y, opcional, primera lectura). */
    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'client_uuid' => ['required', 'uuid'],
            'consent_uuid' => ['required', 'uuid', 'different:client_uuid'],
            'reading_uuid' => ['nullable', 'uuid'],
            'name' => ['required', 'string', 'min:3', 'max:255'],
            'document_number' => ['required', 'string', 'max:20'],
            'phone' => ['required', 'string', 'max:20'],
            'email' => ['nullable', 'email:rfc', 'max:120'],
            'rt_id' => ['required_without:new_manzana', 'nullable', 'integer'],
            'new_manzana' => ['required_without:rt_id', 'nullable', 'string', 'max:60'],
            'new_barrio' => ['required_with:new_manzana', 'nullable', 'string', 'max:80'],
            'new_zona_id' => ['nullable', 'integer'],
            'lote' => ['nullable', 'string', 'max:30'],
            'meter_serial' => ['required', 'string', 'max:20'],
            'meter_manufactured_on' => ['nullable', 'date', 'before_or_equal:today'],
            'consent_method' => ['required', Rule::in(['signature', 'verbal'])],
            'witness_name' => ['nullable', 'string', 'max:120'],
            'text_version' => ['required', Rule::in(CustomerConsent::TEXT_VERSIONS)],
            'accepted_at' => ['nullable', 'date'],
            'signature' => ['nullable', 'file', 'mimes:png', 'max:300', 'dimensions:min_width=100,min_height=50,max_width=2000,max_height=1200'],
            'current_meter' => ['nullable', 'integer', 'min:0', 'max:99999999'],
            'period_month' => ['required_with:current_meter', 'integer', 'between:1,12'],
            'period_year' => ['required_with:current_meter', 'integer', 'min:2020'],
            'recorded_at' => ['nullable', 'date'],
            'ocr_value' => ['nullable', 'integer', 'min:0', 'max:99999999'],
            'ocr_confidence' => ['nullable', 'integer', 'between:0,100'],
            'photo' => ['nullable', 'file', 'mimes:jpg,jpeg,png,webp', 'max:3072', 'dimensions:min_width=320,min_height=240,max_width=4000,max_height=4000'],
        ]);
        if (\App\Services\ConsentService::normalizePhone($data['phone']) === null) {
            throw ValidationException::withMessages(['phone' => 'El celular debe tener 10 dígitos y empezar por 3.']);
        }
        try {
            $result = $this->registros->register($request->user(), $data, $request->file('signature'), $request->file('photo'));
        } catch (BusinessRuleException $error) {
            throw ValidationException::withMessages(['registro' => $error->getMessage()]);
        }

        return response()->json([
            'data' => FieldCustomerPresenter::make($result['customer']->fresh()),
            'reading' => $result['reading'],
            'status' => $result['created'] ? 'created' : 'duplicate',
        ], $result['created'] ? 201 : 200);
    }

    /** Asignar (o reemplazar) la serie del medidor de un suscriptor existente. */
    public function assignMeter(Request $request): JsonResponse
    {
        $data = $request->validate([
            'customer_id' => ['required', 'integer'],
            'meter_serial' => ['required', 'string', 'max:20'],
            'meter_manufactured_on' => ['nullable', 'date', 'before_or_equal:today'],
            'replace' => ['nullable', 'boolean'],
        ]);
        try {
            $result = $this->registros->assignMeter($request->user(), $data);
        } catch (BusinessRuleException $error) {
            throw ValidationException::withMessages(['medidor' => $error->getMessage()]);
        }

        return response()->json(['data' => FieldCustomerPresenter::make($result['customer']->fresh()), 'status' => $result['changed'] ? 'assigned' : 'duplicate']);
    }
}
