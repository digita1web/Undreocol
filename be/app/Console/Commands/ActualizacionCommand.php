<?php

namespace App\Console\Commands;

use App\Services\UpdateService;
use Illuminate\Console\Command;

/**
 * Actualizaciones automáticas. Lo usa scripts\actualizar-en-linea.ps1 (tarea de Windows):
 *   --preparar             si toca actualizar, descarga y verifica: imprime ARCHIVO=… y VERSION=…
 *   --terminar=ok|error    guarda el resultado (con --mensaje y --intentada)
 *   --buscar               revisa ya si hay versión nueva
 *   --pedir                igual que «Actualizar ahora» en Ajustes (soporte técnico)
 */
class ActualizacionCommand extends Command
{
    protected $signature = 'undreocol:actualizacion
        {--buscar : Revisar ya si hay una versión nueva}
        {--pedir : Pedir la actualización (como «Actualizar ahora»)}
        {--preparar : Descargar y verificar si toca actualizar}
        {--terminar= : Resultado de la actualización (ok o error)}
        {--mensaje= : Detalle del resultado}
        {--intentada= : Versión que se intentó instalar}';

    protected $description = 'Busca, prepara o registra las actualizaciones automáticas de UndreoCol';

    public function handle(UpdateService $actualizaciones): int
    {
        if ($resultado = $this->option('terminar')) {
            $actualizaciones->finish((string) $resultado, (string) ($this->option('mensaje') ?? ''), $this->option('intentada'));
            $this->line('resultado guardado');

            return self::SUCCESS;
        }
        if ($this->option('pedir')) {
            try {
                $estado = $actualizaciones->request();
            } catch (\RuntimeException $error) {
                $this->error($error->getMessage());

                return self::FAILURE;
            }
            $this->info("Actualización a la versión {$estado['disponible']['version']} pedida: la tarea de Windows la hará en los próximos minutos.");

            return self::SUCCESS;
        }
        if ($this->option('preparar')) {
            try {
                $listo = $actualizaciones->prepare();
            } catch (\Throwable $error) {
                $this->error($error->getMessage());

                return self::FAILURE;
            }
            $this->line($listo ? "ARCHIVO={$listo['archivo']}\nVERSION={$listo['version']}" : 'NADA');

            return self::SUCCESS;
        }
        $estado = $actualizaciones->check((bool) $this->option('buscar'));
        $this->line('instalada   '.$estado['instalada']);
        $this->line('disponible  '.($estado['disponible']['version'] ?? '-'));
        $this->line('automatica  '.($estado['automatica'] ? 'sí (de noche)' : 'no'));
        if ($estado['error']) {
            $this->warn($estado['error']);
        }

        return self::SUCCESS;
    }
}
