<?php

namespace App\Console\Commands;

use App\Services\LicenseOnlineService;
use Illuminate\Console\Command;

/**
 * Activa este PC con el correo y la contraseña del acueducto (servidor en línea).
 * La contraseña se lee de UNDREOCOL_CONTRASENA (instalador) o se pide oculta.
 */
class ActivarCommand extends Command
{
    protected $signature = 'undreocol:activar {correo : Correo de la cuenta del acueducto}';

    protected $description = 'Activa la licencia de este PC con el correo y la contraseña del acueducto';

    public function handle(LicenseOnlineService $enLinea): int
    {
        $contrasena = (string) (getenv('UNDREOCOL_CONTRASENA') ?: '');
        if ($contrasena === '') {
            $contrasena = (string) $this->secret('Contraseña');
        }
        try {
            $estado = $enLinea->activate((string) $this->argument('correo'), $contrasena);
        } catch (\RuntimeException|\InvalidArgumentException $error) {
            $this->error($error->getMessage());

            return self::FAILURE;
        }
        $this->info("Activado: {$estado['acueducto']} (vence {$estado['vence']}).");

        return self::SUCCESS;
    }
}
