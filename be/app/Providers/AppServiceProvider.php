<?php

namespace App\Providers;

use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Http\Request;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        // Límites de intentos con contador PROPIO por acción. Con «throttle:N,M» Laravel usa un solo
        // contador por IP para todas las rutas: 5 ingresos fallidos bloqueaban 15 minutos
        // «¿Olvidó su contraseña?», justo cuando el administrador la necesita (auditoría 2026-12-08).
        RateLimiter::for('ingreso', fn (Request $request) => [
            // Por usuario y equipo: quien se equivoca no bloquea a los demás de la oficina.
            Limit::perMinute(10)->by('ingreso|'.mb_strtolower(trim((string) $request->input('login'))).'|'.$request->ip()),
            // Tope por equipo, para quien prueba muchos usuarios distintos.
            Limit::perMinute(30)->by('ingreso-equipo|'.$request->ip()),
        ]);
        RateLimiter::for('recuperar', fn (Request $request) => Limit::perMinutes(15, 5)->by('recuperar|'.$request->ip()));
        // Códigos de 100 bits: el límite solo frena a quien intenta adivinar sin parar.
        RateLimiter::for('emparejar', fn (Request $request) => Limit::perMinutes(10, 10)->by('emparejar|'.$request->ip()));
        RateLimiter::for('cuenta', fn (Request $request) => Limit::perMinute(10)->by('cuenta|'.($request->user()?->id ?? $request->ip())));
        RateLimiter::for('licencia', fn (Request $request) => Limit::perMinute(10)->by('licencia|'.($request->user()?->id ?? $request->ip())));
        RateLimiter::for('actualizaciones', fn (Request $request) => Limit::perMinute(10)->by('actualizaciones|'.($request->user()?->id ?? $request->ip())));

        //
    }
}
