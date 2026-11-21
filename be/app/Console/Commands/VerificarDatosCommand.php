<?php

namespace App\Console\Commands;

use App\Models\Customer;
use App\Models\MeterReading;
use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/**
 * Resumen de lo que hay en la instalación. Sirve para comprobar una
 * restauración: se ejecuta antes de la copia y después de restaurar, y las
 * cifras deben ser idénticas.
 */
class VerificarDatosCommand extends Command
{
    protected $signature = 'undreocol:verificar {--json : Salida en JSON (una línea por dato)}';

    protected $description = 'Muestra cuántos datos y fotos hay, y si las fotos existen en el disco';

    public function handle(): int
    {
        $fotos = MeterReading::query()->whereNotNull('photo_path')->pluck('photo_path');
        $faltan = $fotos->filter(fn ($ruta) => ! Storage::disk('local')->exists($ruta))->count();

        $datos = [
            'usuarios' => User::count(),
            'suscriptores' => Customer::count(),
            'lecturas' => MeterReading::count(),
            'facturas' => DB::table('bills')->count(),
            'pagos' => DB::table('payments')->count(),
            'fotos_registradas' => $fotos->count(),
            'fotos_que_faltan_en_disco' => $faltan,
            'migraciones' => DB::table('migrations')->count(),
        ];

        foreach ($datos as $nombre => $valor) {
            $this->line($this->option('json') ? json_encode([$nombre => $valor]) : sprintf('%-28s %d', $nombre, $valor));
        }

        return $faltan === 0 ? self::SUCCESS : self::FAILURE;
    }
}
