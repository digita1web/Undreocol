<?php

namespace Tests\Feature;

use App\Models\Customer;
use App\Models\User;
use App\Services\LicenseOnlineService;
use App\Services\LicenseService;
use Database\Seeders\PamsimasSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request as PeticionHttp;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Activación con correo y contraseña contra el servidor de licencias en línea. */
class LicenseOnlineTest extends TestCase
{
    use RefreshDatabase;

    private string $secreta;

    private User $admin;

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
        $this->admin = User::query()->where('role', 'admin')->firstOrFail();
    }

    private function b64u(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    private function licencia(string $vence, ?string $inst = null): string
    {
        $inst ??= app(LicenseService::class)->installationTag();
        $datos = ['v' => 1, 'id' => 'L1', 'acueducto' => 'Acueducto El Roble', 'emitida' => now()->toDateString(), 'vence' => $vence, 'inst' => $inst, 'correo' => 'roble@ejemplo.co'];
        $cuerpo = 'UNDREOCOL1.'.$this->b64u(json_encode($datos));

        return $cuerpo.'.'.$this->b64u(sodium_crypto_sign_detached($cuerpo, $this->secreta));
    }

    private function servidor(?string $inst = null, string $vence = '2027-06-01'): void
    {
        Http::fake([
            'licencias.prueba/api/activar' => fn (PeticionHttp $r) => $r['contrasena'] === 'Kp7m-Lx3q-Wr9t'
                ? Http::response(['licencia' => $this->licencia($vence, $inst), 'secreto' => 'secreto-123', 'acueducto' => 'Acueducto El Roble', 'vence' => $vence, 'clave_temporal' => true])
                : Http::response(['mensaje' => 'Correo o contraseña incorrectos.'], 401),
            'licencias.prueba/api/renovar' => fn (PeticionHttp $r) => $r['secreto'] === 'secreto-123'
                ? Http::response(['licencia' => $this->licencia('2028-01-01', $inst), 'vence' => '2028-01-01'])
                : Http::response(['mensaje' => 'Este PC fue desvinculado.'], 401),
        ]);
    }

    public function test_activation_installs_a_license_bound_to_this_pc_and_links_the_admin(): void
    {
        $this->servidor();
        Sanctum::actingAs($this->admin);
        $this->postJson('/api/admin/license/activar', ['correo' => 'Roble@Ejemplo.co', 'contrasena' => 'Kp7m-Lx3q-Wr9t'])
            ->assertOk()
            ->assertJsonPath('data.estado', 'vigente')
            ->assertJsonPath('data.cuenta', 'roble@ejemplo.co')
            ->assertJsonPath('data.vinculado', true);

        Http::assertSent(fn (PeticionHttp $r) => str_ends_with($r->url(), '/api/activar')
            && $r['instalacion'] === app(LicenseService::class)->installationId());
        $admin = $this->admin->fresh();
        $this->assertSame('roble@ejemplo.co', $admin->email);
        $this->assertTrue(Hash::check('Kp7m-Lx3q-Wr9t', $admin->password));
        $this->assertTrue($admin->must_change_password);
        $extra = app(LicenseService::class)->extra();
        $this->assertNotSame('secreto-123', $extra['secreto']);   // guardado cifrado
    }

    public function test_wrong_password_shows_the_server_message_and_changes_nothing(): void
    {
        $this->servidor();
        Sanctum::actingAs($this->admin);
        $this->postJson('/api/admin/license/activar', ['correo' => 'roble@ejemplo.co', 'contrasena' => 'mala'])
            ->assertUnprocessable()
            ->assertJsonPath('errors.correo.0', 'Correo o contraseña incorrectos.');
        $this->assertSame('sin_licencia', app(LicenseService::class)->status()['estado']);
        $this->assertNotSame('roble@ejemplo.co', $this->admin->fresh()->email);
    }

    public function test_a_license_signed_for_another_pc_is_refused(): void
    {
        $this->servidor(str_repeat('a', 32));
        $this->expectException(\InvalidArgumentException::class);
        app(LicenseOnlineService::class)->activate('roble@ejemplo.co', 'Kp7m-Lx3q-Wr9t');
    }

    public function test_copying_the_database_to_another_pc_restricts_it(): void
    {
        $this->servidor();
        app(LicenseOnlineService::class)->activate('roble@ejemplo.co', 'Kp7m-Lx3q-Wr9t');
        config(['licencia.equipo' => 'OTRO-PC']);   // misma base, otro equipo
        $estado = app(LicenseService::class)->status();
        $this->assertSame('otro_equipo', $estado['estado']);
        $this->assertTrue($estado['restringido']);
    }

    public function test_heartbeat_sends_status_and_counts_only_never_subscriber_data(): void
    {
        $this->servidor();
        app(LicenseOnlineService::class)->activate('roble@ejemplo.co', 'Kp7m-Lx3q-Wr9t');
        Http::fake(['licencias.prueba/api/latido' => Http::response(['ok' => true, 'siguiente_segundos' => 600])]);

        $this->artisan('undreocol:latido')->assertSuccessful();

        Http::assertSent(function (PeticionHttp $r) {
            if (! str_ends_with($r->url(), '/api/latido')) {
                return false;
            }
            $cuerpo = $r->data();
            $this->assertSame('secreto-123', $cuerpo['secreto']);   // el secreto viaja descifrado, solo hacia el servidor de licencias
            $this->assertSame(['suscriptores', 'lectores', 'lecturas_mes'], array_keys($cuerpo['uso']));
            $this->assertContainsOnly('int', $cuerpo['uso']);
            $this->assertEqualsCanonicalizing(['instalacion', 'secreto', 'salud', 'uso'], array_keys($cuerpo));
            $this->assertEqualsCanonicalizing(['version', 'copias', 'disco_gb'], array_keys($cuerpo['salud']));
            $json = json_encode($cuerpo);
            foreach (Customer::query()->limit(5)->pluck('name') as $nombre) {
                $this->assertStringNotContainsString($nombre, $json);   // ningún nombre de suscriptor
            }

            return true;
        });
    }

    public function test_heartbeat_sends_nothing_when_not_activated_online(): void
    {
        Http::fake();
        $this->artisan('undreocol:latido')->assertSuccessful();
        Http::assertNothingSent();
    }

    public function test_heartbeat_never_fails_without_internet_or_with_a_rejected_pc(): void
    {
        $this->servidor();
        app(LicenseOnlineService::class)->activate('roble@ejemplo.co', 'Kp7m-Lx3q-Wr9t');
        Http::fake(fn () => throw new ConnectionException('sin red'));
        $this->artisan('undreocol:latido')->assertSuccessful();
        $this->assertFalse(app(LicenseOnlineService::class)->heartbeat());
        Http::fake(['licencias.prueba/api/latido' => Http::response(['mensaje' => 'Este PC no está activado.'], 401)]);
        $this->assertFalse(app(LicenseOnlineService::class)->heartbeat());
    }

    public function test_the_activation_also_reports_the_usage_counts(): void
    {
        $this->servidor();
        app(LicenseOnlineService::class)->activate('roble@ejemplo.co', 'Kp7m-Lx3q-Wr9t');
        Http::assertSent(fn (PeticionHttp $r) => str_ends_with($r->url(), '/api/activar') && isset($r['uso']['suscriptores']));
    }

    public function test_renewal_uses_the_secret_and_works_from_the_command(): void
    {
        $this->servidor();
        app(LicenseOnlineService::class)->activate('roble@ejemplo.co', 'Kp7m-Lx3q-Wr9t');
        $this->artisan('undreocol:licencia', ['--renovar' => true])
            ->expectsOutputToContain('2028-01-01')
            ->assertSuccessful();
        $this->assertSame('2028-01-01', app(LicenseService::class)->status()['vence']);
    }

    public function test_without_internet_renewal_keeps_the_current_license(): void
    {
        $this->servidor();
        app(LicenseOnlineService::class)->activate('roble@ejemplo.co', 'Kp7m-Lx3q-Wr9t');
        Http::fake(fn () => throw new ConnectionException('sin red'));
        $this->artisan('undreocol:licencia', ['--renovar' => true])->assertSuccessful();
        $estado = app(LicenseService::class)->status();
        $this->assertSame('vigente', $estado['estado']);
        $this->assertSame('2027-06-01', $estado['vence']);
        $this->assertNotNull($estado['aviso_renovacion']);
    }

    public function test_activation_works_while_the_system_is_restricted_and_from_artisan(): void
    {
        $this->servidor();
        putenv('UNDREOCOL_CONTRASENA=Kp7m-Lx3q-Wr9t');
        try {
            $this->artisan('undreocol:activar', ['correo' => 'roble@ejemplo.co'])
                ->expectsOutputToContain('Acueducto El Roble')
                ->assertSuccessful();
        } finally {
            putenv('UNDREOCOL_CONTRASENA');
        }
        $this->assertSame('vigente', app(LicenseService::class)->status()['estado']);
    }

    public function test_renew_if_due_is_throttled(): void
    {
        $this->servidor();
        $servicio = app(LicenseOnlineService::class);
        $servicio->activate('roble@ejemplo.co', 'Kp7m-Lx3q-Wr9t');
        $this->travel(4)->days();
        $servicio->renewIfDue();
        $servicio->renewIfDue();   // el segundo no llama (menos de 6 horas)
        Http::assertSentCount(2);  // activar + una renovación
    }

    public function test_forgot_password_resets_the_admin_with_a_new_password_from_the_panel(): void
    {
        $this->servidor();
        app(LicenseOnlineService::class)->activate('roble@ejemplo.co', 'Kp7m-Lx3q-Wr9t');
        $this->admin->fresh()->forceFill(['password' => Hash::make('Propia-2026'), 'must_change_password' => false])->save();

        $this->postJson('/api/auth/recuperar', ['correo' => 'roble@ejemplo.co', 'contrasena' => 'mala'])
            ->assertUnprocessable()->assertJsonPath('errors.correo.0', 'Correo o contraseña incorrectos.');
        $this->assertTrue(Hash::check('Propia-2026', $this->admin->fresh()->password));

        $this->postJson('/api/auth/recuperar', ['correo' => 'Roble@ejemplo.co', 'contrasena' => 'Kp7m-Lx3q-Wr9t'])->assertOk();
        $admin = $this->admin->fresh();
        $this->assertTrue(Hash::check('Kp7m-Lx3q-Wr9t', $admin->password));
        $this->assertTrue($admin->must_change_password);
        $this->postJson('/api/auth/login', ['login' => 'roble@ejemplo.co', 'password' => 'Kp7m-Lx3q-Wr9t'])->assertOk();
    }

    public function test_forgot_password_needs_the_license_server(): void
    {
        config(['licencia.servidor' => '']);
        $this->postJson('/api/auth/recuperar', ['correo' => 'roble@ejemplo.co', 'contrasena' => 'x'])->assertUnprocessable();
    }

    public function test_renewal_reports_technical_health_without_subscriber_data(): void
    {
        $this->servidor();
        $carpeta = dirname(storage_path()).DIRECTORY_SEPARATOR.'config';
        $archivo = $carpeta.DIRECTORY_SEPARATOR.'estado-copias.json';
        $existia = is_file($archivo);
        if (! $existia) {
            @mkdir($carpeta, 0777, true);
            file_put_contents($archivo, json_encode(['usb' => ['ok' => true, 'ultimo_ok' => '2026-11-24T13:00:00', 'mensaje' => 'x']]));
        }
        try {
            app(LicenseOnlineService::class)->activate('roble@ejemplo.co', 'Kp7m-Lx3q-Wr9t');
            app(LicenseOnlineService::class)->renew();
        } finally {
            if (! $existia) {
                @unlink($archivo);
                @rmdir($carpeta);
            }
        }
        Http::assertSent(function (PeticionHttp $r) {
            if (! str_ends_with($r->url(), '/api/renovar')) {
                return false;
            }
            $s = $r['salud'];

            return isset($s['version'], $s['copias']['usb']['ultimo_ok']) && is_numeric($s['disco_gb'])
                && ! array_key_exists('mensaje', $s['copias']['usb']) && ! array_key_exists('suscriptores', $s);
        });
    }
}
