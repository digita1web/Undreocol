<?php

use App\Http\Controllers\Api\Admin\AccountController;
use App\Http\Controllers\Api\Admin\CashController;
use App\Http\Controllers\Api\Admin\CustomerController;
use App\Http\Controllers\Api\Admin\DashboardController;
use App\Http\Controllers\Api\Admin\DepositController;
use App\Http\Controllers\Api\Admin\ExpenseController;
use App\Http\Controllers\Api\Admin\OfficerController;
use App\Http\Controllers\Api\Admin\PeriodController;
use App\Http\Controllers\Api\Admin\ProfileController;
use App\Http\Controllers\Api\Admin\PublicMapController;
use App\Http\Controllers\Api\Admin\ReceiptController;
use App\Http\Controllers\Api\Admin\RegionController;
use App\Http\Controllers\Api\Admin\ReportController;
use App\Http\Controllers\Api\Admin\SettingController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\HealthController;
use App\Http\Controllers\Api\Petugas\AccountController as PetugasAccountController;
use App\Http\Controllers\Api\Petugas\CustomerController as PetugasCustomerController;
use App\Http\Controllers\Api\Petugas\DashboardController as PetugasDashboardController;
use App\Http\Controllers\Api\Admin\MeterReadingConflictController;
use App\Http\Controllers\Api\Admin\OfficePaymentController;
use App\Http\Controllers\Api\Admin\LicenseController;
use App\Http\Controllers\Api\Petugas\MeterReadingController;
use App\Http\Controllers\Api\Petugas\ConsentController as PetugasConsentController;
use App\Http\Controllers\Api\Petugas\ReceiptShareController;
use App\Http\Controllers\Api\Admin\CustomerConsentController;
use App\Http\Controllers\Api\Publik\ContentController;
use App\Http\Controllers\Api\Publik\TransparencyController;
use Illuminate\Support\Facades\Route;

Route::get('/health', HealthController::class);

Route::post('/auth/login', [AuthController::class, 'login'])->middleware('throttle:ingreso');
// (Se quitaron /auth/otp/*: el código por correo nunca llegaba porque los PC no envían correo;
// la recuperación es /auth/recuperar con la cuenta del acueducto. Menos puertas abiertas.)
Route::post('/auth/emparejar', [AuthController::class, 'pair'])->middleware('throttle:emparejar');
Route::post('/auth/recuperar', [\App\Http\Controllers\Api\AccountRecoveryController::class, 'recover'])->middleware('throttle:recuperar');

Route::prefix('publik')->group(function () {
    Route::get('/summary', [ContentController::class, 'summary']);
    Route::get('/faqs', [ContentController::class, 'faqs']);
    Route::get('/map', [PublicMapController::class, 'show']);
    Route::get('/profile', [ProfileController::class, 'show']);
    Route::get('/transparency', TransparencyController::class);
});

