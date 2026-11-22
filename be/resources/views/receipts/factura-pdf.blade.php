<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
{{-- Plantilla V2 de la factura: 2 por hoja carta, con línea de corte en medio.
     Los lotes impresos con la V1 (3 por hoja) siguen usando batch-pdf.blade.php. --}}
<style>
  @page { size: letter; margin: 8mm 9mm; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 0; font-family: "DejaVu Sans", sans-serif; color: #1e293b; font-size: 8pt; }
  .page { width: 197mm; }
  .page-break { page-break-after: always; }
  .slot { height: 127mm; overflow: hidden; }
  .corte { height: 3mm; border-top: 0.6pt dashed #94a3b8; margin-top: 2mm; }
  table { border-collapse: collapse; width: 100%; }
  td { vertical-align: top; }

  .cab td { vertical-align: middle; padding: 0; }
  .logo { width: 20mm; }
  .logo img { width: 17mm; height: 17mm; }
  .org { font-size: 12.5pt; font-weight: bold; color: #0f172a; letter-spacing: 0.3px; }
  .org-sub { font-size: 7pt; color: #64748b; margin-top: 0.6mm; }
  .doc { text-align: right; width: 55mm; }
  .doc-titulo { font-size: 17pt; font-weight: bold; letter-spacing: 0.5px; }
  .doc-num { font-size: 8.5pt; font-weight: bold; color: #0f172a; margin-top: 0.8mm; }
  .doc-fecha { font-size: 7pt; color: #64748b; margin-top: 0.4mm; }

  .caja { border: 0.7pt solid #cbd5e1; }
  .caja td { border: 0.7pt solid #cbd5e1; padding: 1.4mm 2.2mm; }
  .etq { font-size: 6pt; font-weight: bold; color: #64748b; text-transform: uppercase; letter-spacing: 0.3px; }
  .val { font-size: 8.5pt; color: #0f172a; margin-top: 0.4mm; }
  .val-fuerte { font-weight: bold; }
  .tinte td.tintado { background: #f1f5f9; }

  .lect { table-layout: fixed; }
  .lect td { text-align: center; padding: 1.6mm 1mm; width: 33.33%; }
  .lect .val { font-size: 10.5pt; font-weight: bold; }
  .lect .consumo { font-size: 12.5pt; }

  .conceptos td { padding: 1.3mm 2.2mm; font-size: 8pt; }
  .conceptos .monto { text-align: right; width: 38mm; font-weight: bold; }
  .conceptos .detalle { color: #64748b; font-size: 6.8pt; }
  .total td { color: #ffffff; padding: 2.2mm 2.2mm; font-weight: bold; vertical-align: middle; }
  .total .total-etq { font-size: 9.5pt; letter-spacing: 0.3px; }
  .total .total-val { text-align: right; font-size: 13.5pt; }

  .pie-tabla td { text-align: left; }
  .sello { text-align: center; vertical-align: bottom !important; width: 48mm; }
  .sello .linea { border-top: 0.6pt solid #64748b; margin-top: 7mm; padding-top: 0.6mm; font-size: 6.3pt; color: #475569; }

  .notas { margin: 1.4mm 0 0; padding-left: 4mm; font-size: 6.1pt; line-height: 1.3; color: #475569; }
  .contacto { text-align: center; font-size: 6.6pt; color: #64748b; margin-top: 1.2mm; }
  .sep { height: 2mm; }
</style>
</head>
<body>
@foreach ($pages as $pageReceipts)
  <div class="page @if (!$loop->last) page-break @endif">
    @for ($slot = 0; $slot < $porHoja; $slot++)
      <div class="slot">
        @include('receipts._factura', ['receipt' => $pageReceipts[$slot] ?? null, 'dueDay' => $dueDay, 'lateFee' => $lateFee, 'currentLayout' => $currentLayout])
      </div>
      @if ($slot < $porHoja - 1)<div class="corte"></div>@endif
    @endfor
  </div>
@endforeach
</body>
</html>
