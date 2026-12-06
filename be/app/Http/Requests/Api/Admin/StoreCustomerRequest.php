<?php

namespace App\Http\Requests\Api\Admin;

use Illuminate\Foundation\Http\FormRequest;

class StoreCustomerRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** Cédula y serie se guardan solo con dígitos («1.023.456», «26 012680»). */
    protected function prepareForValidation(): void
    {
        foreach (['document_number', 'meter_serial'] as $campo) {
            if (is_string($this->input($campo))) {
                $this->merge([$campo => preg_replace('/\D+/', '', $this->input($campo)) ?: null]);
            }
        }
    }

    public function rules(): array
    {
        return [
            'address' => ['required', 'string'],
            'document_number' => ['required', 'regex:/^\d{5,11}$/', 'unique:customers,document_number'],
            'dusun_id' => ['nullable', 'exists:regions,id'],
            'joined_at' => ['nullable', 'date'],
            'lote' => ['nullable', 'string', 'max:30'],
            'meter_manufactured_on' => ['nullable', 'date', 'before_or_equal:today'],
            'meter_serial' => ['nullable', 'regex:/^\d{6,14}$/', 'unique:customers,meter_serial'],
            'name' => ['required', 'string', 'max:255'],
            'rt_id' => ['nullable', 'exists:regions,id'],
            'status' => ['required', 'in:aktif,menunggak,nonaktif'],
            // Celular WhatsApp tomado en la oficina: solo con la autorización del suscriptor (Ley 1581).
            'contact_phone' => ['nullable', 'string', 'max:20'],
            'contact_email' => ['nullable', 'email:rfc', 'max:120'],
            'office_consent' => ['nullable', 'boolean'],
        ];
    }

    public function messages(): array
    {
        return [
            'document_number.required' => 'La cédula es obligatoria.',
            'document_number.regex' => 'La cédula debe tener de 5 a 11 dígitos.',
            'document_number.unique' => 'Esa cédula ya es de otro suscriptor.',
            'meter_serial.regex' => 'La serie del medidor debe tener de 6 a 14 dígitos.',
            'meter_serial.unique' => 'Ese medidor ya es de otro suscriptor.',
        ];
    }
}
