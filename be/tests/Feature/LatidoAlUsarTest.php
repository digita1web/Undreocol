<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\LicenseOnlineService;
use App\Services\LicenseService;
use Database\Seeders\PamsimasSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Factory as ClienteHttp;
use Illuminate\Http\Client\Request as PeticionHttp;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** El sistema avisa al panel del proveedor mientras se USA, y deja escrito el motivo cuando no puede. */
class LatidoAlUsarTest extends TestCase
{
    use RefreshDatabase;

    private string $secreta;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PamsimasSeeder::class);
        $par = sodium_crypto_sign_keypair();
        $this->secreta = sodium_crypto_sign_secretkey($par);
        config([
            'licencia.claves_publicas' => [rtrim(strtr(base64_encode(sodium_crypto_sign_publickey($par)), '+/', '-_'), '=')],
            'licencia.exigir' => true,
            'licencia.servidor' => 'https://licencias.prueba',
            'licencia.latido_en_pruebas' => true,
        ]);
        Cache::flush();
    }

    private function licencia(): string
    {
        $datos = ['v' => 1, 'id' => 'L1', 'acueducto' => 'Acueducto Limonar', 'emitida' => now()->toDateString(), 'vence' => '2027-06-01',
            'inst' => app(LicenseService::class)->installationTag(), 'correo' => 'limonar@ejemplo.co'];
        $b = fn (string $x) => rtrim(strtr(base64_encode($x), '+/', '-_'), '=');
        $cuerpo = 'UNDREOCOL1.'.$b(json_encode($datos));

        return $cuerpo.'.'.$b(sodium_crypto_sign_detached($cuerpo, $this->secreta));
    }

    /** Activa el PC en línea y deja el servidor simulado respondiendo al latido como se pida. */
    private function activado(mixed $latido = null): void
    {
        Http::swap(new ClienteHttp);
        Http::fake([
            'licencias.prueba/api/activar' => Http::response(['licencia' => $this->licencia(), 'secreto' => 's1', 'vence' => '2027-06-01', 'clave_temporal' => false]),
            'licencias.prueba/api/latido' => $latido ?? Http::response(['ok' => true, 'tunel_id' => null]),
        ]);
        app(LicenseOnlineService::class)->activate('limonar@ejemplo.co', 'x');
        Cache::flush();
    }

    private function usar(string $ruta = '/api/auth/me'): void
    {
        Sanctum::actingAs(User::query()->where('role', 'admin')->firstOrFail());
        $this->getJson($ruta);
    }

    private function latidos(): int
    {
        return Http::recorded(fn (PeticionHttp $r) => str_ends_with($r->url(), '/api/latido'))->count();
    }

    public function test_using_the_system_sends_a_heartbeat_and_not_more_than_one_every_four_minutes(): void
    {
        $this->activado();
        $this->usar();
        $this->assertSame(1, $this->latidos());
        $this->usar();
        $this->usar('/api/auth/me');
        $this->assertSame(1, $this->latidos(), 'no debe repetir antes de 4 minutos');
        Cache::forget('licencia.latido-uso');   // pasaron los 4 minutos
        $this->usar();
        $this->assertSame(2, $this->latidos());
    }

    public function test_the_heartbeat_carries_status_and_counts_but_never_subscriber_data(): void
    {
        $this->activado();
        $this->usar();
        Http::assertSent(fn (PeticionHttp $r) => str_ends_with($r->url(), '/api/latido') && isset($r['salud']['version'], $r['uso']['suscriptores'])
            && ! array_key_exists('nombres', $r['uso']) && ! str_contains(json_encode($r->data()), 'document_number'));
    }

    public function test_nobody_signed_in_or_the_health_check_does_not_trigger_it(): void
    {
        $this->activado();
        $this->getJson('/api/auth/me');           // sin ingresar
        Sanctum::actingAs(User::query()->where('role', 'admin')->firstOrFail());
        $this->getJson('/api/health');
        $this->assertSame(0, $this->latidos());
    }

    public function test_a_failure_waits_ten_minutes_and_leaves_the_reason_written(): void
    {
        $intentos = 0;
        $this->activado(function () use (&$intentos) {
            $intentos++;
            throw new ConnectionException('cURL error 60: SSL certificate problem: unable to get local issuer certificate');
        });
        $this->usar();
        $this->assertSame(1, $intentos);
        $estado = app(LicenseOnlineService::class)->heartbeatStatus();
        $this->assertStringContainsString('cURL error 60', (string) $estado['error']);
        $this->assertNull($estado['ultimo_ok']);
        $this->assertNotNull($estado['ultimo_intento']);
        // Falló: no se vuelve a intentar enseguida (no ocupa los pocos procesos de PHP del PC).
        $this->usar();
        $this->usar();
        $this->assertSame(1, $intentos);
    }

    public function test_a_rejected_pc_is_reported_with_the_server_message(): void
    {
        $this->activado(Http::response(['mensaje' => 'Este PC no está activado.'], 401));
        $this->assertFalse(app(LicenseOnlineService::class)->heartbeat());
        $this->assertStringContainsString('401', (string) app(LicenseOnlineService::class)->heartbeatStatus()['error']);
    }

    public function test_success_clears_the_error_and_records_the_time(): void
    {
        $this->activado();
        app(LicenseOnlineService::class)->heartbeat();
        $e = app(LicenseOnlineService::class)->heartbeatStatus();
        $this->assertNotNull($e['ultimo_ok']);
        $this->assertNull($e['error']);
    }

    public function test_it_can_be_turned_off_and_does_nothing_without_online_activation(): void
    {
        config(['licencia.latido_al_usar' => false]);
        $this->activado();
        $this->usar();
        $this->assertSame(0, $this->latidos());

        config(['licencia.latido_al_usar' => true]);
        Http::swap(new ClienteHttp);
        Http::fake();
        // PC sin activar en línea (sin «secreto»): ni intenta
        \App\Models\Setting::query()->where('key', 'licencia')->delete();
        Cache::flush();
        $this->usar();
        $this->assertSame(0, $this->latidos());
    }

    public function test_the_command_explains_why_it_could_not_send(): void
    {
        $this->activado(fn () => throw new ConnectionException('Could not resolve host: undreocol-licencias'));
        $this->artisan('undreocol:latido', ['-v' => true])->expectsOutputToContain("Latido no enviado: Could not resolve host")->assertSuccessful();
    }
}
