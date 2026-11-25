<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Services\ConsentService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class CustomerConsentController extends Controller
{
    public function __construct(private readonly ConsentService $consents) {}

    /** Retirar la autorización: borra celular y correo del suscriptor. */
    public function destroy(Request $request, Customer $customer): JsonResponse
    {
        $this->consents->revoke($customer, $request->user());

        return response()->json(['message' => 'Autorización retirada. El celular y el correo fueron borrados.']);
    }
}
