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

    public function test_pairing_is_rate_limited(): void
    {
        for ($i = 0; $i < 10; $i++) {
            $this->postJson('/api/auth/emparejar', ['codigo' => 'AAAAAAAAAAAAAAAAAAAA'])->assertUnprocessable();
        }
        $this->postJson('/api/auth/emparejar', ['codigo' => 'AAAAAAAAAAAAAAAAAAAA'])->assertStatus(429);
    }
}
