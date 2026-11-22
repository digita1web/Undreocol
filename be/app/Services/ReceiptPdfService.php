<?php

namespace App\Services;

use App\Models\ReceiptBatch;
use App\Models\Setting;
use App\Support\ReceiptLayout;
use Barryvdh\DomPDF\Facade\Pdf;
use Illuminate\Support\Facades\Storage;

/**
 * Renders kwitansi batches to PDF from a Blade view (resources/views/receipts)
 * via dompdf — pure PHP, no external process or binary. Replaces the earlier
 * Excel-template + LibreOffice-headless pipeline, which could never run on
 * shared/cPanel hosting (no persistent process, no way to install LibreOffice
 * there) and, before that, the client-side window.print() flow, which
 * rasterized the DOM in-browser and produced blank pages / wrong paper size
 * on some print pipelines because the capture raced page layout. Rendering
 * a real PDF from the same Blade view on every request is deterministic
 * regardless of the officer's device, browser, or hosting environment.
 */
class ReceiptPdfService
{
    private const SLOTS_PER_PAGE = ReceiptBatchService::SLOTS_PER_PAGE;

    public function generateForBatch(ReceiptBatch $batch): string
    {
        $batch->loadMissing(['receipts.customer', 'receipts.bill.meterReading']);

        $dueDay = (int) (data_get(Setting::query()->where('key', 'billing_period')->value('value'), 'due_day') ?? 25);
        $lateFee = (float) (Setting::query()->where('key', 'late_fee')->value('value') ?? 2000);

        // Lo impreso no cambia (HARNESS R4): un lote viejo de 3 por hoja se vuelve a
        // generar con su plantilla original (V1, A4); los nuevos, con la V2 (2 por hoja carta).
        $porHoja = (int) ($batch->slots_per_page ?: self::SLOTS_PER_PAGE);
        $esV1 = $porHoja === 3;
        $pages = $batch->receipts->values()
            ->chunk($porHoja)
            ->map(fn ($chunk) => $chunk->values()->all())
            ->all();

        $pdfContent = Pdf::loadView($esV1 ? 'receipts.batch-pdf' : 'receipts.factura-pdf', [
            'currentLayout' => ReceiptLayout::current(),
            'dueDay' => $dueDay,
            'lateFee' => $lateFee,
            'pages' => $pages,
            'porHoja' => $porHoja,
        ])->setPaper($esV1 ? 'a4' : 'letter', 'portrait')->output();

        $relativePath = "receipts/{$batch->batch_number}.pdf";
        // Deliberately the "local" disk, not "public": these PDFs carry
        // every printed customer's name, address and billing amount for the
        // batch. "public" is symlinked straight into the webserver's
        // document root, so anything stored there is served with zero auth
        // to anyone who requests the URL — and batch_number is a sequential,
        // guessable id (BATCH-YYYY-MM-000123), not a secret token.
        // ReceiptController::downloadPdf() is the only path back to this
        // file, gated by the same auth:sanctum + role:admin middleware as
        // the rest of /admin.
        Storage::disk('local')->put($relativePath, $pdfContent);

        return $relativePath;
    }
}
