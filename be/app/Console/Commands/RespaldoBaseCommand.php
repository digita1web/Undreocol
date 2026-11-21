<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Copia CONSISTENTE de la base SQLite para las copias de seguridad.
 *
 * Nunca se copia el archivo .sqlite abierto: si alguien está guardando una
 * lectura en ese instante, la copia saldría dañada. VACUUM INTO crea una base
 * nueva y completa dentro de una transacción de lectura, aunque la app siga
 * funcionando. Después se revisa la copia con integrity_check.
 */
class RespaldoBaseCommand extends Command
{
    protected $signature = 'undreocol:respaldo {destino : Archivo .sqlite nuevo donde dejar la copia}';

    protected $description = 'Crea una copia consistente de la base de datos (VACUUM INTO) y verifica su integridad';

    public function handle(): int
    {
        $destino = (string) $this->argument('destino');
        $conexion = DB::connection();

        if ($conexion->getDriverName() !== 'sqlite') {
            $this->error('Este comando solo funciona con SQLite.');

            return self::FAILURE;
        }

        if (! is_dir(dirname($destino))) {
            $this->error('La carpeta de destino no existe: '.dirname($destino));

            return self::FAILURE;
        }

        // VACUUM INTO exige que el archivo no exista.
        if (file_exists($destino) && ! @unlink($destino)) {
            $this->error('No se pudo reemplazar el archivo de destino.');

            return self::FAILURE;
        }

        // El nombre va entre comillas simples dentro de SQL: se escapan.
        $conexion->getPdo()->exec("VACUUM INTO '".str_replace("'", "''", $destino)."'");

        $copia = new \PDO('sqlite:'.$destino);
        $estado = (string) $copia->query('PRAGMA integrity_check')->fetchColumn();
        $copia = null;

        if ($estado !== 'ok') {
            @unlink($destino);
            $this->error("La copia salió dañada (integrity_check: {$estado}). Se descartó.");

            return self::FAILURE;
        }

        $this->info('Copia de la base lista: '.$destino.' ('.number_format((int) filesize($destino)).' bytes)');

        return self::SUCCESS;
    }
}
