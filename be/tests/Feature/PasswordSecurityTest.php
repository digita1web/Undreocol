<?php

namespace Tests\Feature;

use App\Models\Region;
use App\Models\User;
use App\Support\PasswordPolicy;
use Database\Seeders\PamsimasCoreSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * No default passwords, forced change on first login, reader passwords that
 * are not their phone, admin reset of a reader's password.
 */
class PasswordSecurityTest extends TestCase
{
    use RefreshDatabase;

    /** Runs the real-install seeder and returns the temporary password it prints. */
    private function seedCleanInstallAndCapturePassword(): string
    {
        Artisan::call('db:seed', ['--class' => PamsimasCoreSeeder::class, '--force' => true]);
        $output = Artisan::output(); // reading it empties the buffer: read once
        $this->assertMatchesRegularExpression('/Contraseña temporal:\s+(\S+)/', $output);
        preg_match('/Contraseña temporal:\s+(\S+)/', $output, $matches);

        return $matches[1];
    }

    private function login(string $user, string $password)
    {
        return $this->postJson('/api/auth/login', ['login' => $user, 'password' => $password]);
    }

    private function bearer(string $token): array
    {
        return ['Authorization' => 'Bearer '.$token];
    }

    public function test_clean_install_has_no_default_admin_password(): void
    {
        $temporary = $this->seedCleanInstallAndCapturePassword();

        $this->assertMatchesRegularExpression('/^[A-Za-z]{2}\d[A-Za-z]-[A-Za-z]{2}\d[A-Za-z]$/', $temporary);
        $this->login('admin', 'password')->assertUnprocessable();
        $this->login('admin', $temporary)->assertOk()->assertJsonPath('must_change_password', true);
    }

    public function test_reseeding_never_resets_an_existing_admin_password(): void
    {
        $this->seedCleanInstallAndCapturePassword();
        $admin = User::query()->where('username', 'admin')->firstOrFail();
        $admin->forceFill(['password' => Hash::make('Mi-Clave-2026'), 'must_change_password' => false])->save();

        Artisan::call('db:seed', ['--class' => PamsimasCoreSeeder::class, '--force' => true]);

        $this->assertStringNotContainsString('Contraseña temporal', Artisan::output());
        $this->login('admin', 'Mi-Clave-2026')->assertOk()->assertJsonPath('must_change_password', false);
    }

    public function test_temporary_password_blocks_everything_until_changed(): void
    {
        $temporary = $this->seedCleanInstallAndCapturePassword();
        $token = $this->login('admin', $temporary)->json('token');
        $headers = $this->bearer($token);

        $this->withHeaders($headers)->getJson('/api/admin/dashboard')->assertStatus(423)->assertJsonPath('code', 'PASSWORD_CHANGE_REQUIRED');
        $this->withHeaders($headers)->getJson('/api/auth/me')->assertOk()->assertJsonPath('data.must_change_password', true);

        $change = fn (array $data) => $this->withHeaders($headers)->postJson('/api/auth/change-password', $data);
        $change(['current_password' => 'mala', 'password' => 'Nueva-Clave-9', 'password_confirmation' => 'Nueva-Clave-9'])
            ->assertUnprocessable()->assertJsonValidationErrors('current_password');
        $change(['current_password' => $temporary, 'password' => 'solo-letras', 'password_confirmation' => 'solo-letras'])
            ->assertUnprocessable()->assertJsonValidationErrors('password');
        $change(['current_password' => $temporary, 'password' => 'Ab1', 'password_confirmation' => 'Ab1'])
            ->assertUnprocessable()->assertJsonValidationErrors('password');
        $change(['current_password' => $temporary, 'password' => 'Nueva-Clave-9', 'password_confirmation' => 'otra'])
            ->assertUnprocessable()->assertJsonValidationErrors('password');

        $change(['current_password' => $temporary, 'password' => 'Nueva-Clave-9', 'password_confirmation' => 'Nueva-Clave-9'])->assertOk();

        $this->withHeaders($headers)->getJson('/api/admin/dashboard')->assertOk();
        $this->login('admin', $temporary)->assertUnprocessable();
        $this->login('admin', 'Nueva-Clave-9')->assertOk()->assertJsonPath('must_change_password', false);
    }

    public function test_changing_password_closes_the_other_sessions(): void
    {
        $temporary = $this->seedCleanInstallAndCapturePassword();
        $other = $this->login('admin', $temporary)->json('token');
        $current = $this->login('admin', $temporary)->json('token');

        $this->withHeaders($this->bearer($current))->postJson('/api/auth/change-password', [
            'current_password' => $temporary, 'password' => 'Nueva-Clave-9', 'password_confirmation' => 'Nueva-Clave-9',
        ])->assertOk();

        $this->assertSame(1, User::query()->where('username', 'admin')->firstOrFail()->tokens()->count());
        $this->app['auth']->forgetGuards();
        $this->withHeaders($this->bearer($other))->getJson('/api/auth/me')->assertUnauthorized();
    }

