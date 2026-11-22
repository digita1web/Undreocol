<?php

namespace App\Console\Commands;

use App\Services\LicenseOnlineService;
use App\Services\LicenseService;
use Illuminate\Console\Command;

/** Muestra, instala o renueva la licencia (lo usan el instalador, la copia diaria y el soporte). */
class LicenciaCommand extends Command
{
    protected $signature = 'undreocol:licencia
        {clave? : Clave de licencia a instalar}
        {--renovar : Pedir la licencia vigente al servidor en línea}';

    protected $description = 'Muestra el estado de la licencia, instala una clave nueva o la renueva en línea';

    public function handle(LicenseService $licencias, LicenseOnlineService $enLinea): int
    {
        $clave = $this->argument('clave');
        if ($clave) {
            try {
                $licencias->install((string) $clave);
            } catch (\InvalidArgumentException $error) {
                $this->error($error->getMessage());

                return self::FAILURE;
            }
        }
        if ($this->option('renovar')) {
            try {
                $enLinea->renew();
                $this->info('Licencia actualizada desde el servidor.');
            } catch (\RuntimeException|\InvalidArgumentException $error) {
                // Sin internet no es una falla: se sigue con la licencia que ya hay.
                $this->warn($error->getMessage());
            }
        }
        $this->mostrar($licencias->status());

        return in_array($licencias->status()['estado'], ['sin_licencia', 'invalida', 'otro_equipo'], true) ? self::FAILURE : self::SUCCESS;
    }

    private function mostrar(array $estado): void
    {
        $this->line("estado      {$estado['estado']}");
        $this->line('acueducto   '.($estado['acueducto'] ?? '-'));
        $this->line('cuenta      '.($estado['cuenta'] ?? '-'));
        $this->line('vence       '.($estado['vence'] ?? '-'));
        $this->line($estado['mensaje']);
    }
}
