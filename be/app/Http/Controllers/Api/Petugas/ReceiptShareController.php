<?php

namespace App\Http\Controllers\Api\Petugas;

use App\Exceptions\BusinessRuleException;
use App\Http\Controllers\Controller;
use App\Models\ReceiptShare;
use App\Services\ReceiptShareService;
use App\Support\FieldCustomerPresenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class ReceiptShareController extends Controller
{
    public function __construct(private readonly ReceiptShareService $shares) {}

    /**
     * Constancia de un recibo enviado desde el celular del lector.
     * Idempotente por client_uuid: 201 la primera vez, 200 si ya estaba.
     */
    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'amount' => ['nullable', 'numeric', 'min:0', 'max:100000000'],
            'channel' => ['required', Rule::in(ReceiptShare::CHANNELS)],
            'client_uuid' => ['required', 'uuid'],
            'customer_id' => ['required', 'integer'],
            'period' => ['required', 'regex:/^\d{4}-(0[1-9]|1[0-2])$/'],
            'shared_at' => ['nullable', 'date'],
        ]);

        try {
            $result = $this->shares->record($request->user(), $data);
        } catch (BusinessRuleException $exception) {
            throw ValidationException::withMessages(['share' => $exception->getMessage()]);
        }

        return response()->json([
            'data' => FieldCustomerPresenter::make($result['share']->customer()->first()->fresh()),
            'status' => $result['created'] ? 'created' : 'duplicate',
        ], $result['created'] ? 201 : 200);
    }
}
