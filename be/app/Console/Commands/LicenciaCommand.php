<?php

namespace App\Console\Commands;

use App\Services\LicenseService;
use Illuminate\Console\Command;

/** Muestra o instala la licencia (lo usa el instalador de Windows y el soporte). */
class LicenciaCommand extends Command
{
    protected $signature = 'undreocol:licencia {clave? : Clave de licencia a instalar}';

    protected $description = 'Muestra el estado de la licencia o instala una clave nueva';

    public function handle(LicenseService $licencias): int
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
        $estado = $licencias->status();
        $this->line("estado      {$estado['estado']}");
        $this->line('acueducto   '.($estado['acueducto'] ?? '-'));
        $this->line('vence       '.($estado['vence'] ?? '-'));
        $this->line($estado['mensaje']);

        return in_array($estado['estado'], ['sin_licencia', 'invalida'], true) ? self::FAILURE : self::SUCCESS;
    }
}
