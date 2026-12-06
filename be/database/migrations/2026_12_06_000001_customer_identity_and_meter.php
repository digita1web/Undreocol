<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Identidad del suscriptor y de su medidor.
 *
 * - document_number: cédula (solo dígitos). Única. Dato personal: solo la ve la oficina,
 *   nunca la página pública, el recibo ni el WhatsApp.
 * - lote: el lote dentro de la manzana (la manzana y el barrio salen de rt_id).
 * - meter_serial: serie impresa en el medidor («26 012680» se guarda «26012680»). Única:
 *   el lector la escanea o la escribe y la app abre ese suscriptor.
 * - meter_manufactured_on: fecha de fabricación impresa encima de la serie (sirve para
 *   saber qué medidores ya toca cambiar).
 * - client_uuid: id que genera el celular al registrar un suscriptor en campo; reenviar
 *   el registro desde la cola nunca lo duplica.
 * SQLite permite varios NULL en un índice único: los suscriptores viejos quedan sin dato.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('customers', function (Blueprint $table) {
            $table->string('document_number', 20)->nullable()->unique();
            $table->string('lote', 30)->nullable();
            $table->string('meter_serial', 20)->nullable()->unique();
            $table->date('meter_manufactured_on')->nullable();
            $table->uuid('client_uuid')->nullable()->unique();
        });
    }

    public function down(): void
    {
        Schema::table('customers', function (Blueprint $table) {
            $table->dropUnique(['document_number']);
            $table->dropUnique(['meter_serial']);
            $table->dropUnique(['client_uuid']);
            $table->dropColumn(['document_number', 'lote', 'meter_serial', 'meter_manufactured_on', 'client_uuid']);
        });
    }
};
