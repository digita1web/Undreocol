<?php

namespace App\Http\Requests\Api\Admin;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateCustomerRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        foreach (['document_number', 'meter_serial'] as $campo) {
            if (is_string($this->input($campo))) {
                $this->merge([$campo => preg_replace('/\D+/', '', $this->input($campo)) ?: null]);
            }
        }
    }

    public function messages(): array
    {
        return [
            'document_number.regex' => 'La cédula debe tener de 5 a 11 dígitos.',
            'document_number.unique' => 'Esa cédula ya es de otro suscriptor.',
            'meter_serial.regex' => 'La serie del medidor debe tener de 6 a 14 dígitos.',
            'meter_serial.unique' => 'Ese medidor ya es de otro suscriptor.',
        ];
    }

    public function rules(): array
    {
        $customerId = $this->route('customer')?->id;

        return [
            // Los suscriptores viejos pueden no tenerla; si se escribe, debe ser válida y única.
            'document_number' => ['sometimes', 'nullable', 'regex:/^\d{5,11}$/', Rule::unique('customers', 'document_number')->ignore($customerId)],
            'lote' => ['sometimes', 'nullable', 'string', 'max:30'],
            'meter_manufactured_on' => ['sometimes', 'nullable', 'date', 'before_or_equal:today'],
            'meter_serial' => ['sometimes', 'nullable', 'regex:/^\d{6,14}$/', Rule::unique('customers', 'meter_serial')->ignore($customerId)],
            'contact_phone' => ['nullable', 'string', 'max:20'],
            'contact_email' => ['nullable', 'email:rfc', 'max:120'],
            'office_consent' => ['nullable', 'boolean'],
            'address' => ['sometimes', 'required', 'string'],
            'customer_code' => ['sometimes', 'required', 'string', 'max:50', Rule::unique('customers', 'customer_code')->ignore($customerId)],
            'dusun_id' => ['nullable', 'exists:regions,id'],
            'joined_at' => ['nullable', 'date'],
            'name' => ['sometimes', 'required', 'string', 'max:255'],
            'rt_id' => ['nullable', 'exists:regions,id'],
            'status' => ['sometimes', 'required', 'in:aktif,menunggak,nonaktif'],
        ];
    }
}
