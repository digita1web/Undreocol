<?php

namespace Tests\Feature;

use App\Models\Bill;
use App\Models\CashAccount;
use App\Models\CashTransaction;
use App\Models\Customer;
use App\Models\Payment;
use App\Models\Receipt;
use App\Models\Setting;
use App\Models\User;
use Database\Seeders\PamsimasSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Payments received at the office (Nequi, Daviplata, transfer; cash if
 * enabled) and registered by the administrator.
 */
class OfficePaymentTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;

    private User $officer;

    private int $keySeq = 0;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        $this->seed(PamsimasSeeder::class);
        $this->admin = User::query()->where('role', 'admin')->firstOrFail();
        $this->officer = User::query()->where('role', 'petugas')->firstOrFail();
    }

    /** Officer reads the meter, admin prints the receipt: the bill is payable. */
    private function printedBill(int $month = 9, int $year = 2026, bool $print = true): Bill
    {
        $customer = Customer::query()
            ->whereIn('rt_id', $this->officer->assignedRegions()->pluck('regions.id'))
            ->whereIn('status', ['aktif', 'menunggak'])
            ->whereDoesntHave('meterReadings')
            ->firstOrFail();

        Sanctum::actingAs($this->officer);
        $this->postJson('/api/petugas/meter-readings', [
            'current_meter' => 215, 'customer_id' => $customer->id,
            'period_month' => $month, 'period_year' => $year, 'previous_meter' => 200,
        ])->assertCreated();
        $receipt = Receipt::query()->where('customer_id', $customer->id)->where('period_month', $month)->where('period_year', $year)->firstOrFail();

        Sanctum::actingAs($this->admin);
        if ($print) {
            $this->withHeader('Idempotency-Key', 'print-'.$receipt->id)
                ->postJson('/api/admin/receipts/batches', [
                    'officer_id' => $this->officer->id,
                    'period' => sprintf('%04d-%02d', $year, $month),
                    'receipt_ids' => [$receipt->id],
                ])->assertCreated();
        }

        return Bill::findOrFail($receipt->bill_id);
    }

    private function pay(array $data, ?UploadedFile $proof = null)
    {
        Sanctum::actingAs($this->admin);

        return $this->withHeaders(['Accept' => 'application/json', 'Idempotency-Key' => 'pay-'.(++$this->keySeq)])
            ->post('/api/admin/payments', $proof ? [...$data, 'proof' => $proof] : $data);
    }

    public function test_admin_registers_nequi_payment_and_it_is_final_immediately(): void
    {
        $bill = $this->printedBill();
        $account = CashAccount::query()->where('type', 'nequi')->firstOrFail();
        $before = (float) $account->current_balance;
        $due = $bill->amountDue(now());

        $this->pay(['bill_id' => $bill->id, 'method' => 'nequi', 'reference' => 'M123456', 'paid_at' => now()->toDateString()])
            ->assertCreated()
            ->assertJsonPath('data.status', 'verified')
            ->assertJsonPath('data.method_label', 'Nequi')
            ->assertJsonPath('data.reference', 'M123456');

        $this->assertSame('lunas', $bill->fresh()->payment_status);
        $this->assertEqualsWithDelta($before + $due, (float) $account->fresh()->current_balance, 0.01);
        $payment = Payment::query()->where('bill_id', $bill->id)->firstOrFail();
        $this->assertSame($this->admin->id, $payment->registered_by);
        $this->assertNull($payment->officer_id);
        $this->assertSame(1, CashTransaction::query()->where('reference_type', $payment->getMorphClass())->where('reference_id', $payment->id)->where('type', 'income')->count());

        $this->pay(['bill_id' => $bill->id, 'method' => 'daviplata', 'reference' => 'D1'])
            ->assertUnprocessable()->assertJsonPath('message', 'Esta factura ya está pagada.');
    }

    public function test_digital_methods_require_a_unique_reference_per_method(): void
    {
        $bill = $this->printedBill(9, 2026);
        $other = $this->printedBill(10, 2026);

        $this->pay(['bill_id' => $bill->id, 'method' => 'transferencia'])
            ->assertUnprocessable()->assertJsonPath('message', 'Escriba el número de comprobante de la transferencia.');

        $this->pay(['bill_id' => $bill->id, 'method' => 'nequi', 'reference' => 'REF-1'])->assertCreated();
        $this->pay(['bill_id' => $other->id, 'method' => 'nequi', 'reference' => 'REF-1'])
            ->assertUnprocessable()->assertJsonPath('message', 'Ese número de comprobante ya fue registrado para Nequi.');
        // Same number on a different method is a different transaction.
        $this->pay(['bill_id' => $other->id, 'method' => 'daviplata', 'reference' => 'REF-1'])->assertCreated();
    }

    public function test_cash_is_disabled_by_default_and_can_be_enabled_in_settings(): void
    {
        $bill = $this->printedBill();

        $this->pay(['bill_id' => $bill->id, 'method' => 'tunai'])
            ->assertUnprocessable()->assertJsonPath('message', 'Ese medio de pago no está habilitado en Ajustes.');

        Setting::query()->updateOrCreate(['key' => 'payment_methods'], ['value' => ['tunai' => true]]);

        $this->pay(['bill_id' => $bill->id, 'method' => 'tunai'])->assertCreated()->assertJsonPath('data.method_label', 'Efectivo');
    }

    public function test_receipt_must_be_printed_before_charging(): void
    {
        $bill = $this->printedBill(9, 2026, print: false);

        $this->pay(['bill_id' => $bill->id, 'method' => 'nequi', 'reference' => 'X1'])
            ->assertUnprocessable()
            ->assertJsonPath('message', 'Primero imprima el recibo de esta factura (o reimprímalo si se corrigió la lectura).');
    }

    public function test_late_fee_depends_on_the_date_the_money_was_received(): void
    {
        $bill = $this->printedBill(9, 2026);
        $lateFee = (float) (Setting::remember('late_fee') ?? 2000);
        $due = $bill->dueDateFor();

        $this->pay(['bill_id' => $bill->id, 'method' => 'nequi', 'reference' => 'ON-TIME', 'paid_at' => $due->toDateString()])->assertCreated()
            ->assertJsonPath('data.amount', (int) round((float) $bill->total_amount));

        $late = $this->printedBill(10, 2026);
        $this->pay(['bill_id' => $late->id, 'method' => 'nequi', 'reference' => 'LATE', 'paid_at' => $late->dueDateFor()->addDay()->toDateString()])->assertCreated()
            ->assertJsonPath('data.amount', (int) round((float) $late->total_amount + $lateFee));
    }

    public function test_future_payment_date_is_rejected(): void
    {
        $bill = $this->printedBill();

        $this->pay(['bill_id' => $bill->id, 'method' => 'nequi', 'reference' => 'F1', 'paid_at' => now()->addDay()->toDateString()])
            ->assertUnprocessable()->assertJsonValidationErrors('paid_at');
    }

    public function test_void_annuls_income_reopens_bill_and_frees_the_reference(): void
    {
        $bill = $this->printedBill(9, 2026);
        $account = CashAccount::query()->where('type', 'nequi')->firstOrFail();
        $before = (float) $account->current_balance;
        $paymentId = $this->pay(['bill_id' => $bill->id, 'method' => 'nequi', 'reference' => 'WRONG-BILL', 'paid_at' => '2026-09-10'])
            ->assertCreated()->json('data.id');

        $this->withHeader('Idempotency-Key', 'void-1')->postJson("/api/admin/payments/{$paymentId}/void", ['reason' => 'Se registró en otra factura'])
            ->assertOk()->assertJsonPath('data.status', 'voided')->assertJsonPath('data.reference', null);

        $this->assertSame('belum_lunas', $bill->fresh()->payment_status);
        $this->assertEqualsWithDelta($before, (float) $account->fresh()->current_balance, 0.01);
        $this->assertSame('voided', CashTransaction::query()->where('reference_id', $paymentId)->where('type', 'income')->value('status'));
        $this->assertStringContainsString('WRONG-BILL', Payment::findOrFail($paymentId)->note);

        // The voided income no longer counts in the monthly report.
        $this->getJson('/api/admin/reports/monthly?period=2026-09')->assertOk()
            ->assertJsonMissing(['description' => CashTransaction::query()->where('reference_id', $paymentId)->value('description')]);

        // Same voucher can now be registered on the right bill.
        $this->pay(['bill_id' => $bill->id, 'method' => 'nequi', 'reference' => 'WRONG-BILL'])->assertCreated();
    }

    public function test_proof_is_private_and_only_admin_can_download_it(): void
    {
        $bill = $this->printedBill();
        $paymentId = $this->pay(['bill_id' => $bill->id, 'method' => 'transferencia', 'reference' => 'T-77'], UploadedFile::fake()->image('comprobante.jpg'))
            ->assertCreated()->assertJsonPath('data.has_proof', true)->json('data.id');

        $path = Payment::findOrFail($paymentId)->proof_path;
        Storage::disk('local')->assertExists($path);

        $this->get("/api/admin/payments/{$paymentId}/proof")->assertOk();
        Sanctum::actingAs($this->officer);
        $this->getJson("/api/admin/payments/{$paymentId}/proof")->assertForbidden();
    }

    public function test_officers_cannot_collect_payments_anymore(): void
    {
        $bill = $this->printedBill();

        Sanctum::actingAs($this->officer);
        $this->postJson('/api/petugas/payments', ['bill_id' => $bill->id, 'method' => 'tunai'])->assertNotFound();
        $this->postJson('/api/petugas/deposits', [])->assertNotFound();
        $this->withHeader('Idempotency-Key', 'officer-try')->postJson('/api/admin/payments', ['bill_id' => $bill->id, 'method' => 'nequi', 'reference' => 'Z'])->assertForbidden();
    }

    public function test_payable_search_and_monthly_list(): void
    {
        $bill = $this->printedBill(9, 2026);
        $code = $bill->customer->customer_code;

        $this->getJson('/api/admin/payments/payable?search='.urlencode($code))->assertOk()
            ->assertJsonPath('data.0.bill_id', $bill->id)
            ->assertJsonPath('data.0.receipt_printed', true)
            ->assertJsonPath('methods.0.code', 'nequi');

        $this->pay(['bill_id' => $bill->id, 'method' => 'daviplata', 'reference' => 'DV-9', 'paid_at' => '2026-09-12'])->assertCreated();

        $this->getJson('/api/admin/payments?period=2026-09')->assertOk()
            ->assertJsonPath('data.0.customer_code', $code)
            ->assertJsonPath('summary.daviplata', (int) round((float) $bill->total_amount));
        $this->getJson('/api/admin/payments/payable?search='.urlencode($code))->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_settings_require_at_least_one_enabled_method(): void
    {
        Sanctum::actingAs($this->admin);
        $payload = ['settings' => [
            'base_tariff' => ['admin_fee' => 5000, 'water_rate_per_m3' => 1500],
            'billing_period' => ['due_day' => 15, 'month' => 11, 'year' => 2026],
            'late_fee' => 2000,
            'receipt_signatory' => ['name' => 'X', 'title' => 'Y'],
            'payment_methods' => ['nequi' => false, 'daviplata' => false, 'transferencia' => false, 'tunai' => false],
        ]];

        $this->patchJson('/api/admin/settings', $payload)->assertUnprocessable()->assertJsonValidationErrors('settings.payment_methods');

        $payload['settings']['payment_methods'] = ['tunai' => true, 'daviplata' => false];
        $this->patchJson('/api/admin/settings', $payload)->assertOk()
            ->assertJsonPath('data.payment_methods.1.code', 'daviplata')
            ->assertJsonPath('data.payment_methods.1.enabled', false)
            ->assertJsonPath('data.payment_methods.3.enabled', true);
    }

    public function test_officer_detail_reports_readings_instead_of_collections(): void
    {
        $bill = $this->printedBill(9, 2026);
        Setting::query()->updateOrCreate(['key' => 'billing_period'], ['value' => ['month' => 9, 'year' => 2026, 'due_day' => 25]]);

        Sanctum::actingAs($this->admin);
        $this->getJson("/api/admin/officers/{$this->officer->id}")->assertOk()
            ->assertJsonPath('data.summary.recorded_readings', 1)
            ->assertJsonPath('data.readings.0.customer_code', $bill->customer->customer_code)
            ->assertJsonPath('data.readings.0.usage', 15)
            ->assertJsonPath('data.readings.0.period', '2026-09');
    }
}
