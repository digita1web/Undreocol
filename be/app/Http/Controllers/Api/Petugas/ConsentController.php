<?php

namespace App\Http\Controllers\Api\Petugas;

use App\Exceptions\BusinessRuleException;
use App\Http\Controllers\Controller;
use App\Models\CustomerConsent;
use App\Services\ConsentService;
use App\Support\FieldCustomerPresenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class ConsentController extends Controller
{
    public function __construct(private readonly ConsentService $consents) {}

    /**
     * Autorización de datos tomada en campo. Un solo envío lleva todo (datos y
     * firma), así que o queda completa o no queda. Idempotente por client_uuid:
     * 201 la primera vez, 200 si ya estaba (el celular la saca de su cola).
     */
    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'accepted_at' => ['nullable', 'date'],
            'client_uuid' => ['required', 'uuid'],
            'customer_id' => ['required', 'integer'],
            'email' => ['nullable', 'email:rfc', 'max:120'],
            'method' => ['required', Rule::in(['signature', 'verbal'])],
            'phone' => ['nullable', 'string', 'max:20'],
            'signature' => ['nullable', 'file', 'mimes:png', 'max:300', 'dimensions:min_width=100,min_height=50,max_width=2000,max_height=1200'],
            'text_version' => ['required', Rule::in(CustomerConsent::TEXT_VERSIONS)],
            'witness_name' => ['nullable', 'string', 'max:120'],
        ]);

        if (! empty($data['phone']) && ConsentService::normalizePhone($data['phone']) === null) {
            throw ValidationException::withMessages(['phone' => 'El celular debe tener 10 dígitos y empezar por 3.']);
        }

        try {
            $result = $this->consents->record($request->user(), $data, $request->file('signature'));
        } catch (BusinessRuleException $exception) {
            throw ValidationException::withMessages(['consent' => $exception->getMessage()]);
        }

        return response()->json([
            'data' => FieldCustomerPresenter::make($result['consent']->customer()->first()->fresh()),
            'status' => $result['created'] ? 'created' : 'duplicate',
        ], $result['created'] ? 201 : 200);
    }
}
