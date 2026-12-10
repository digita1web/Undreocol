<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\User;
use Database\Seeders\PamsimasSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * IP real detrás del túnel de Cloudflare: los límites de intentos deben ser POR VISITANTE, no uno
 * solo para todo internet, y el encabezado no se puede falsificar desde la red de la oficina.
 */
class ClientIpFromCloudflareTest extends TestCase
{
    use RefreshDatabase;

    private const MALO = ['codigo' => 'AAAAAAAAAAAAAAAAAAAA'];

    /** Intento de emparejar con un código malo, como si viniera de $remota con el encabezado $cf. */
    private function intento(string $remota, ?string $cf = null)
    {
        $peticion = $this->withServerVariables(['REMOTE_ADDR' => $remota]);
        if ($cf !== null) {
            $peticion = $peticion->withHeader('CF-Connecting-IP', $cf);
        }

        return $peticion->postJson('/api/auth/emparejar', self::MALO);
    }

    public function test_through_the_tunnel_each_visitor_has_their_own_limit(): void
    {
        for ($i = 0; $i < 10; $i++) {
            $this->intento('127.0.0.1', '203.0.113.5')->assertUnprocessable();
        }
        $this->intento('127.0.0.1', '203.0.113.5')->assertStatus(429);

        // Otro visitante por el MISMO túnel no queda bloqueado (antes compartían el contador de 127.0.0.1).
        $this->intento('127.0.0.1', '198.51.100.7')->assertUnprocessable();
        $this->intento('::1', '2001:db8::1')->assertUnprocessable();
    }

    public function test_from_the_office_network_the_header_is_ignored_and_cannot_dodge_the_limit(): void
    {
        // Un celular del Wi‑Fi cambia el encabezado en cada intento para «parecer» otro: no sirve.
        for ($i = 0; $i < 10; $i++) {
            $this->intento('192.168.0.50', "203.0.113.{$i}")->assertUnprocessable();
        }
        $this->intento('192.168.0.50', '203.0.113.99')->assertStatus(429);
        $this->intento('192.168.0.50')->assertStatus(429);
        // Y el bloqueo es solo de ese celular.
        $this->intento('192.168.0.51')->assertUnprocessable();
    }

    public function test_a_malformed_header_from_the_tunnel_is_ignored(): void
    {
        foreach (['no-es-ip', '203.0.113.5, 198.51.100.7', '999.1.1.1', '<script>'] as $valor) {
            $this->intento('127.0.0.1', $valor)->assertUnprocessable();
        }
        // Los cuatro contaron para 127.0.0.1 (no para IP inventadas): seis más y se bloquea esa IP.
        for ($i = 0; $i < 6; $i++) {
            $this->intento('127.0.0.1')->assertUnprocessable();
        }
        $this->intento('127.0.0.1')->assertStatus(429);
    }

    public function test_the_activity_log_records_the_real_visitor_ip(): void
    {
        $this->seed(PamsimasSeeder::class);
        $admin = User::query()->where('role', 'admin')->firstOrFail();
        $admin->forceFill(['must_change_password' => false])->save();
        $officer = User::query()->where('role', 'petugas')->firstOrFail();
        $ca = tempnam(sys_get_temp_dir(), 'ca');
        $key = openssl_pkey_new(['private_key_bits' => 2048]);
        openssl_x509_export(openssl_csr_sign(openssl_csr_new(['commonName' => 'P'], $key), null, $key, 1), $pem);
        file_put_contents($ca, $pem);
        config(['emparejamiento.ca_archivo' => $ca]);

        Sanctum::actingAs($admin);
        $code = $this->postJson('/api/admin/officers/'.$officer->id.'/pairing-code')->assertOk()->json('code');
        $this->withServerVariables(['REMOTE_ADDR' => '127.0.0.1'])->withHeader('CF-Connecting-IP', '203.0.113.77')
            ->postJson('/api/auth/emparejar', ['codigo' => $code])->assertOk();

        $this->assertSame('203.0.113.77', ActivityLog::query()->where('action', 'auth.pair')->latest('id')->value('ip_address'));
        @unlink($ca);
    }
}
