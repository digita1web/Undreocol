<?php

namespace App\Http\Middleware;

use App\Services\LicenseOnlineService;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Symfony\Component\HttpFoundation\Response;

/**
 * Mientras el sistema se USA (una persona ingresada hace peticiones a la API), avisa al panel del proveedor que este
 * PC está en línea, como mucho una vez cada 4 minutos. Se hace DESPUÉS de enviar la respuesta (`terminate`), así que
 * quien usa el sistema no espera nada; y con un tiempo máximo corto (5 s). Si falla (sin internet…), no lo reintenta
 * hasta 10 minutos después, para no ocupar los pocos procesos de PHP de un PC de 4 GB. La tarea programada de cada
 * 10 minutos sigue haciendo lo mismo cuando nadie usa el sistema.
 */
class LatidoAlUsar
{
    public function handle(Request $request, Closure $next): Response
    {
        return $next($request);
    }

    public function terminate(Request $request, Response $response): void
    {
        try {
            if (! config('licencia.latido_al_usar') || ! $request->user('sanctum') || $request->is('api/health')) {
                return;
            }
            if (app()->runningUnitTests() && ! config('licencia.latido_en_pruebas')) {
                return;
            }
            $enLinea = app(LicenseOnlineService::class);
            if (! $enLinea->configured()) {
                return;
            }
            // «add» es atómico: si dos peticiones llegan a la vez, solo una envía el aviso.
            if (! Cache::add('licencia.latido-uso', 1, (int) config('licencia.latido_uso_segundos', 240))) {
                return;
            }
            if (! $enLinea->heartbeat(5)) {
                Cache::put('licencia.latido-uso', 1, 600);   // falló: espera 10 minutos antes de volver a intentar
            }
        } catch (\Throwable) {
            // avisar al panel nunca debe afectar a quien usa el sistema
        }
    }
}