Route::middleware('auth:sanctum')->group(function () {
    Route::get('/auth/me', [AuthController::class, 'me']);
    Route::post('/auth/logout', [AuthController::class, 'logout']);
    Route::post('/auth/change-password', [AuthController::class, 'changePassword'])->middleware('throttle:cuenta');

    // Everything below requires a password that is not temporary/default.
    // Without a valid license the system is read-only (EnsureLicenseActive).
    Route::prefix('admin')->middleware(['password.changed', 'role:admin', 'license'])->group(function () {
        Route::get('/license', [LicenseController::class, 'show']);
        Route::put('/license', [LicenseController::class, 'update'])->middleware('throttle:licencia');
        Route::post('/license/activar', [LicenseController::class, 'activate'])->middleware('throttle:licencia');
        Route::post('/license/renovar', [LicenseController::class, 'renew'])->middleware('throttle:licencia');
        Route::get('/actualizaciones', [\App\Http\Controllers\Api\Admin\UpdateController::class, 'show']);
        Route::post('/actualizaciones/buscar', [\App\Http\Controllers\Api\Admin\UpdateController::class, 'search'])->middleware('throttle:actualizaciones');
        Route::post('/actualizaciones/aplicar', [\App\Http\Controllers\Api\Admin\UpdateController::class, 'apply'])->middleware('throttle:actualizaciones');
        Route::post('/actualizaciones/descargar', [\App\Http\Controllers\Api\Admin\UpdateController::class, 'download'])->middleware('throttle:200,1');
        Route::put('/actualizaciones', [\App\Http\Controllers\Api\Admin\UpdateController::class, 'update']);
        Route::get('/account', [AccountController::class, 'show']);
        Route::patch('/account', [AccountController::class, 'update']);
        Route::get('/dashboard', DashboardController::class);
        Route::get('/transparency', TransparencyController::class);
        Route::apiResource('/customers', CustomerController::class);
        Route::delete('/customers/{customer}/consent', [CustomerConsentController::class, 'destroy']);
        Route::get('/regions', [RegionController::class, 'index']);
        Route::get('/regions/parents', [RegionController::class, 'parents']);
        Route::post('/regions', [RegionController::class, 'store']);
        Route::apiResource('/officers', OfficerController::class);
        Route::get('/emparejamiento', [OfficerController::class, 'pairingMode']);
        Route::post('/officers/{officer}/pairing-code', [OfficerController::class, 'pairingCode'])->middleware('throttle:cuenta');
        Route::post('/officers/{officer}/reset-password', [OfficerController::class, 'resetPassword'])->middleware('idempotent');
        Route::get('/receipts', [ReceiptController::class, 'index']);
        Route::post('/receipts/cancel', [ReceiptController::class, 'cancelReceipt'])->middleware('idempotent');
        Route::patch('/meter-readings/{meterReading}', [ReceiptController::class, 'updateMeterReading']);
        Route::get('/meter-readings/{meterReading}/photo', [ReceiptController::class, 'meterReadingPhoto']);
        Route::get('/meter-reading-conflicts', [MeterReadingConflictController::class, 'index']);
        Route::get('/meter-reading-conflicts/{conflict}/photo', [MeterReadingConflictController::class, 'photo']);
        Route::post('/meter-reading-conflicts/{conflict}/accept', [MeterReadingConflictController::class, 'accept'])->middleware('idempotent');
        Route::post('/meter-reading-conflicts/{conflict}/discard', [MeterReadingConflictController::class, 'discard'])->middleware('idempotent');
        Route::post('/receipts/batch-print', [ReceiptController::class, 'store'])->middleware('idempotent');
        Route::post('/receipts/batches', [ReceiptController::class, 'store'])->middleware('idempotent');
        Route::get('/receipts/batches/{batch}', [ReceiptController::class, 'showBatch']);
        Route::get('/receipts/batches/{batch}/pdf', [ReceiptController::class, 'downloadPdf']);
        Route::post('/receipts/batches/{batch}/pdf', [ReceiptController::class, 'regeneratePdf']);
        Route::get('/periods', PeriodController::class);
        Route::get('/payments', [OfficePaymentController::class, 'index']);
        Route::get('/payments/payable', [OfficePaymentController::class, 'payable']);
        Route::post('/payments', [OfficePaymentController::class, 'store'])->middleware('idempotent');
        Route::post('/payments/{payment}/void', [OfficePaymentController::class, 'void'])->middleware('idempotent');
        Route::get('/payments/{payment}/proof', [OfficePaymentController::class, 'proof']);
        Route::get('/deposits', [DepositController::class, 'index']);
        Route::get('/deposits/stats', [DepositController::class, 'stats']);
        Route::get('/deposits/{deposit}', [DepositController::class, 'show']);
        Route::post('/deposits/{deposit}/verify', [DepositController::class, 'verify'])->middleware('idempotent');
        Route::patch('/deposits/{deposit}/payments/{payment}', [DepositController::class, 'updatePaymentStatus'])->middleware('idempotent');
        Route::post('/deposits/{deposit}/payments/{payment}/reject', [DepositController::class, 'rejectPayment'])->middleware('idempotent');
        Route::get('/cash-accounts', [CashController::class, 'index']);
        Route::get('/cash-transactions', [CashController::class, 'transactions']);
        Route::post('/cash-transactions/income', [CashController::class, 'income'])->middleware('idempotent');
        Route::post('/cash-transactions/transfer', [CashController::class, 'transfer'])->middleware('idempotent');
        Route::apiResource('/expenses', ExpenseController::class)->only(['index', 'store', 'update']);
        Route::post('/expenses/{expense}/post', [ExpenseController::class, 'post'])->middleware('idempotent');
        Route::post('/expenses/{expense}/void', [ExpenseController::class, 'void'])->middleware('idempotent');
        Route::get('/reports', [ReportController::class, 'index']);
        Route::get('/reports/monthly', [ReportController::class, 'monthly']);
        Route::post('/reports', [ReportController::class, 'store']);
        Route::get('/settings', [SettingController::class, 'index']);
        Route::patch('/settings', [SettingController::class, 'update']);
        Route::post('/settings/receipt-logo', [SettingController::class, 'uploadReceiptLogo']);
        Route::delete('/settings/receipt-logo', [SettingController::class, 'deleteReceiptLogo']);
        Route::post('/settings/faqs', [SettingController::class, 'storeFaq']);
        Route::put('/settings/faqs', [SettingController::class, 'replaceFaqs']);
        Route::get('/profile', [ProfileController::class, 'show']);
        Route::patch('/profile', [ProfileController::class, 'update']);
        Route::get('/public-map', [PublicMapController::class, 'show']);
        Route::patch('/public-map', [PublicMapController::class, 'update']);
    });

    Route::prefix('petugas')->middleware(['password.changed', 'role:petugas', 'license'])->group(function () {
        Route::get('/account', [PetugasAccountController::class, 'show']);
        Route::get('/dashboard', PetugasDashboardController::class);
        Route::get('/customers', [PetugasCustomerController::class, 'index']);
        Route::post('/meter-readings', [MeterReadingController::class, 'store']);
        Route::post('/meter-readings/sync', [MeterReadingController::class, 'sync'])->middleware('throttle:60,1');
        Route::post('/meter-readings/photo', [MeterReadingController::class, 'photo'])->middleware('throttle:120,1');
        Route::post('/consents', [PetugasConsentController::class, 'store'])->middleware('throttle:60,1');
        Route::post('/customers', [\App\Http\Controllers\Api\Petugas\FieldRegistrationController::class, 'store'])->middleware('throttle:60,1');
        Route::post('/meters/assign', [\App\Http\Controllers\Api\Petugas\FieldRegistrationController::class, 'assignMeter'])->middleware('throttle:60,1');
        Route::post('/receipt-shares', [ReceiptShareController::class, 'store'])->middleware('throttle:120,1');
        // Payments are received at the office (admin), not collected in the field.
    });
});
