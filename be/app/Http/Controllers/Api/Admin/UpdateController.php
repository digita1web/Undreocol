<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Services\AuditLogger;
use App\Services\UpdateService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/** Ajustes → Actualizaciones. */
class UpdateController extends Controller
{
    public function __construct(private readonly UpdateService $actualizaciones) {}

    public function show(): JsonResponse
    {
        return response()->json(['data' => $this->actualizaciones->check()]);
    }

    public function search(): JsonResponse
    {
        return response()->json(['data' => $this->actualizaciones->check(true)]);
    }

    public function apply(Request $request, AuditLogger $auditLogger): JsonResponse
    {
        try {
            $estado = $this->actualizaciones->request();
        } catch (\RuntimeException $error) {
            throw ValidationException::withMessages(['actualizacion' => [$error->getMessage()]]);
        }
        $auditLogger->write($request->user(), 'update.requested', "Actualización a la versión {$estado['disponible']['version']} pedida.");

        return response()->json(['data' => $estado]);
    }

    /** «Descargar versión nueva»: un pedazo por llamada; la pantalla repite hasta completar. */
    public function download(Request $request, AuditLogger $auditLogger): JsonResponse
    {
        try {
            $estado = $this->actualizaciones->downloadStep();
        } catch (\RuntimeException $error) {
            throw ValidationException::withMessages(['actualizacion' => [$error->getMessage()]]);
        }
        if ($estado['descarga']['lista'] ?? false) {
            $auditLogger->write($request->user(), 'update.downloaded', "Versión {$estado['disponible']['version']} descargada y verificada.");
        }

        return response()->json(['data' => $estado]);
    }

    public function update(Request $request, AuditLogger $auditLogger): JsonResponse
    {
        $validated = $request->validate(['automatica' => ['required', 'boolean']]);
        $estado = $this->actualizaciones->setAutomatic((bool) $validated['automatica']);
        $auditLogger->write($request->user(), 'update.settings', 'Actualización automática de noche: '.($estado['automatica'] ? 'activada' : 'desactivada').'.');

        return response()->json(['data' => $estado]);
    }
}
