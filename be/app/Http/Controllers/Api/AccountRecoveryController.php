<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\LicenseOnlineService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/**
 * «¿Olvidó su contraseña?» de la pantalla de entrada (administrador del acueducto).
 * Se recupera con el correo de la cuenta y una contraseña nueva que genera el proveedor
 * en el panel de licencias; el servidor de licencias es quien la verifica.
 */
class AccountRecoveryController extends Controller
{
    public function recover(Request $request, LicenseOnlineService $enLinea, AuditLogger $auditLogger): JsonResponse
    {
        $validated = $request->validate([
            'correo' => ['required', 'email', 'max:190'],
            'contrasena' => ['required', 'string', 'max:200'],
        ]);
        if (! $enLinea->configured()) {
            throw ValidationException::withMessages(['correo' => ['Este sistema no está conectado al servidor de licencias. Comuníquese con Mateo Castro.']]);
        }
        try {
            $enLinea->recoverAdmin($validated['correo'], $validated['contrasena']);
        } catch (\RuntimeException|\InvalidArgumentException $error) {
            throw ValidationException::withMessages(['correo' => [$error->getMessage()]]);
        }
        $admin = User::query()->where('role', 'admin')->where('email', mb_strtolower(trim($validated['correo'])))->first();
        $auditLogger->write($admin, 'auth.recovered', 'Contraseña del administrador recuperada con la cuenta del acueducto.');

        return response()->json(['message' => 'Listo. Entre con ese correo y esa contraseña; el sistema le pedirá crear una propia.']);
    }
}
