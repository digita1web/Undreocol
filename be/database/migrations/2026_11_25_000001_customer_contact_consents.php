<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Datos de contacto del suscriptor y su autorización (Ley 1581 de 2012).
 *
 * - customers.contact_phone / contact_email: a dónde se envía el recibo. Solo
 *   existen mientras haya una autorización vigente; al retirarla se borran.
 * - customers.contact_consent_at: copia de la fecha de la autorización vigente.
 *   Evita consultar otra tabla por cada suscriptor de la ruta del lector.
 * - customer_consents: la prueba. Una fila por autorización tomada en campo,
 *   con el id (UUID) que genera el celular, así reenviarla nunca la duplica.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('customers', function (Blueprint $table) {
            $table->string('contact_phone', 15)->nullable();
            $table->string('contact_email', 120)->nullable();
            $table->timestamp('contact_consent_at')->nullable();
        });

        Schema::create('customer_consents', function (Blueprint $table) {
            $table->id();
            $table->uuid('client_uuid')->unique();
            $table->foreignId('customer_id')->constrained()->cascadeOnDelete();
            $table->foreignId('officer_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('text_version', 20);
            $table->string('method', 10); // signature | verbal
            $table->string('witness_name', 120)->nullable();
            $table->string('signature_path')->nullable();
            $table->string('phone', 15)->nullable();
            $table->string('email', 120)->nullable();
            $table->timestamp('accepted_at');
            $table->timestamp('revoked_at')->nullable();
            $table->foreignId('revoked_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['customer_id', 'revoked_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('customer_consents');
        Schema::table('customers', function (Blueprint $table) {
            $table->dropColumn(['contact_phone', 'contact_email', 'contact_consent_at']);
        });
    }
};
