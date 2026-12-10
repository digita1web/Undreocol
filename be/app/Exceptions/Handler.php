<?php

namespace App\Exceptions;

use Illuminate\Foundation\Exceptions\Handler as ExceptionHandler;
use Illuminate\Http\JsonResponse;
use Illuminate\Validation\ValidationException;
use Throwable;

class Handler extends ExceptionHandler
{
    /**
     * The list of the inputs that are never flashed to the session on validation exceptions.
     *
     * @var array<int, string>
     */
    protected $dontFlash = [
        'current_password',
        'password',
        'password_confirmation',
    ];

    /**
     * Reglas del negocio que el usuario ve como mensaje (comprobante repetido, fuera de zona,
     * lectura rechazada): no son fallas del sistema y no se registran como ERROR. Así el
     * registro solo muestra lo que de verdad hay que revisar.
     *
     * @var array<int, class-string<Throwable>>
     */
    protected $dontReport = [
        BusinessRuleException::class,
        ReadingRejected::class,
        ReadingConflict::class,
    ];

    /**
     * Todo lo de /api/* se contesta en JSON aunque el cliente no mande «Accept: application/json».
     * Sin esto, una petición sin ingresar (por ejemplo un sondeo desde internet) recibía un 500 en HTML
     * (Laravel buscaba una ruta «login» que no existe) en vez de un 401.
     */
    protected function shouldReturnJson($request, Throwable $e): bool
    {
        return $request->is('api/*') || parent::shouldReturnJson($request, $e);
    }

    /**
     * Register the exception handling callbacks for the application.
     */
    public function register(): void
    {
        $this->renderable(function (BusinessRuleException $exception): JsonResponse {
            return response()->json([
                'code' => $exception->errorCode,
                'message' => $exception->getMessage(),
            ], 422);
        });

        $this->renderable(function (ValidationException $exception): JsonResponse {
            return response()->json([
                'code' => 'VALIDATION_ERROR',
                'errors' => $exception->errors(),
                'message' => 'Datos no válidos.',
            ], $exception->status);
        });

        $this->reportable(function (Throwable $e) {
            //
        });
    }
}
