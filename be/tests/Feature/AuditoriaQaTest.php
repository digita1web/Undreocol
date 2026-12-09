<?php

namespace Tests\Feature;

use App\Models\CashAccount;
use App\Models\Customer;
use App\Models\Expense;
use App\Models\Region;
use App\Models\User;
use Database\Seeders\PamsimasSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Correcciones de la auditoría QA (2026-12-08). Cada prueba reproduce un hallazgo real
 * encontrado con Playwright y deja fijo el comportamiento correcto.
 */
class AuditoriaQaTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PamsimasSeeder::class);
        $this->admin = User::query()->where('role', 'admin')->firstOrFail();
        RateLimiter::clear('');
    }

    private function conLlave(): self
    {
        return $this->withHeader('Idempotency-Key', (string) Str::uuid());
    }

    private function caja(): CashAccount
    {
        return CashAccount::query()->orderBy('id')->firstOrFail();
    }

    /** H-9: los mensajes de validación salían en inglés («The paid at field must be…»). */
    public function test_validation_messages_for_future_dates_are_in_spanish(): void
    {
        Sanctum::actingAs($this->admin);
        $respuesta = $this->conLlave()->postJson('/api/admin/payments', ['bill_id' => 1, 'method' => 'nequi', 'reference' => 'NQ-1', 'paid_at' => now()->addDays(2)->toDateString()])
            ->assertStatus(422);
        $mensaje = $respuesta->json('errors.paid_at.0');
        $this->assertSame('La fecha en que se recibió el dinero no puede ser una fecha futura.', $mensaje);
        $this->assertDoesNotMatchRegularExpression('/must be|field/i', json_encode($respuesta->json('errors')));
    }

    /** H-3: el servidor aceptaba gastos y movimientos de caja con fecha futura. */
    public function test_expenses_and_cash_movements_cannot_be_dated_in_the_future(): void
    {
        Sanctum::actingAs($this->admin);
        $manana = now()->addDay()->toDateString();
        $this->postJson('/api/admin/expenses', ['amount' => 1000, 'cash_account_id' => $this->caja()->id, 'category' => 'Prueba', 'description' => 'Futuro', 'expense_date' => $manana, 'payment_method' => 'cash'])
            ->assertStatus(422)->assertJsonPath('errors.expense_date.0', 'La fecha del gasto no puede ser una fecha futura.');
        $this->conLlave()->postJson('/api/admin/cash-transactions/income', ['account_id' => $this->caja()->id, 'amount' => 1000, 'description' => 'Futuro', 'occurred_at' => $manana])
            ->assertStatus(422)->assertJsonValidationErrors('occurred_at');
        // Hoy (hora de Colombia) sí se acepta.
        $this->conLlave()->postJson('/api/admin/cash-transactions/income', ['account_id' => $this->caja()->id, 'amount' => 1000, 'description' => 'Hoy', 'occurred_at' => now()->toDateString()])
            ->assertCreated();
    }

    /** H-13: guardar un gasto sin saldo dejaba un borrador suelto (y otro por cada reintento). */
    public function test_saving_and_registering_an_expense_is_all_or_nothing(): void
    {
        Sanctum::actingAs($this->admin);
        $caja = $this->caja();
        $caja->update(['current_balance' => 5000]);
        $datos = ['amount' => 9000, 'cash_account_id' => $caja->id, 'category' => 'Repuestos', 'description' => 'Sin saldo', 'expense_date' => now()->toDateString(), 'payment_method' => 'cash', 'register_now' => true];

        $antes = Expense::query()->count();   // la base de pruebas trae gastos de ejemplo
        $this->postJson('/api/admin/expenses', $datos)->assertStatus(422)->assertJsonPath('message', "Saldo insuficiente en {$caja->name}.");
        $this->assertSame($antes, Expense::query()->count(), 'Quedó un borrador suelto aunque no se pudo registrar');
        $this->assertEquals(5000, (float) $caja->fresh()->current_balance);

        $this->postJson('/api/admin/expenses', [...$datos, 'amount' => 3000])->assertCreated()->assertJsonPath('data.status', 'posted');
        $this->assertEquals(2000, (float) $caja->fresh()->current_balance);
    }

    /** H-7: los ingresos fallidos bloqueaban 15 minutos «¿Olvidó su contraseña?» (contador compartido). */
    public function test_failed_logins_do_not_block_password_recovery_and_limits_are_per_user(): void
    {
        config(['licencia.servidor' => '']);
        for ($i = 1; $i <= 6; $i++) {
            $this->postJson('/api/auth/login', ['login' => 'admin', 'password' => "Mala-{$i}"]);
        }
        $this->postJson('/api/auth/recuperar', ['correo' => 'a@b.co', 'contrasena' => 'x'])
            ->assertStatus(422)->assertJsonPath('errors.correo.0', 'Este sistema no está conectado al servidor de licencias. Comuníquese con Mateo Castro.');

        // El límite de ingreso sigue existiendo para ese usuario…
        for ($i = 7; $i <= 10; $i++) {
            $this->postJson('/api/auth/login', ['login' => 'admin', 'password' => "Mala-{$i}"]);
        }
        $this->postJson('/api/auth/login', ['login' => 'admin', 'password' => 'Mala-11'])->assertStatus(429);
        // …pero no bloquea a otra persona de la misma oficina.
        $this->postJson('/api/auth/login', ['login' => 'otro_usuario', 'password' => 'Mala-1'])->assertStatus(422);
    }

    /** H-4: con un gasto anulado, las filas del informe no sumaban lo mismo que los totales. */
    public function test_monthly_report_rows_always_add_up_to_its_totals(): void
    {
        Sanctum::actingAs($this->admin);
        $caja = $this->caja();
        $this->conLlave()->postJson('/api/admin/cash-transactions/income', ['account_id' => $caja->id, 'amount' => 50000, 'description' => 'Recaudo', 'occurred_at' => now()->toDateString()])->assertCreated();
        $gasto = $this->postJson('/api/admin/expenses', ['amount' => 7000, 'cash_account_id' => $caja->id, 'category' => 'Repuestos', 'description' => 'Tubo', 'expense_date' => now()->toDateString(), 'payment_method' => 'cash', 'register_now' => true])->assertCreated()->json('data.id');
        $this->conLlave()->postJson("/api/admin/expenses/{$gasto}/void", ['reason' => 'Registrado por error'])->assertOk();

        $informe = $this->getJson('/api/admin/reports/monthly?period='.now()->format('Y-m'))->assertOk()->json('data');
        $ingresos = collect($informe['income_rows'])->sum('amount');
        $gastos = collect($informe['expense_rows'])->sum('amount');
        $this->assertSame($informe['cash']['income_from_verified_deposits'], $ingresos);
        $this->assertSame($informe['cash']['expense_amount'], $gastos);
        $this->assertSame($informe['cash']['opening_balance'] + $ingresos - $gastos, $informe['cash']['closing_balance']);
        // El gasto anulado sale como gasto y su reversión como ingreso: el saldo no cambia.
        $this->assertSame(7000, $gastos);
        $this->assertSame(57000, $ingresos);
    }

    /** R-3: un suscriptor guardado sin sector no se podía editar (el formulario no hallaba la zona). */
    public function test_the_sector_is_derived_from_the_block_when_missing(): void
    {
        Sanctum::actingAs($this->admin);
        $manzana = Region::query()->where('type', 'rt')->whereHas('parent')->firstOrFail();
        $sector = $manzana->parent->parent_id;
        $this->postJson('/api/admin/customers', ['name' => 'Sin sector', 'address' => 'Calle 1', 'rt_id' => $manzana->id, 'status' => 'aktif', 'document_number' => '75555555'])->assertCreated();
        $this->assertSame($sector, Customer::query()->where('document_number', '75555555')->value('dusun_id'));
    }

    /** H-5: el detalle trae lo necesario para retirar la autorización (Ley 1581) desde la oficina. */
    public function test_customer_detail_shows_consent_data_and_it_can_be_withdrawn(): void
    {
        Sanctum::actingAs($this->admin);
        $manzana = Region::query()->where('type', 'rt')->firstOrFail();
        $cliente = $this->postJson('/api/admin/customers', ['name' => 'Con datos', 'address' => 'Calle 2', 'rt_id' => $manzana->id, 'status' => 'aktif', 'document_number' => '76666666', 'contact_phone' => '3001112233', 'contact_email' => 'casa@correo.co', 'office_consent' => true])->assertCreated()->json('customer_code');
        $this->getJson("/api/admin/customers/{$cliente}")->assertOk()
            ->assertJsonPath('data.customer.contact_email', 'casa@correo.co')
            ->assertJsonPath('data.customer.contact_phone', '3001112233');
        $this->assertNotNull($this->getJson("/api/admin/customers/{$cliente}")->json('data.customer.contact_consent_at'));

        $this->deleteJson("/api/admin/customers/{$cliente}/consent")->assertOk();
        $this->getJson("/api/admin/customers/{$cliente}")->assertJsonPath('data.customer.contact_phone', null)->assertJsonPath('data.customer.contact_email', null);
        $this->assertDatabaseHas('activity_logs', ['action' => 'customer.consent.revoked']);
    }
}