    public function test_new_reader_gets_a_temporary_password_not_the_phone(): void
    {
        $adminToken = $this->readyAdminToken();
        $rt = $this->blockRegion();

        $created = $this->withHeaders($this->bearer($adminToken))->postJson('/api/admin/officers', [
            'name' => 'Lector Uno', 'phone' => '3001112233', 'region_ids' => [$rt->id], 'status' => 'aktif', 'username' => 'lector1',
        ])->assertCreated();
        $temporary = $created->json('temporary_password');

        $this->assertNotEmpty($temporary);
        $this->login('lector1', '3001112233')->assertUnprocessable();
        $readerToken = $this->login('lector1', $temporary)->assertOk()->assertJsonPath('must_change_password', true)->json('token');
        $this->app['auth']->forgetGuards(); // tests reuse the resolved user between requests
        $this->withHeaders($this->bearer($readerToken))->getJson('/api/petugas/dashboard')->assertStatus(423);

        // The phone cannot be chosen as the new password either.
        $this->withHeaders($this->bearer($readerToken))->postJson('/api/auth/change-password', [
            'current_password' => $temporary, 'password' => '300-111-2233', 'password_confirmation' => '300-111-2233',
        ])->assertUnprocessable()->assertJsonValidationErrors('password');

        // The temporary password is never returned again.
        $this->app['auth']->forgetGuards();
        $officerId = User::query()->where('username', 'lector1')->value('id');
        $this->withHeaders($this->bearer($adminToken))->getJson("/api/admin/officers/{$officerId}")->assertOk()->assertJsonMissingPath('data.temporary_password');
    }

    public function test_admin_resets_a_reader_password_and_closes_its_sessions(): void
    {
        $adminToken = $this->readyAdminToken();
        $rt = $this->blockRegion();
        $first = $this->withHeaders($this->bearer($adminToken))->postJson('/api/admin/officers', [
            'name' => 'Lector Dos', 'phone' => '3004445566', 'region_ids' => [$rt->id], 'status' => 'aktif', 'username' => 'lector2',
        ])->json('temporary_password');
        $readerToken = $this->login('lector2', $first)->json('token');
        $officerId = User::query()->where('username', 'lector2')->value('id');

        $reset = $this->withHeaders([...$this->bearer($adminToken), 'Idempotency-Key' => 'reset-1'])
            ->postJson("/api/admin/officers/{$officerId}/reset-password")->assertOk();
        $second = $reset->json('temporary_password');

        $this->assertNotSame($first, $second);
        $this->app['auth']->forgetGuards();
        $this->withHeaders($this->bearer($readerToken))->getJson('/api/auth/me')->assertUnauthorized();
        $this->login('lector2', $first)->assertUnprocessable();
        $this->login('lector2', $second)->assertOk()->assertJsonPath('must_change_password', true);
    }

    public function test_existing_weak_passwords_are_flagged_for_a_forced_change(): void
    {
        $weakPhone = User::create(['name' => 'Viejo', 'username' => 'viejo', 'email' => 'v@x.co', 'phone' => '0812-3333-4444', 'password' => Hash::make('0812-3333-4444'), 'role' => 'petugas', 'status' => 'aktif']);
        $weakDefault = User::create(['name' => 'Admin viejo', 'username' => 'admin2', 'email' => 'a@x.co', 'password' => Hash::make('password'), 'role' => 'admin', 'status' => 'aktif']);
        $strong = User::create(['name' => 'Bien', 'username' => 'bien', 'email' => 'b@x.co', 'phone' => '3009990000', 'password' => Hash::make('Fuerte-2026'), 'role' => 'petugas', 'status' => 'aktif']);

        $this->assertSame(2, PasswordPolicy::flagWeakDefaults());

        $this->assertTrue($weakPhone->fresh()->must_change_password);
        $this->assertTrue($weakDefault->fresh()->must_change_password);
        $this->assertFalse($strong->fresh()->must_change_password);
    }

    private function readyAdminToken(): string
    {
        $temporary = $this->seedCleanInstallAndCapturePassword();
        $token = $this->login('admin', $temporary)->json('token');
        $this->withHeaders($this->bearer($token))->postJson('/api/auth/change-password', [
            'current_password' => $temporary, 'password' => 'Admin-Clave-1', 'password_confirmation' => 'Admin-Clave-1',
        ])->assertOk();

        return $token;
    }

    private function blockRegion(): Region
    {
        $sector = Region::create(['name' => 'Sector 1', 'type' => 'dusun']);
        $zone = Region::create(['name' => 'Zona 1', 'code' => 'Zona 1', 'type' => 'rw', 'parent_id' => $sector->id]);

        return Region::create(['name' => 'Manzana 1', 'code' => 'Manzana 1', 'kampung' => 'Barrio', 'type' => 'rt', 'parent_id' => $zone->id]);
    }
}
