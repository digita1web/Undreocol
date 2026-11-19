<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureRole
{
    public function handle(Request $request, Closure $next, string ...$roles): Response
    {
        if (! $request->user() || $request->user()->status !== 'aktif' || ! in_array($request->user()->role, $roles, true)) {
            return new JsonResponse([
                'code' => 'FORBIDDEN',
                'message' => 'No tiene acceso a esta función.',
            ], 403);
        }

        return $next($request);
    }
}
