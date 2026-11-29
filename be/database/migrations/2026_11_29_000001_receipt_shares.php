<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Registro de recibos enviados por el lector desde su celular (WhatsApp o correo).
 *
 * El celular abre WhatsApp o el correo con el recibo escrito; el envío real lo
 * hace la app del lector. Aquí queda la constancia: quién, a quién (enmascarado),
 * por qué canal, de qué periodo y cuándo. Una fila por envío, con el UUID que
 * genera el celular: reenviarla desde la cola nunca la duplica.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('receipt_shares', function (Blueprint $table) {
            $table->id();
            $table->uuid('client_uuid')->unique();
            $table->foreignId('customer_id')->constrained()->cascadeOnDelete();
            $table->foreignId('officer_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('bill_id')->nullable()->constrained()->nullOnDelete();
            $table->string('period', 7); // AAAA-MM
            $table->string('channel', 10); // whatsapp | email
            $table->string('destination_masked', 80);
            $table->decimal('amount', 12, 2)->nullable();
            $table->timestamp('shared_at');
            $table->timestamps();
            $table->index(['customer_id', 'shared_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('receipt_shares');
    }
};
