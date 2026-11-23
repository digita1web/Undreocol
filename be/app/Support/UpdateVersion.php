<?php

namespace App\Support;

/**
 * Versión de ESTE código. construir_paquete.sh escribe be/VERSION.json con la etiqueta
 * («2026.11.23-abc1234») y el «orden» (fecha del commit en segundos), que sirve para
 * comparar versiones sin ambigüedad. En desarrollo no existe: orden 0.
 */
class UpdateVersion
{
    /** @return array{version: string, orden: int} */
    public static function installed(): array
    {
        static $cache = null;
        if ($cache !== null) {
            return $cache;
        }
        $ruta = base_path('VERSION.json');
        $datos = is_file($ruta) ? json_decode((string) file_get_contents($ruta), true) : null;

        return $cache = [
            'version' => is_array($datos) && is_string($datos['version'] ?? null) ? $datos['version'] : 'desarrollo',
            'orden' => is_array($datos) ? (int) ($datos['orden'] ?? 0) : 0,
        ];
    }
}
