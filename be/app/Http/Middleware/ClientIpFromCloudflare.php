<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * IP real del cliente cuando la petición llega por el túnel de Cloudflare (Camino B).
 *
 * `cloudflared` corre en el MISMO PC: para PHP, todas las peticiones de internet vienen de 127.0.0.1.
 * Sin esto, los límites de intentos (ingreso, emparejamiento, recuperar) serían UNO SOLO para todo
 * internet: diez intentos fallidos de cualquiera bloquearían a todos los lectores del acueducto.
 *
 * Seguridad: el encabezado CF-Connecting-IP solo se cree si la conexión viene del propio PC
 * (127.0.0.1 o ::1). Cloudflare lo reescribe siempre en su borde (el visitante no puede ponerlo);
 * un celular en el Wi‑Fi de la oficina llega con su IP real y su encabezado se IGNORA.
 * Debe ir antes que cualquier otro middleware que use la IP.
 */
class ClientIpFromCloudflare
{
    private const LOCALES = ['127.0.0.1', '::1'];

    public function handle(Request $request, Closure $next): Response
    {
        $remota = (string) $request->server('REMOTE_ADDR', '');
        $real = trim((string) $request->headers->get('CF-Connecting-IP', ''));

        if (in_array($remota, self::LOCALES, true) && $real !== '' && filter_var($real, FILTER_VALIDATE_IP) !== false) {
            $request->server->set('REMOTE_ADDR', $real);
        }

        return $next($request);
    }
}
