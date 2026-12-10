<?php

namespace Tests\Feature;

use App\Models\PairingCode;
use App\Models\User;
use Database\Seeders\PamsimasSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Emparejamiento de la app (APK) del lector con el código del QR. */
class PairingCodeTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;

    private User $officer;

    private string $caFile;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PamsimasSeeder::class);
        $this->admin = User::query()->where('role', 'admin')->firstOrFail();
        $this->officer = User::query()->where('role', 'petugas')->firstOrFail();
        $this->admin->forceFill(['must_change_password' => false])->save();

        // Un certificado cualquiera: lo que se prueba es la huella.
        $this->caFile = tempnam(sys_get_temp_dir(), 'ca');
        $key = openssl_pkey_new(['private_key_bits' => 2048]);
        $csr = openssl_csr_new(['commonName' => 'Prueba'], $key);
        $cert = openssl_csr_sign($csr, null, $key, 1);
        openssl_x509_export($cert, $pem);
        file_put_contents($this->caFile, $pem);
        config(['emparejamiento.ca_archivo' => $this->caFile]);
    }

    protected function tearDown(): void
    {
        @unlink($this->caFile);
        parent::tearDown();
    }

    private function issue(?User $officer = null): array
    {
        Sanctum::actingAs($this->admin);

        return $this->postJson('/api/admin/officers/'.($officer ?? $this->officer)->id.'/pairing-code')->assertOk()->json();
    }

    public function test_the_fingerprint_is_the_sha256_of_the_certificate(): void
    {
        $data = $this->issue();

        preg_match('/-----BEGIN CERTIFICATE-----(.+?)-----END CERTIFICATE-----/s', file_get_contents($this->caFile), $m);
        $expected = strtoupper(hash('sha256', base64_decode(preg_replace('/\s+/', '', $m[1]))));

        $this->assertSame($expected, $data['ca_fingerprint']);
        $this->assertMatchesRegularExpression('/^[A-Z2-7]{20}$/', $data['code']);
    }

    public function test_the_code_is_stored_only_as_a_hash(): void
    {
        $data = $this->issue();

        $this->assertDatabaseMissing('pairing_codes', ['code_hash' => $data['code']]);
        $this->assertDatabaseHas('pairing_codes', ['code_hash' => hash('sha256', $data['code']), 'user_id' => $this->officer->id]);
    }

    public function test_the_code_logs_the_reader_in_once(): void
    {
        $data = $this->issue();

        $this->postJson('/api/auth/emparejar', ['codigo' => $data['code']])
            ->assertOk()
            ->assertJsonPath('user.id', $this->officer->id)
            ->assertJsonStructure(['token', 'must_change_password']);

        // Segundo uso: ya está gastado.
        $this->postJson('/api/auth/emparejar', ['codigo' => $data['code']])->assertUnprocessable();
    }

    public function test_pairing_does_not_lock_the_reader_into_a_password_change_they_cannot_make(): void
    {
        $this->officer->forceFill(['must_change_password' => true])->save();
        $code = $this->issue()['code'];

        $this->postJson('/api/auth/emparejar', ['codigo' => $code])->assertOk()->assertJsonPath('must_change_password', false);
        $this->assertFalse((bool) $this->officer->fresh()->must_change_password);
    }

    public function test_the_code_tolerates_lowercase_and_dashes(): void
    {
        $code = $this->issue()['code'];
        $typed = strtolower(implode('-', str_split($code, 5)));

        $this->postJson('/api/auth/emparejar', ['codigo' => $typed])->assertOk();
    }

    public function test_an_expired_code_is_rejected(): void
    {
        $data = $this->issue();
        PairingCode::query()->update(['expires_at' => now()->subMinute()]);

        $this->postJson('/api/auth/emparejar', ['codigo' => $data['code']])->assertUnprocessable();
    }

    public function test_a_new_code_cancels_the_previous_one(): void
    {
        $first = $this->issue()['code'];
        $second = $this->issue()['code'];

        $this->postJson('/api/auth/emparejar', ['codigo' => $first])->assertUnprocessable();
        $this->postJson('/api/auth/emparejar', ['codigo' => $second])->assertOk();
    }

    public function test_a_wrong_or_malformed_code_is_rejected(): void
    {
        $this->issue();

        $this->postJson('/api/auth/emparejar', ['codigo' => 'AAAAAAAAAAAAAAAAAAAA'])->assertUnprocessable();
        $this->postJson('/api/auth/emparejar', ['codigo' => 'corto'])->assertUnprocessable();
        $this->postJson('/api/auth/emparejar', [])->assertUnprocessable();
    }

    public function test_an_inactive_reader_cannot_pair(): void
    {
        $data = $this->issue();
        $this->officer->forceFill(['status' => 'nonaktif'])->save();

        $this->postJson('/api/auth/emparejar', ['codigo' => $data['code']])->assertUnprocessable();
    }

    public function test_only_an_admin_can_issue_a_code_and_only_for_readers(): void
    {
        Sanctum::actingAs($this->officer);
        $this->postJson('/api/admin/officers/'.$this->officer->id.'/pairing-code')->assertForbidden();

        Sanctum::actingAs($this->admin);
        $this->postJson('/api/admin/officers/'.$this->admin->id.'/pairing-code')->assertNotFound();
    }

    public function test_without_a_certificate_there_is_no_code(): void
    {
        config(['emparejamiento.ca_archivo' => '']);
        Sanctum::actingAs($this->admin);

        $this->postJson('/api/admin/officers/'.$this->officer->id.'/pairing-code')->assertStatus(409);
        $this->assertDatabaseCount('pairing_codes', 0);
    }

    // ---------------------------------------------------------------- modo público (Camino B)

    public function test_with_a_public_address_the_qr_has_no_fingerprint_and_no_local_ca_is_needed(): void
    {
        config(['emparejamiento.ca_archivo' => '', 'emparejamiento.url_publica' => 'https://limonar.undreocol.com']);

        $data = $this->issue();

        $this->assertNull($data['ca_fingerprint']);
        $this->assertSame('https://limonar.undreocol.com', $data['url_publica']);
        $this->postJson('/api/auth/emparejar', ['codigo' => $data['code']])->assertOk();
    }

    public function test_the_public_address_takes_precedence_over_the_local_certificate(): void
    {
        config(['emparejamiento.url_publica' => 'https://limonar.undreocol.com/']); // con «/» final también vale

        $data = $this->issue();

        $this->assertNull($data['ca_fingerprint'], 'con certificado público, fijar la CA local rompería la conexión');
        $this->assertSame('https://limonar.undreocol.com', $data['url_publica']);
    }

    public function test_the_mode_endpoint_tells_the_screen_how_to_pair(): void
    {
        Sanctum::actingAs($this->admin);
        $this->getJson('/api/admin/emparejamiento')->assertOk()->assertExactJson(['modo' => 'red_local', 'url_publica' => null]);

        config(['emparejamiento.url_publica' => 'https://Limonar.UndreoCol.com']);
        $this->getJson('/api/admin/emparejamiento')->assertOk()->assertExactJson(['modo' => 'publico', 'url_publica' => 'https://limonar.undreocol.com']);

        config(['emparejamiento.url_publica' => '', 'emparejamiento.ca_archivo' => '']);
        $this->getJson('/api/admin/emparejamiento')->assertOk()->assertExactJson(['modo' => 'sin_configurar', 'url_publica' => null]);

        Sanctum::actingAs($this->officer);
        $this->getJson('/api/admin/emparejamiento')->assertForbidden();
    }

    /** Direcciones que NO son un subdominio limpio de undreocol.com: se ignoran (y sin CA, no hay código). */
    public static function direccionesPublicasInvalidas(): array
    {
        return [
            'http sin cifrar' => ['http://limonar.undreocol.com'],
            'otro dominio' => ['https://limonar.evil.com'],
            'sufijo disfrazado' => ['https://limonar.undreocol.com.evil.com'],
            'dominio pegado' => ['https://evilundreocol.com'],
            'el dominio raíz' => ['https://undreocol.com'],
            'dos niveles' => ['https://a.b.undreocol.com'],
            'con puerto' => ['https://limonar.undreocol.com:8443'],
            'con ruta' => ['https://limonar.undreocol.com/admin'],
            'con consulta' => ['https://limonar.undreocol.com/?x=1'],
            'con usuario' => ['https://u:p@limonar.undreocol.com'],
            'guion al inicio' => ['https://-limonar.undreocol.com'],
            'guion bajo' => ['https://lim_onar.undreocol.com'],
            'sin esquema' => ['limonar.undreocol.com'],
            'IP' => ['https://192.168.0.5'],
            'basura' => ['no es una url'],
        ];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('direccionesPublicasInvalidas')]
    public function test_an_invalid_public_address_is_ignored(string $direccion): void
    {
        config(['emparejamiento.url_publica' => $direccion, 'emparejamiento.ca_archivo' => '']);
        Sanctum::actingAs($this->admin);

        $this->postJson('/api/admin/officers/'.$this->officer->id.'/pairing-code')->assertStatus(409);
        $this->getJson('/api/admin/emparejamiento')->assertJsonPath('modo', 'sin_configurar');
        $this->assertDatabaseCount('pairing_codes', 0);
    }

    public function test_pairing_is_rate_limited(): void
    {
        for ($i = 0; $i < 10; $i++) {
            $this->postJson('/api/auth/emparejar', ['codigo' => 'AAAAAAAAAAAAAAAAAAAA'])->assertUnprocessable();
        }
        $this->postJson('/api/auth/emparejar', ['codigo' => 'AAAAAAAAAAAAAAAAAAAA'])->assertStatus(429);
    }
}
