<?php

namespace Tests\Feature;

use App\Models\Customer;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CustomerCodeGenerationTest extends TestCase
{
    use RefreshDatabase;

    public function test_next_customer_code_continues_the_sequence_regardless_of_legacy_separator(): void
    {
        Customer::create(['address' => 'Jl. Contoh 1', 'customer_code' => 'PAM 006', 'name' => 'Legacy Space Format']);
        Customer::create(['address' => 'Jl. Contoh 2', 'customer_code' => 'PAM 009', 'name' => 'Legacy Space Format Two']);

        $this->assertSame('SUS-010', Customer::nextCustomerCode());
    }

    public function test_new_prefix_continues_after_both_legacy_and_new_codes(): void
    {
        Customer::create(['address' => 'Calle 1', 'customer_code' => 'PAM-004', 'name' => 'Heredado']);
        Customer::create(['address' => 'Calle 2', 'customer_code' => 'SUS-012', 'name' => 'Nuevo']);

        $this->assertSame('SUS-013', Customer::nextCustomerCode());
    }

    public function test_next_customer_code_starts_at_one_when_no_customers_exist(): void
    {
        $this->assertSame('SUS-001', Customer::nextCustomerCode());
    }

    public function test_next_customer_code_ignores_unrelated_codes(): void
    {
        Customer::create(['address' => 'Jl. Contoh 1', 'customer_code' => 'LEGACY-999', 'name' => 'Unrelated Format']);

        $this->assertSame('SUS-001', Customer::nextCustomerCode());
    }
}
