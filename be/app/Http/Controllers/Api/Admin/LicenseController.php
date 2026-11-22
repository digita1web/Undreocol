<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Services\AuditLogger;
use App\Services\LicenseOnlineService;
use App\Services\LicenseService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

class LicenseController extends Controller
{
    public function __construct(
        private readonly LicenseService $licencias,
        private readonly LicenseOnlineService $enLinea,
    ) {}

    public function show(): JsonResponse
    {
        $this->enLinea->renewIfDue();

        return response()->json(['data' => $this->licencias->status()]);
    }

    /** Activa este PC con el correo y la contraseña que entregó el proveedor. */
    public function activate(Request $request, AuditLogger $auditLogger): JsonResponse
    {
        $validated = $request->validate([
            'correo' => ['required', 'email', 'max:190'],
            'contrasena' => ['required', 'string', 'max:200'],
        ]);
        try {
            $estado = $this->enLinea->activate($validated['correo'], $validated['contrasena']);
        } catch (\RuntimeException|\InvalidArgumentException $error) {
            throw ValidationException::withMessages(['correo' => [$error->getMessage()]]);
        }
        $auditLogger->write($request->user(), 'license.activated', "PC activado en línea con {$validated['correo']} (vence {$estado['vence']}).");

        return response()->json(['data' => $estado]);
    }

    /** Pide ya la licencia vigente al servidor (botón «Actualizar licencia ahora»). */
    public function renew(): JsonResponse
    {
        try {
            $estado = $this->enLinea->renew();
        } catch (\RuntimeException|\InvalidArgumentException $error) {
            throw ValidationException::withMessages(['licencia' => [$error->getMessage()]]);
        }

        return response()->json(['data' => $estado]);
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
