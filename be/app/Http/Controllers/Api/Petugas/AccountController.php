<?php

namespace App\Http\Controllers\Api\Petugas;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AccountController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        $officer = $request->user()->load('assignedRegions.parent.parent');
        $areas = $officer->assignedRegions->map(function ($region) {
            $rw = $region->parent;
            $dusun = $rw?->parent;

            return trim(sprintf(
                '%s / %s / %s - %s',
                $dusun?->name ?? 'Dusun',
                $rw?->code ?? $rw?->name ?? 'Zona',
                $region->code ?? $region->name,
                $region->kampung ?? '-'
            ));
        })->values();

        return response()->json([
            'data' => [
                'area' => $areas->isEmpty() ? 'Sin zona asignada' : $areas->join(', '),
                'areas' => $areas,
                // Manzanas del lector (para registrar un suscriptor nuevo en campo, aun sin señal).
                'regions' => $officer->assignedRegions->where('type', 'rt')->map(fn ($region) => [
                    'id' => $region->id,
                    'kampung' => $region->kampung,
                    'rt' => $region->code ?? $region->name,
                    'rw' => $region->parent?->code ?? $region->parent?->name,
                    'rw_id' => $region->parent_id,
                ])->values(),
                'avatar' => $officer->avatar,
                'gender' => $officer->gender,
                'name' => $officer->name,
                'phone' => $officer->phone,
                'photo_url' => $officer->photo_path ? asset('storage/'.$officer->photo_path) : null,
                'role' => 'Lector de medidores',
                'status' => $officer->status,
                'username' => $officer->username,
            ],
        ]);
    }
}
