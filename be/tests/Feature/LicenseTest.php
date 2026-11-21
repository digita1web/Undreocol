<?php

namespace Tests\Feature;

use App\Models\Customer;
use App\Models\Setting;
use App\Models\User;
use App\Services\LicenseService;
use Carbon\CarbonImmutable;
use Database\Seeders\PamsimasSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Licencia firmada (Ed25519), validada sin internet; vencida = solo consulta. */
class LicenseTest extends TestCase
{
    use RefreshDatabase;

    private string $secreta;

    private User $admin;

    private User $officer;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PamsimasSeeder::class);
        $par = sodium_crypto_sign_keypair();
        $this->secreta = sodium_crypto_sign_secretkey($par);
        config([
            'licencia.claves_publicas' => [$this->b64u(sodium_crypto_sign_publickey($par))],
            'licencia.exigir' => true,
            'app.timezone' => 'America/Bogota',
        ]);
        CarbonImmutable::setTestNow('2026-06-01 10:00:00');
        \Illuminate\Support\Carbon::setTestNow('2026-06-01 10:00:00');
        $this->admin = User::query()->where('role', 'admin')->firstOrFail();
        $this->officer = User::query()->where('role', 'petugas')->firstOrFail();
    }

    protected function tearDown(): void
    {
        CarbonImmutable::setTestNow();
        \Illuminate\Support\Carbon::setTestNow();
        parent::tearDown();
    }

    private function b64u(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    private function clave(string $vence, ?string $secreta = null, array $extra = []): string
    {
        $datos = ['v' => 1, 'id' => 'abc123', 'acueducto' => 'Acueducto La Esperanza', 'emitida' => '2026-01-01', 'vence' => $vence, ...$extra];
        $cuerpo = 'UNDREOCOL1.'.$this->b64u(json_encode($datos));

        return $cuerpo.'.'.$this->b64u(sodium_crypto_sign_detached($cuerpo, $secreta ?? $this->secreta));
    }

    private function writeAsAdmin()
    {
        Sanctum::actingAs($this->admin);

        return $this->postJson('/api/admin/regions', ['name' => 'Sector L '.Str::random(4), 'type' => 'dusun']);
    }

    public function test_states_follow_the_expiry_date(): void
    {
        $servicio = app(LicenseService::class);
        $this->assertSame('sin_licencia', $servicio->status()['estado']);

        $servicio->install($this->clave('2026-12-31'));
        $this->assertSame('vigente', $servicio->status()['estado']);

        $servicio->install($this->clave('2026-06-10'));            // 9 días: aviso
        $estado = $servicio->status();
        $this->assertSame('por_vencer', $estado['estado']);
        $this->assertSame(9, $estado['dias_restantes']);
        $this->assertFalse($estado['restringido']);

        $servicio->install($this->clave('2026-05-25'));            // vencida hace 7 días: gracia (10)
        $this->assertSame('gracia', $servicio->status()['estado']);
        $this->assertFalse($servicio->status()['restringido']);

        $servicio->install($this->clave('2026-05-20'));            // vencida hace 12 días: solo consulta
        $estado = $servicio->status();
        $this->assertSame('vencida', $estado['estado']);
        $this->assertTrue($estado['restringido']);
        $this->assertStringContainsString('solo consulta', $estado['mensaje']);
    }

    public function test_tampered_or_foreign_keys_are_rejected(): void
    {
        $servicio = app(LicenseService::class);
        $buena = $this->clave('2027-01-01');
        [$p, $datos, $firma] = explode('.', $buena);
        $alterada = $p.'.'.$this->b64u(str_replace('2027', '2099', base64_decode(strtr($datos, '-_', '+/')))).'.'.$firma;
        $ajena = $this->clave('2027-01-01', sodium_crypto_sign_secretkey(sodium_crypto_sign_keypair()));

        foreach (['', 'hola', 'UNDREOCOL1.x.y', $alterada, $ajena] as $mala) {
            $this->assertNull($servicio->verify($mala), "aceptó: {$mala}");
        }
        $this->assertNotNull($servicio->verify($buena));

        Sanctum::actingAs($this->admin);
        $this->putJson('/api/admin/license', ['clave' => $ajena])->assertUnprocessable()->assertJsonValidationErrors('clave');
    }

    public function test_without_license_the_system_is_read_only_but_data_stays_available(): void
    {
        Sanctum::actingAs($this->admin);
        $this->getJson('/api/admin/customers')->assertOk();                       // consultar sí
        $this->getJson('/api/admin/license')->assertOk()->assertJsonPath('data.estado', 'sin_licencia');
        $this->writeAsAdmin()->assertStatus(402)->assertJsonPath('code', 'LICENSE_INACTIVE');

        // Instalar la clave de renovación siempre se permite, y desbloquea.
        $this->putJson('/api/admin/license', ['clave' => $this->clave('2027-06-01')])
            ->assertOk()->assertJsonPath('data.estado', 'vigente')->assertJsonPath('data.acueducto', 'Acueducto La Esperanza');
        $this->writeAsAdmin()->assertCreated();
    }

    public function test_expired_license_rejects_new_readings_but_the_phone_can_retry_later(): void
    {
        app(LicenseService::class)->install($this->clave('2026-05-01'));       // vencida y sin gracia
        $customer = Customer::query()
            ->whereIn('rt_id', $this->officer->assignedRegions()->pluck('regions.id'))
            ->whereIn('status', ['aktif', 'menunggak'])->whereDoesntHave('meterReadings')->firstOrFail();
        $lectura = ['readings' => [[
            'client_uuid' => (string) Str::uuid(), 'customer_id' => $customer->id, 'current_meter' => 120,
            'period_month' => 6, 'period_year' => 2026, 'previous_meter' => 100,
        ]]];

        Sanctum::actingAs($this->officer);
        $this->getJson('/api/petugas/customers')->assertOk();
        $this->postJson('/api/petugas/meter-readings/sync', $lectura)->assertStatus(402);
        $this->assertSame(0, $customer->meterReadings()->count());

        // Renovada: la MISMA lectura (mismo UUID) entra sin duplicarse.
        app(LicenseService::class)->install($this->clave('2027-05-01'));
        $this->postJson('/api/petugas/meter-readings/sync', $lectura)->assertOk()->assertJsonPath('results.0.status', 'created');
        $this->assertSame(1, $customer->meterReadings()->count());
    }

    public function test_turning_the_clock_back_does_not_revive_an_expired_license(): void
    {
        $servicio = app(LicenseService::class);
        $servicio->install($this->clave('2026-05-01'));
        $this->assertSame('vencida', $servicio->status()['estado']);             // vista: 2026-06-01

        CarbonImmutable::setTestNow('2026-04-15 10:00:00');                     // alguien atrasa el reloj
        \Illuminate\Support\Carbon::setTestNow('2026-04-15 10:00:00');
        $this->assertSame('vencida', $servicio->status()['estado']);
        $this->assertSame('2026-06-01', Setting::query()->where('key', 'licencia')->value('value')['ultima_fecha_vista']);
    }

    public function test_artisan_command_installs_and_reports_the_license(): void
    {
        $this->artisan('undreocol:licencia')->assertFailed();
        $this->artisan('undreocol:licencia', ['clave' => 'no-es-una-clave'])->assertFailed();
        $this->artisan('undreocol:licencia', ['clave' => $this->clave('2027-01-01')])
            ->expectsOutputToContain('vigente')->assertSuccessful();
    }

    public function test_requirement_can_be_disabled_only_by_configuration(): void
    {
        config(['licencia.exigir' => false]);
        $this->writeAsAdmin()->assertCreated();
    }
}
