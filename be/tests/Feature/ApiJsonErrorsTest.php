<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** La API contesta siempre en JSON (401/404), también para un cliente que no manda «Accept». */
class ApiJsonErrorsTest extends TestCase
{
    use RefreshDatabase;

    public function test_an_unauthenticated_api_request_without_accept_gets_a_json_401_not_a_500(): void
    {
        foreach (['/api/petugas/account', '/api/auth/me', '/api/admin/license'] as $ruta) {
            $r = $this->call('GET', $ruta);
            $r->assertStatus(401);
            $this->assertStringContainsString('application/json', (string) $r->headers->get('Content-Type'), $ruta);
        }
    }

    public function test_an_unknown_api_route_is_a_json_404(): void
    {
        $r = $this->call('GET', '/api/no-existe');
        $r->assertStatus(404);
        $this->assertStringContainsString('application/json', (string) $r->headers->get('Content-Type'));
    }
}
