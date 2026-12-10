<?php

namespace App\Console\Commands;

use App\Services\LicenseOnlineService;
use Illuminate\Console\Command;

/**
 * «Sigo vivo» para el panel del proveedor (tiempo real). Lo ejecuta cada 10 minutos la tarea
 * programada «UndreoCol - Actualizaciones». No imprime nada si todo sale bien y nunca falla:
 * sin internet o sin activar en línea simplemente no hace nada.
 */
class LatidoCommand extends Command
{
    protected $signature = 'undreocol:latido';

    protected $description = 'Avisa al panel del proveedor que este PC está en línea (estado técnico y conteos)';

    public function handle(LicenseOnlineService $enLinea): int
    {
        if ($this->getOutput()->isVerbose()) {
            if ($enLinea->heartbeat()) {
                $this->line('Latido enviado.');
            } else {
                $motivo = $enLinea->heartbeatStatus()['error'] ?? null;
                $this->line('Latido no enviado'.($motivo ? ': '.$motivo : ' (sin activar en línea o sin servidor configurado).'));
            }
        } else {
            $enLinea->heartbeat();
        }

        return self::SUCCESS;
    }
}
