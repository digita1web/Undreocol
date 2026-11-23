<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\UpdateService;
use App\Support\HttpSalida;
use App\Support\UpdateVersion;
use Database\Seeders\PamsimasSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Actualizaciones automáticas: solo se instala lo firmado por el proveedor y con huella correcta. */
class UpdateTest extends TestCase
{
    use RefreshDatabase;

    private string $secreta;

    private string $zip = 'contenido del paquete de prueba';

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PamsimasSeeder::class);
        $par = sodium_crypto_sign_keypair();
        $this->secreta = sodium_crypto_sign_secretkey($par);
        config([
            'licencia.claves_publicas' => [$this->b64u(sodium_crypto_sign_publickey($par))],
            'actualizaciones.origen' => 'https://descargas.prueba',
        ]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function b64u(string $b): string
    {
        return rtrim(strtr(base64_encode($b), '+/', '-_'), '=');
    }

    private function manifiesto(array $cambios = [], ?string $secreta = null, string $prefijo = UpdateService::PREFIJO): string
    {
        $d = ['v' => 1, 'version' => '2099.01.01-abc1234', 'orden' => 4102444800, 'archivo' => 'UndreoCol-Actualizacion.zip',
            'sha256' => hash('sha256', $this->zip), 'tamano' => strlen($this->zip), 'fecha' => '2099-01-01', 'notas' => 'Mejoras.', ...$cambios];
        $cuerpo = $prefijo.'.'.$this->b64u(json_encode($d));

        return $cuerpo.'.'.$this->b64u(sodium_crypto_sign_detached($cuerpo, $secreta ?? $this->secreta));
    }

    private function servidor(string $manifiesto, ?string $zip = null): void
    {
        Http::fake([
            'descargas.prueba/UndreoCol-Actualizacion.json' => Http::response($manifiesto),
            'descargas.prueba/UndreoCol-Actualizacion.zip' => Http::response($zip ?? $this->zip),
        ]);
    }

    public function test_a_signed_newer_version_is_offered_to_the_admin(): void
    {
        $this->servidor($this->manifiesto());
        Sanctum::actingAs(User::query()->where('role', 'admin')->firstOrFail());
        $this->getJson('/api/admin/actualizaciones')->assertOk()
            ->assertJsonPath('data.disponible.version', '2099.01.01-abc1234')
            ->assertJsonPath('data.disponible.notas', 'Mejoras.')
            ->assertJsonPath('data.instalada', UpdateVersion::installed()['version']);
    }

    public function test_forged_or_reused_signatures_are_rejected(): void
    {
        $servicio = app(UpdateService::class);
        $this->servidor($this->manifiesto([], sodium_crypto_sign_secretkey(sodium_crypto_sign_keypair())));
        $estado = $servicio->check(true);
        $this->assertNull($estado['disponible']);
        $this->assertStringContainsString('firma', $estado['error']);

        // Una LICENCIA firmada con la llave buena no sirve como manifiesto (otro prefijo).
        $this->servidor($this->manifiesto([], null, 'UNDREOCOL1'));
        $this->assertNull($servicio->check(true)['disponible']);

        // Manifiesto alterado después de firmar.
        [$p, , $f] = explode('.', $this->manifiesto());
        $this->servidor($p.'.'.$this->b64u(json_encode(['v' => 1, 'version' => 'x', 'orden' => 5000000000, 'archivo' => 'malo.zip', 'sha256' => str_repeat('0', 64), 'tamano' => 10])).'.'.$f);
        $this->assertNull($servicio->check(true)['disponible']);
    }

    public function test_an_older_or_equal_version_is_never_offered(): void
    {
        $this->servidor($this->manifiesto(['orden' => 0, 'version' => 'vieja']));
        $this->assertNull(app(UpdateService::class)->check(true)['disponible']);
    }

    public function test_checks_are_throttled_and_offline_is_harmless(): void
    {
        $servicio = app(UpdateService::class);
        $this->servidor($this->manifiesto());
        $servicio->check();
        $servicio->check();
        Http::assertSentCount(1);   // la segunda vez no sale a internet (cada 6 horas)

        Http::fake(fn () => throw new ConnectionException('sin red'));
        $estado = $servicio->check(true);
        $this->assertSame('Sin conexión con el servidor de actualizaciones.', $estado['error']);
        $this->assertSame('2099.01.01-abc1234', $estado['disponible']['version']);   // se recuerda lo último visto
    }

    public function test_nothing_happens_until_the_admin_asks_or_automatic_night_mode(): void
    {
        $servicio = app(UpdateService::class);
        $this->servidor($this->manifiesto());
        Carbon::setTestNow(Carbon::parse('2026-11-23 15:00', 'America/Bogota'));
        $this->assertNull($servicio->prepare());                       // de día y sin pedirlo: nada

        $servicio->setAutomatic(true);
        $this->assertNull($servicio->prepare());                       // automática, pero de día: nada
        Carbon::setTestNow(Carbon::parse('2026-11-24 02:30', 'America/Bogota'));
        $listo = $servicio->prepare();                                 // automática y de noche: sí
        $this->assertNotNull($listo);
        $this->assertSame($this->zip, file_get_contents($listo['archivo']));
        $this->assertTrue($servicio->state()['en_curso']);
        $this->assertNull($servicio->prepare());                       // no dos a la vez
        $servicio->finish('ok', 'Actualizada.', $listo['version']);
        $this->assertFileDoesNotExist($listo['archivo']);
        $this->assertSame('ok', $servicio->state()['resultado']['estado']);
    }

    public function test_admin_request_downloads_and_verifies_the_package(): void
    {
        $this->servidor($this->manifiesto());
        Sanctum::actingAs(User::query()->where('role', 'admin')->firstOrFail());
        $this->postJson('/api/admin/actualizaciones/aplicar')->assertOk()->assertJsonPath('data.solicitada', true);

        $this->artisan('undreocol:actualizacion', ['--preparar' => true])->expectsOutputToContain('VERSION=2099.01.01-abc1234')->assertSuccessful();
        $this->artisan('undreocol:actualizacion', ['--terminar' => 'error', '--mensaje' => 'El servidor no respondió; se volvió a la versión anterior.'])->assertSuccessful();
        $this->getJson('/api/admin/actualizaciones')->assertJsonPath('data.resultado.estado', 'error')
            ->assertJsonPath('data.solicitada', false)->assertJsonPath('data.en_curso', false);
    }

    public function test_a_tampered_package_is_discarded(): void
    {
        $this->servidor($this->manifiesto(), 'paquete CAMBIADO por un atacante!!');
        app(UpdateService::class)->setAutomatic(false);
        Sanctum::actingAs(User::query()->where('role', 'admin')->firstOrFail());
        $this->postJson('/api/admin/actualizaciones/aplicar')->assertOk();
        $this->artisan('undreocol:actualizacion', ['--preparar' => true])->assertFailed();
        $estado = app(UpdateService::class)->state();
        $this->assertSame('error', $estado['resultado']['estado']);
        $this->assertStringContainsString('huella', $estado['resultado']['mensaje']);
        $this->assertDirectoryDoesNotExist(app(UpdateService::class)->carpeta());
    }

    public function test_nothing_to_apply_is_a_clear_error_and_updates_work_without_license(): void
    {
        config(['licencia.exigir' => true]);
        $this->servidor($this->manifiesto(['orden' => 0]));
        Sanctum::actingAs(User::query()->where('role', 'admin')->firstOrFail());
        $this->postJson('/api/admin/actualizaciones/aplicar')->assertUnprocessable()
            ->assertJsonPath('errors.actualizacion.0', 'No hay una versión nueva para instalar.');
        $this->putJson('/api/admin/actualizaciones', ['automatica' => true])->assertOk()->assertJsonPath('data.automatica', true);
    }

    public function test_https_uses_a_certificate_store_on_every_platform(): void
    {
        // En Linux, los del sistema; con un archivo configurado, ese archivo.
        $this->assertSame(PHP_OS_FAMILY === 'Windows' ? [CURLOPT_SSL_OPTIONS => CURLSSLOPT_NATIVE_CA] : [], HttpSalida::opcionesCurl());
        $pem = tempnam(sys_get_temp_dir(), 'ca');
        config(['licencia.certificados' => $pem]);
        $this->assertSame([CURLOPT_CAINFO => $pem], HttpSalida::opcionesCurl());
        unlink($pem);
    }

    public function test_support_can_request_the_update_from_the_console(): void
    {
        $this->servidor($this->manifiesto());
        $this->artisan('undreocol:actualizacion', ['--pedir' => true])->expectsOutputToContain('pedida')->assertSuccessful();
        $this->assertTrue(app(UpdateService::class)->state()['solicitada']);
    }
}
