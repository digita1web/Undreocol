<?php

namespace App\Support;

use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

/**
 * Cliente HTTP para salir a internet (servidor de licencias, actualizaciones).
 *
 * El PHP oficial de Windows NO trae lista de certificados raíz: sin esto, toda conexión
 * HTTPS falla con «unable to get local issuer certificate». En Windows se usa el almacén
 * de certificados del propio Windows (CURLSSLOPT_NATIVE_CA), que se mantiene al día con
 * Windows Update. La verificación del certificado sigue activa siempre.
 */
class HttpSalida
{
    public static function cliente(int $segundos = 20): PendingRequest
    {
        $cliente = Http::timeout($segundos)->connectTimeout(min(10, $segundos))
            ->withUserAgent('UndreoCol/'.UpdateVersion::installed()['version']);
        $opciones = self::opcionesCurl();

        return $opciones ? $cliente->withOptions(['curl' => $opciones]) : $cliente;
    }

    /** @return array<int, int|string> */
    public static function opcionesCurl(): array
    {
        $ca = (string) config('licencia.certificados', '');
        if ($ca !== '' && is_file($ca)) {
            return [CURLOPT_CAINFO => $ca];
        }
        if (PHP_OS_FAMILY === 'Windows' && defined('CURLSSLOPT_NATIVE_CA')) {
            return [CURLOPT_SSL_OPTIONS => CURLSSLOPT_NATIVE_CA];
        }

        return [];
    }
}
