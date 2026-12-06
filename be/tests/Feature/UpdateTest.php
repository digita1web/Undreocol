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

    /** Servidor que respeta HTTP Range (206), como GitHub; cuenta cuántas veces se pidió el paquete. */
    private function servidorPorPedazos(string $manifiesto, string $zip, array &$pedidos): void
    {
        Http::fake(function ($request) use ($manifiesto, $zip, &$pedidos) {
            if (str_ends_with($request->url(), '.json')) {
                return Http::response($manifiesto);
            }
            $pedidos[] = $request->header('Range')[0] ?? '';
            if (preg_match('/bytes=(\d+)-(\d+)/', $request->header('Range')[0] ?? '', $r)) {
                return Http::response(substr($zip, (int) $r[1], (int) $r[2] - (int) $r[1] + 1), 206);
            }

            return Http::response($zip);
        });
    }

    public function test_download_from_settings_goes_in_pieces_resumes_and_is_reused_to_install(): void
    {
        $this->zip = str_repeat('paquete-de-prueba-', 300);   // 5400 bytes
        config(['actualizaciones.bloque_descarga' => 2048]);
        $pedidos = [];
        $this->servidorPorPedazos($this->manifiesto(), $this->zip, $pedidos);
        Sanctum::actingAs(User::query()->where('role', 'admin')->firstOrFail());
        $this->postJson('/api/admin/actualizaciones/buscar')->assertOk()
            ->assertJsonPath('data.descarga.descargados', 0)->assertJsonPath('data.descarga.lista', false);

        $this->postJson('/api/admin/actualizaciones/descargar')->assertOk()->assertJsonPath('data.descarga.descargados', 2048);
        // «Se cerró la ventana»: el avance queda guardado y sigue donde iba.
        $this->getJson('/api/admin/actualizaciones')->assertJsonPath('data.descarga.descargados', 2048);
        $this->postJson('/api/admin/actualizaciones/descargar')->assertOk()->assertJsonPath('data.descarga.descargados', 4096);
        $this->postJson('/api/admin/actualizaciones/descargar')->assertOk()
            ->assertJsonPath('data.descarga.descargados', 5400)->assertJsonPath('data.descarga.lista', true);
        $this->assertSame(['bytes=0-2047', 'bytes=2048-4095', 'bytes=4096-5399'], $pedidos);
        $this->assertDatabaseHas('activity_logs', ['action' => 'update.downloaded']);
        // Otra llamada ya no descarga nada.
        $this->postJson('/api/admin/actualizaciones/descargar')->assertOk()->assertJsonPath('data.descarga.lista', true);
        $this->assertCount(3, $pedidos);

        // «Instalar ahora»: la tarea usa el archivo ya descargado (no lo vuelve a pedir).
        $this->postJson('/api/admin/actualizaciones/aplicar')->assertOk()->assertJsonPath('data.solicitada', true);
        $this->artisan('undreocol:actualizacion', ['--preparar' => true])->expectsOutputToContain('VERSION=2099.01.01-abc1234')->assertSuccessful();
        $this->assertCount(3, $pedidos);
        $this->assertSame($this->zip, file_get_contents(app(UpdateService::class)->carpeta().'/UndreoCol-Actualizacion.zip'));
        $this->artisan('undreocol:actualizacion', ['--terminar' => 'ok', '--mensaje' => 'Listo.'])->assertSuccessful();
        $this->assertDirectoryDoesNotExist(app(UpdateService::class)->carpeta());
    }

    public function test_a_tampered_download_from_settings_is_discarded_and_can_start_over(): void
    {
        $this->zip = str_repeat('A', 3000);
        config(['actualizaciones.bloque_descarga' => 2048]);
        $pedidos = [];
        $this->servidorPorPedazos($this->manifiesto(), str_repeat('B', 3000), $pedidos);   // mismo tamaño, otro contenido
        Sanctum::actingAs(User::query()->where('role', 'admin')->firstOrFail());
        $this->postJson('/api/admin/actualizaciones/buscar')->assertOk();
        $this->postJson('/api/admin/actualizaciones/descargar')->assertOk();
        $this->postJson('/api/admin/actualizaciones/descargar')->assertUnprocessable()
            ->assertJsonPath('errors.actualizacion.0', fn ($m) => str_contains($m, 'huella'));
        $this->getJson('/api/admin/actualizaciones')->assertJsonPath('data.descarga.descargados', 0)->assertJsonPath('data.descarga.lista', false);
    }

    public function test_a_server_without_ranges_still_works(): void
    {
        $this->servidor($this->manifiesto());   // responde 200 con el archivo entero
        Sanctum::actingAs(User::query()->where('role', 'admin')->firstOrFail());
        $this->postJson('/api/admin/actualizaciones/buscar')->assertOk();
        $this->postJson('/api/admin/actualizaciones/descargar')->assertOk()->assertJsonPath('data.descarga.lista', true);
    }

    public function test_downloading_without_a_new_version_is_a_clear_error(): void
    {
        $this->servidor($this->manifiesto(['orden' => 0]));
        Sanctum::actingAs(User::query()->where('role', 'admin')->firstOrFail());
        $this->postJson('/api/admin/actualizaciones/buscar')->assertOk()->assertJsonPath('data.descarga', null);
        $this->postJson('/api/admin/actualizaciones/descargar')->assertUnprocessable()
            ->assertJsonPath('errors.actualizacion.0', 'No hay una versión nueva para descargar. Pulse «Buscar ahora».');
    }

    public function test_support_can_request_the_update_from_the_console(): void
    {
        $this->servidor($this->manifiesto());
        $this->artisan('undreocol:actualizacion', ['--pedir' => true])->expectsOutputToContain('pedida')->assertSuccessful();
        $this->assertTrue(app(UpdateService::class)->state()['solicitada']);
    }

    /** «Última publicada» se muestra aunque el PC ya esté al día: así se sabe que revisó bien. */
    public function test_the_latest_published_version_is_shown_even_when_up_to_date(): void
    {
        $this->servidor($this->manifiesto(['orden' => 0, 'version' => '2026.12.06-ae45077']));
        $estado = app(UpdateService::class)->check(true);
        $this->assertNull($estado['disponible']);
        $this->assertNull($estado['error']);
        $this->assertSame('2026.12.06-ae45077', $estado['ultima']['version']);
    }

    /** La publicación se fija al buscar: si sale otra versión mientras descarga, no se mezclan los pedazos. */
    public function test_the_package_is_downloaded_from_the_exact_release_found(): void
    {
        $manifiesto = $this->manifiesto();
        $zip = $this->zip;
        $ultima = 'v1';
        Http::fake(function ($request) use ($manifiesto, $zip, &$ultima) {
            $url = $request->url();
            if ($url === 'https://descargas.prueba/UndreoCol-Actualizacion.json') {
                return Http::response('', 302, ['Location' => "https://github.prueba/download/{$ultima}/UndreoCol-Actualizacion.json"]);
            }
            if ($url === 'https://github.prueba/download/v1/UndreoCol-Actualizacion.json') {
                return Http::response($manifiesto);
            }
            if ($url === 'https://github.prueba/download/v1/UndreoCol-Actualizacion.zip') {
                return Http::response($zip);
            }

            return Http::response('otra versión', 200);   // cualquier otra publicación: contenido distinto
        });
        $servicio = app(UpdateService::class);
        $this->assertSame('2099.01.01-abc1234', $servicio->check(true)['disponible']['version']);
        $ultima = 'v2';   // sale otra versión mientras tanto
        for ($i = 0; $i < 5 && ! ($estado = $servicio->downloadStep())['descarga']['lista']; $i++);
        $this->assertTrue($estado['descarga']['lista']);
        Http::assertSent(fn ($r) => $r->url() === 'https://github.prueba/download/v1/UndreoCol-Actualizacion.zip');
        Http::assertNotSent(fn ($r) => str_contains($r->url(), '/v2/UndreoCol-Actualizacion.zip'));
    }

    /** Windows sin el certificado raíz de GitHub: se repite sin verificarlo (la firma y la huella sí se verifican). */
    public function test_a_windows_certificate_problem_falls_back_and_still_verifies_the_signature(): void
    {
        $bueno = $this->manifiesto();
        $falso = $this->manifiesto([], sodium_crypto_sign_secretkey(sodium_crypto_sign_keypair()));
        $responder = $bueno;
        $intentos = 0;
        Http::fake(function () use (&$responder, &$intentos) {
            if (++$intentos % 2 === 1) {
                throw new ConnectionException('cURL error 60: SSL certificate problem: unable to get local issuer certificate');
            }

            return Http::response($responder);
        });
        $estado = app(UpdateService::class)->check(true);
        $this->assertSame('2099.01.01-abc1234', $estado['disponible']['version']);
        $this->assertNull($estado['error']);

        // Con el respaldo, una firma falsa sigue sin pasar.
        $responder = $falso;
        $this->assertStringContainsString('firma', app(UpdateService::class)->check(true)['error']);
    }
}
