<?php

namespace Tests\Feature;

use App\Models\Setting;
use App\Services\LicenseOnlineService;
use App\Services\LicenseService;
use Database\Seeders\PamsimasSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Factory as ClienteHttp;
use Illuminate\Http\Client\Request as PeticionHttp;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Túnel de Cloudflare asignado por el servidor de licencias (acceso por datos móviles): el PC lo recibe al
 * activar o renovar, guarda el token CIFRADO y le dice a PowerShell qué hacer con el servicio de Windows.
 */
class LicenseTunnelTest extends TestCase
{
    use RefreshDatabase;

    private const ID = '11111111-2222-3333-4444-555555555555';

    private const OTRO_ID = '99999999-2222-3333-4444-555555555555';

    private string $secreta;

    private string $token;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PamsimasSeeder::class);
        $par = sodium_crypto_sign_keypair();
        $this->secreta = sodium_crypto_sign_secretkey($par);
        config([
            'licencia.claves_publicas' => [$this->b64u(sodium_crypto_sign_publickey($par))],
            'licencia.exigir' => true,
            'licencia.servidor' => 'https://licencias.prueba',
        ]);
        $this->token = base64_encode(json_encode(['a' => 'cuenta', 't' => self::ID, 's' => str_repeat('s', 32)]));
    }

    private function b64u(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    private function licencia(): string
    {
        $datos = ['v' => 1, 'id' => 'L1', 'acueducto' => 'Acueducto Limonar', 'emitida' => now()->toDateString(), 'vence' => '2027-06-01',
            'inst' => app(LicenseService::class)->installationTag(), 'correo' => 'limonar@ejemplo.co'];
        $cuerpo = 'UNDREOCOL1.'.$this->b64u(json_encode($datos));

        return $cuerpo.'.'.$this->b64u(sodium_crypto_sign_detached($cuerpo, $this->secreta));
    }

    /** @param  mixed  $tunel  lo que responde el servidor en la clave «tunel» */
    private function servidor(mixed $tunel, ?string $tunelIdLatido = null): void
    {
        $cuerpo = fn (array $extra = []) => ['licencia' => $this->licencia(), 'secreto' => 'secreto-1', 'vence' => '2027-06-01', 'clave_temporal' => false] + ($tunel === null ? [] : ['tunel' => $tunel]) + $extra;
        Http::swap(new ClienteHttp);   // sin respuestas simuladas de antes: la primera que coincide gana
        Http::fake([
            'licencias.prueba/api/activar' => Http::response($cuerpo()),
            'licencias.prueba/api/renovar' => Http::response($cuerpo()),
            'licencias.prueba/api/latido' => Http::response(['ok' => true, 'tunel_id' => $tunelIdLatido]),
        ]);
    }

    private function activo(?string $token = null, string $url = 'https://limonar.undreocol.com', string $id = self::ID): array
    {
        return ['activo' => true, 'url' => $url, 'id' => $id] + ($token === null ? [] : ['token' => $token]);
    }

    private function activar(): LicenseOnlineService
    {
        $enLinea = app(LicenseOnlineService::class);
        $enLinea->activate('limonar@ejemplo.co', 'Kp7m-Lx3q-Wr9t');

        return $enLinea;
    }

    public function test_activation_stores_the_tunnel_with_an_encrypted_token_and_the_plan_is_to_install_it(): void
    {
        $this->servidor($this->activo($this->token));
        $enLinea = $this->activar();

        $plan = $enLinea->tunelPlan(false);
        $this->assertSame('instalar', $plan['accion']);
        $this->assertSame('https://limonar.undreocol.com', $plan['url']);
        $this->assertSame(self::ID, $plan['id']);
        $this->assertSame($this->token, $plan['token']);
        // El token jamás queda en claro en la base.
        $crudo = (string) json_encode(Setting::query()->where('key', 'licencia')->firstOrFail()->value);
        $this->assertStringNotContainsString($this->token, $crudo);
        $this->assertStringNotContainsString(substr($this->token, 0, 30), $crudo);
    }

    public function test_once_applied_nothing_more_is_done_unless_the_windows_service_is_missing(): void
    {
        $this->servidor($this->activo($this->token));
        $enLinea = $this->activar();
        $enLinea->marcarTunelAplicado(self::ID);

        $this->assertSame('nada', $enLinea->tunelPlan(true)['accion']);
        // Reinstalaron Windows o borraron el servicio: se instala de nuevo con el token guardado.
        $this->assertSame('instalar', $enLinea->tunelPlan(false)['accion']);
    }

    public function test_a_new_tunnel_id_with_a_new_token_is_installed_again(): void
    {
        $this->servidor($this->activo($this->token));
        $enLinea = $this->activar();
        $enLinea->marcarTunelAplicado(self::ID);

        $nuevo = base64_encode(json_encode(['a' => 'cuenta', 't' => self::OTRO_ID, 's' => str_repeat('n', 32)]));
        $this->servidor($this->activo($nuevo, id: self::OTRO_ID));
        $enLinea->renew();

        $plan = $enLinea->tunelPlan(true);
        $this->assertSame('instalar', $plan['accion']);
        $this->assertSame(self::OTRO_ID, $plan['id']);
        $this->assertSame($nuevo, $plan['token']);
    }

    public function test_when_the_server_turns_the_tunnel_off_the_plan_is_to_remove_it_once(): void
    {
        $this->servidor($this->activo($this->token));
        $enLinea = $this->activar();
        $enLinea->marcarTunelAplicado(self::ID);

        $this->servidor(['activo' => false]);
        $enLinea->renew();
        $this->assertSame('quitar', $enLinea->tunelPlan(true)['accion']);

        $enLinea->marcarTunelAplicado('');
        $this->assertSame('nada', $enLinea->tunelPlan(false)['accion']);
        $this->assertSame('nada', $enLinea->tunelPlan(true)['accion']);
    }

    public function test_a_renewal_without_token_for_the_same_tunnel_keeps_what_we_have(): void
    {
        $this->servidor($this->activo($this->token));
        $enLinea = $this->activar();
        $this->servidor($this->activo());   // el servidor no reenvía el token
        $enLinea->renew();

        $this->assertSame($this->token, $enLinea->tunelPlan(false)['token']);
        Http::assertSent(fn (PeticionHttp $r) => str_ends_with($r->url(), '/api/renovar') && $r['tunel_id'] === self::ID);
    }

    public function test_a_hostile_or_broken_server_cannot_plant_odd_addresses_ids_or_tokens(): void
    {
        $enLinea = null;
        foreach ([
            $this->activo($this->token, 'https://evil.com'),
            $this->activo($this->token, 'http://limonar.undreocol.com'),
            $this->activo($this->token, 'https://a.b.undreocol.com'),
            $this->activo($this->token, 'https://limonar.undreocol.com:8443'),
            $this->activo($this->token, 'https://limonar.undreocol.com/x'),
            $this->activo($this->token, 'https://limonar.undreocol.com.malo.com'),
            $this->activo($this->token, id: 'no-es-un-uuid'),
            $this->activo('token con espacios y "comillas"'),
            $this->activo('corto'),
            'texto',
            ['pendiente' => true],
        ] as $caso) {
            $this->servidor($caso);
            $enLinea = $this->activar();
            $this->assertSame('nada', $enLinea->tunelPlan(false)['accion'], 'aceptó: '.json_encode($caso));
        }
        $this->assertNotNull($enLinea);
    }

    public function test_an_old_server_without_tunnels_changes_nothing(): void
    {
        $this->servidor(null);
        $this->assertSame('nada', $this->activar()->tunelPlan(false)['accion']);
    }

    public function test_the_heartbeat_renews_right_away_when_the_servers_tunnel_differs(): void
    {
        $this->servidor(null);
        $enLinea = $this->activar();   // el PC no tiene túnel

        // El proveedor activó el túnel en el panel: el latido lo avisa y el PC renueva en el acto.
        Http::swap(new ClienteHttp);
        Http::fake([
            'licencias.prueba/api/latido' => Http::response(['ok' => true, 'tunel_id' => self::ID]),
            'licencias.prueba/api/renovar' => Http::response(['licencia' => $this->licencia(), 'vence' => '2027-06-01', 'tunel' => $this->activo($this->token)]),
        ]);
        $this->assertTrue($enLinea->heartbeat());
        Http::assertSent(fn (PeticionHttp $r) => str_ends_with($r->url(), '/api/renovar'));
        $this->assertSame('instalar', $enLinea->tunelPlan(false)['accion']);

        // Ya coincide: el siguiente latido no renueva.
        Http::swap(new ClienteHttp);
        Http::fake(['licencias.prueba/api/latido' => Http::response(['ok' => true, 'tunel_id' => self::ID])]);
        $this->assertTrue($enLinea->heartbeat());
        Http::assertNotSent(fn (PeticionHttp $r) => str_ends_with($r->url(), '/api/renovar'));
    }

    public function test_the_heartbeat_picks_up_the_removal_too(): void
    {
        $this->servidor($this->activo($this->token));
        $enLinea = $this->activar();
        $enLinea->marcarTunelAplicado(self::ID);

        Http::swap(new ClienteHttp);
        Http::fake([
            'licencias.prueba/api/latido' => Http::response(['ok' => true, 'tunel_id' => null]),
            'licencias.prueba/api/renovar' => Http::response(['licencia' => $this->licencia(), 'vence' => '2027-06-01', 'tunel' => ['activo' => false]]),
        ]);
        $enLinea->heartbeat();
        $this->assertSame('quitar', $enLinea->tunelPlan(true)['accion']);
    }

    public function test_the_command_prints_the_plan_and_records_what_was_applied(): void
    {
        $this->servidor($this->activo($this->token));
        $this->activar();

        $this->artisan('undreocol:tunel', ['--servicio' => 'no'])
            ->expectsOutputToContain('ACCION=instalar')
            ->expectsOutputToContain('URL=https://limonar.undreocol.com')
            ->expectsOutputToContain('ID='.self::ID)
            ->expectsOutputToContain('TOKEN='.$this->token)
            ->assertSuccessful();

        $this->artisan('undreocol:tunel', ['--aplicado' => self::ID])->assertSuccessful();
        $this->artisan('undreocol:tunel', ['--servicio' => 'si'])->expectsOutputToContain('ACCION=nada')->assertSuccessful();
        $this->artisan('undreocol:tunel', ['--aplicado' => 'no-es-un-id'])->assertFailed();
    }
}
