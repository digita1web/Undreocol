<?php

namespace App\Http\Middleware;

use Illuminate\Auth\Middleware\Authenticate as Middleware;
use Illuminate\Http\Request;

class Authenticate extends Middleware
{
    /**
     * Este sistema no tiene pantalla de ingreso en el servidor (la app web ingresa por /api/auth/login):
     * nunca se redirige. Antes, una petición a /api sin «Accept: application/json» buscaba la ruta
     * «login», que no existe, y respondía 500 en vez de 401.
     */
    protected function redirectTo(Request $request): ?string
    {
        return null;
    }
}
