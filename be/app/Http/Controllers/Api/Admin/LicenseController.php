<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Services\AuditLogger;
use App\Services\LicenseService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

class LicenseController extends Controller
{
    public function __construct(private readonly LicenseService $licencias) {}

    public function show(): JsonResponse
    {
        return response()->json(['data' => $this->licencias->status()]);
    }

    public function update(Request $request, AuditLogger $auditLogger): JsonResponse
    {
        $validated = $request->validate(['clave' => ['required', 'string', 'max:2000']]);
        try {
            $estado = $this->licencias->install($validated['clave']);
        } catch (\InvalidArgumentException $error) {
            throw ValidationException::withMessages(['clave' => [$error->getMessage()]]);
        }
        $auditLogger->write($request->user(), 'license.updated', "Licencia instalada (vence {$estado['vence']}).");

        return response()->json(['data' => $estado]);
    }
}
