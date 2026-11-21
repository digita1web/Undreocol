<?php

namespace Tests\Feature;

use App\Models\MeterReading;
use Database\Seeders\PamsimasCoreSeeder;
use Database\Seeders\PamsimasSeeder;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** Comandos que usan las copias de seguridad de la instalación en Windows. */
class RespaldoCommandsTest extends TestCase
{
    // Sin la transacción de RefreshDatabase: VACUUM no puede correr dentro de una.
    use DatabaseMigrations;

    private string $carpeta;

    protected function setUp(): void
    {
        parent::setUp();
        $this->carpeta = sys_get_temp_dir().'/undreocol-respaldo-'.bin2hex(random_bytes(4));
        mkdir($this->carpeta);
    }

    protected function tearDown(): void
    {
        array_map('unlink', glob($this->carpeta.'/*') ?: []);
        @rmdir($this->carpeta);
        parent::tearDown();
    }

    public function test_la_copia_es_una_base_completa_y_sana(): void
    {
        $this->seed(PamsimasCoreSeeder::class);
        $destino = $this->carpeta.'/database.sqlite';

        $this->artisan('undreocol:respaldo', ['destino' => $destino])->assertSuccessful();

        $copia = new \PDO('sqlite:'.$destino);
        $this->assertSame('ok', $copia->query('PRAGMA integrity_check')->fetchColumn());
        $this->assertSame('admin', $copia->query("select username from users where role = 'admin'")->fetchColumn());
        $this->assertGreaterThan(20, (int) $copia->query("select count(*) from sqlite_master where type = 'table'")->fetchColumn());
    }

    public function test_reemplaza_una_copia_anterior_en_vez_de_fallar(): void
    {
        $destino = $this->carpeta.'/database.sqlite';
        file_put_contents($destino, 'basura');

        $this->artisan('undreocol:respaldo', ['destino' => $destino])->assertSuccessful();

        $this->assertNotSame('basura', file_get_contents($destino));
    }

    public function test_falla_si_la_carpeta_de_destino_no_existe(): void
    {
        $this->artisan('undreocol:respaldo', ['destino' => $this->carpeta.'/no-existe/db.sqlite'])->assertFailed();
    }

    public function test_verificar_avisa_de_fotos_que_faltan_en_disco(): void
    {
        Storage::fake('local');
        $this->seed(PamsimasSeeder::class);

        $lectura = MeterReading::query()->firstOrFail();
        $lectura->forceFill(['photo_path' => 'meter-photos/2026/11/prueba.jpg'])->save();

        $this->artisan('undreocol:verificar')->assertFailed();

        Storage::disk('local')->put('meter-photos/2026/11/prueba.jpg', 'jpg');

        $this->artisan('undreocol:verificar')->assertSuccessful();
    }
}
