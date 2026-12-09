<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\Auth\LoginRequest;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\PairingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use App\Support\PasswordPolicy;
use Illuminate\Support\Facades\Hash;

class AuthController extends Controller
{
    public function login(LoginRequest $request, AuditLogger $auditLogger): JsonResponse
    {
        $validated = $request->validated();
        $identifier = $validated['login'] ?? $validated['email'];
        $user = User::query()
            ->where('email', $identifier)
            ->orWhere('username', $identifier)
            ->first();

        if (! $user || $user->status !== 'aktif' || ! Hash::check($validated['password'], $user->password)) {
            return response()->json(['message' => 'Usuario/correo o contraseña incorrectos.'], 422);
        }

        $token = $user->createToken('pamsimas-api-token', [$user->role])->plainTextToken;
        $auditLogger->write($user, 'auth.login', 'Inicio de sesión exitoso.');

        return response()->json([
            'must_change_password' => (bool) $user->must_change_password,
            'token' => $token,
            'user' => $user->only(['id', 'name', 'username', 'email', 'phone', 'role', 'status', 'must_change_password']),
        ]);
    }

    /**
     * Entrada de la app del lector con el código del QR (de un solo uso, ver PairingService).
     * Responde igual que /auth/login. Solo lectores activos; el administrador entra con contraseña.
     */
    public function pair(Request $request, PairingService $pairing, AuditLogger $auditLogger): JsonResponse
    {
        $validated = $request->validate(['codigo' => ['required', 'string', 'max:64']]);
        $user = $pairing->redeem($validated['codigo']);

        if (! $user || $user->status !== 'aktif' || $user->role !== 'petugas') {
            return response()->json(['message' => 'El código no sirve: venció o ya se usó. Pídale al administrador uno nuevo.'], 422);
        }

        // Quien entra con el QR nunca supo la contraseña temporal: pedirle «la contraseña actual» para
        // cambiarla lo dejaría encerrado. La credencial de este celular es su sesión, y el administrador
        // puede anularla (nuevo código o restablecer la contraseña).
        if ($user->must_change_password) {
            $user->forceFill(['must_change_password' => false])->save();
        }
        $token = $user->createToken('pamsimas-api-token', [$user->role])->plainTextToken;
        $auditLogger->write($user, 'auth.pair', 'Celular emparejado con el código del administrador.');

        return response()->json([
            'must_change_password' => (bool) $user->must_change_password,
            'token' => $token,
            'user' => $user->only(['id', 'name', 'username', 'email', 'phone', 'role', 'status', 'must_change_password']),
        ]);
    }

    public function logout(Request $request): JsonResponse
    {
        app(AuditLogger::class)->write($request->user(), 'auth.logout', 'Cierre de sesión.');
        $request->user()?->currentAccessToken()?->delete();

        return response()->json(['message' => 'Sesión cerrada.']);
    }

    public function me(Request $request): JsonResponse
    {
        return response()->json([
            'data' => $request->user()?->only(['id', 'name', 'username', 'email', 'phone', 'role', 'status', 'must_change_password']),
        ]);
    }

    /**
     * Any logged-in user changes their own password. Required after a
     * temporary password (first login or admin reset). Other sessions of the
     * same user are closed.
     */
    public function changePassword(Request $request, AuditLogger $auditLogger): JsonResponse
    {
        $user = $request->user();
        $validated = $request->validate([
            'current_password' => ['required', 'string'],
            'password' => PasswordPolicy::rules($user),
        ]);

        if (! Hash::check($validated['current_password'], $user->password)) {
            throw ValidationException::withMessages(['current_password' => ['La contraseña actual no es correcta.']]);
        }
        if (Hash::check($validated['password'], $user->password)) {
            throw ValidationException::withMessages(['password' => ['La nueva contraseña debe ser diferente de la actual.']]);
        }

        $user->forceFill(['must_change_password' => false, 'password' => Hash::make($validated['password'])])->save();
        $currentTokenId = $user->currentAccessToken()?->id;
        $user->tokens()->when($currentTokenId, fn ($query) => $query->whereKeyNot($currentTokenId))->delete();
        $auditLogger->write($user, 'auth.password_changed', 'Contraseña cambiada.');

        return response()->json(['message' => 'Contraseña actualizada.']);
    }
}
