<?php
// Parte de pruebas/probar.sh: el sistema del acueducto (Laravel, base SQLite temporal) se
// activa con correo y contraseña contra el servidor local y luego renueva.
//   php sistema.php <servidor> <llave pública de prueba> <correo> <contraseña>
[, $servidor, $publica, $correo, $contrasena] = $argv;
require __DIR__.'/../../be/vendor/autoload.php';
$app = require __DIR__.'/../../be/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
config(['licencia.claves_publicas' => [$publica], 'licencia.servidor' => $servidor, 'licencia.exigir' => true]);
Illuminate\Support\Facades\Artisan::call('migrate', ['--force' => true]);
Illuminate\Support\Facades\Artisan::call('db:seed', ['--class' => 'PamsimasSeeder', '--force' => true]);
$enLinea = app(App\Services\LicenseOnlineService::class);
$estado = $enLinea->activate($correo, $contrasena);
$admin = App\Models\User::query()->where('role', 'admin')->orderBy('id')->first();
echo $estado['estado'].'|'.$estado['acueducto'].'|'.$estado['cuenta'].'|'.$admin->email.'|'.(Illuminate\Support\Facades\Hash::check($contrasena, $admin->password) ? 'clave_ok' : 'clave_mal')."\n";
$estado = $enLinea->renew();
echo 'renovado|'.$estado['vence'].'|'.($estado['ultima_renovacion'] ? 'si' : 'no')."\n";
config(['licencia.equipo' => 'OTRO-PC']);
echo 'copiado|'.app(App\Services\LicenseService::class)->status()['estado']."\n";
