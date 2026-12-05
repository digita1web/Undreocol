<?php

namespace Tests\Feature;

use App\Models\Customer;
use App\Models\User;
use Database\Seeders\PamsimasSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * La página pública nunca muestra datos personales de los suscriptores (Ley 1581): ni
 * nombres, ni direcciones, ni códigos, ni celulares o correos, ni quién debe. Solo cifras
 * por zona. El detalle por suscriptor es solo para el administrador, en otra ruta.
 */
class PublicPrivacyTest extends TestCase
{
    use RefreshDatabase;

    public function test_public_endpoints_never_expose_subscriber_personal_data(): void
    {
        $this->seed(PamsimasSeeder::class);
        $customer = Customer::query()->whereHas('bills')->firstOrFail();
        // Nombre y dirección únicos (en la demo un suscriptor se llama igual que un miembro de la junta, que sí es público).
        $customer->forceFill(['name' => 'Suscriptora Privada Zeta', 'address' => 'Vereda Reservada 77', 'contact_phone' => '3001234567', 'contact_email' => 'privado@correo.com', 'contact_consent_at' => now()])->save();
        $bill = $customer->bills()->firstOrFail();
        $admin = User::query()->where('role', 'admin')->firstOrFail();
        $token = $admin->createToken('prueba')->plainTextToken;
        $periodo = "month={$bill->period_month}&year={$bill->period_year}";

        foreach ([
            "/api/publik/transparency?{$periodo}&include_customers=1",
            '/api/publik/summary', '/api/publik/faqs', '/api/publik/map', '/api/publik/profile',
        ] as $url) {
            // Peor caso: alguien la llama con un token de administrador y pidiendo el detalle.
            foreach ([[], ['Authorization' => "Bearer {$token}"]] as $cabeceras) {
                $cuerpo = $this->getJson($url, $cabeceras)->assertOk()->getContent();
                foreach ([$customer->name, $customer->address, $customer->customer_code, '3001234567', 'privado@correo.com', 'customer_name'] as $dato) {
                    $this->assertStringNotContainsString((string) $dato, $cuerpo, "{$url} expone «{$dato}»");
                }
            }
        }

        // El administrador sí ve el detalle, en su ruta protegida.
        $this->getJson("/api/admin/transparency?{$periodo}&include_customers=1", ['Authorization' => "Bearer {$token}"])
            ->assertOk()->assertSee($customer->name);
    }
}
