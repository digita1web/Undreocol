<?php

namespace App\Console\Commands;

use App\Services\LicenseOnlineService;
use Illuminate\Console\Command;

/**
 * Acceso por datos móviles (túnel de Cloudflare). Lo usa tunel.ps1 / actualizar-en-linea.ps1:
 *
 *   undreocol:tunel --servicio=si|no     → imprime ACCION=instalar|quitar|nada (y URL/ID/TOKEN si instalar)
 *   undreocol:tunel --aplicado=<id>      → anota que el servicio ya quedó con ese túnel ('' = quitado)
 *
 * El token sale SOLO por esta salida, hacia PowerShell (que no lo escribe en ningún registro).
 */
class TunelCommand extends Command
{
    protected $signature = 'undreocol:tunel {--servicio=no : si/no: ya existe el servicio de Windows} {--aplicado= : id del túnel que quedó instalado (vacío = quitado)}';

    protected $description = 'Qué debe hacer este PC con el túnel de Cloudflare que le asignó el servidor de licencias';

    public function handle(LicenseOnlineService $enLinea): int
    {
        if ($this->input->hasParameterOption('--aplicado')) {
            $id = (string) $this->option('aplicado');
            if ($id !== '' && ! preg_match('/^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i', $id)) {
                $this->error('Identificador de túnel inválido.');

                return self::FAILURE;
            }
            $enLinea->marcarTunelAplicado($id);

            return self::SUCCESS;
        }
        $plan = $enLinea->tunelPlan($this->option('servicio') === 'si');
        $this->line('ACCION='.$plan['accion']);
        foreach (['url' => 'URL', 'id' => 'ID', 'token' => 'TOKEN'] as $clave => $etiqueta) {
            if (isset($plan[$clave])) {
                $this->line($etiqueta.'='.$plan[$clave]);
            }
        }

        return self::SUCCESS;
    }
}
