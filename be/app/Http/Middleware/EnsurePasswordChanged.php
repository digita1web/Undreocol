<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Blocks every protected API call until a temporary/default password is
 * replaced. 423 (not 403): the frontend treats 403 as "wrong role" and logs
 * the user out, while 423 sends them to the change-password screen.
 */
class EnsurePasswordChanged
{
    public function handle(Request $request, Closure $next): Response
    {
        if ($request->user()?->must_change_password) {
            return response()->json([
                'code' => 'PASSWORD_CHANGE_REQUIRED',
                'message' => 'Debe cambiar su contraseña antes de continuar.',
            ], 423);
        }

        return $next($request);
    }
}
