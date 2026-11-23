<?php

namespace App\Http\Middleware;

use App\Services\LicenseService;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Sin licencia vigente (vencida pasada la gracia, inválida o ausente) el
 * sistema queda en SOLO CONSULTA: se permite leer, imprimir lo existente y
 * renovar la licencia; se rechazan los registros nuevos con 402.
 * Las lecturas que un celular no logre enviar quedan guardadas en él y se
 * envían solas cuando se renueve (la cola nunca descarta por este error).
 */
class EnsureLicenseActive
{
    /** Escrituras permitidas aun en solo consulta (nombres de ruta relativos a /api). */
    private const PERMITIDAS = [
        'admin/license',                      // instalar la clave de renovación
        'admin/license/*',                    // activar en línea / actualizar
        'admin/actualizaciones',              // actualizar el programa (también sin licencia)
        'admin/actualizaciones/*',
        'admin/account',                      // datos y contraseña propios
        'admin/receipts/batch-print',         // imprimir facturas ya generadas
        'admin/receipts/batches',
        'admin/receipts/batches/*/pdf',
        'admin/reports',                      // generar informes (consulta)
        'petugas/meter-readings/photo',       // evidencia de lecturas ya registradas
    ];

    public function __construct(private readonly LicenseService $licencias) {}

    public function handle(Request $request, Closure $next): Response
    {
        if ($request->isMethodSafe() || ! $this->licencias->isRestricted()) {
            return $next($request);
        }
        $ruta = ltrim(preg_replace('#^api/#', '', $request->path()), '/');
        foreach (self::PERMITIDAS as $patron) {
            if (fnmatch($patron, $ruta)) {
                return $next($request);
            }
        }
        $estado = $this->licencias->status();

        return response()->json([
            'code' => 'LICENSE_INACTIVE',
            'message' => $estado['mensaje'],
            'licencia' => $estado,
        ], 402);
    }
}
