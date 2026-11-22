<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
{{-- Plantilla V2 de la factura: 1, 2 o 4 por hoja carta (Ajustes → Formato del recibo), con líneas de corte.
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

  /* ---- 4 por hoja (2×2): un cuarto de hoja carta, letra más pequeña pero legible ---- */
  .cuadricula { width: 197mm; table-layout: fixed; }
  .cuadricula td.celda { width: 50%; height: 129mm; padding: 0 3mm 0 0; vertical-align: top; }
  .cuadricula td.celda + td.celda { padding-left: 3mm; padding-right: 0; border-left: 0.6pt dashed #94a3b8; }
  .cuadricula tr + tr td.celda { border-top: 0.6pt dashed #94a3b8; padding-top: 3mm; }
  .compacta .slot { height: 124mm; }
  .compacta .logo { width: 12mm; } .compacta .logo img { width: 11mm; height: 11mm; }
  .compacta .org { font-size: 9.6pt; } .compacta .org-sub { font-size: 6.3pt; }
  .compacta .doc { width: 40mm; } .compacta .doc-num, .compacta .ref { white-space: nowrap; } .compacta .doc-titulo { font-size: 12.3pt; }
  .compacta .doc-num { font-size: 6.9pt; } .compacta .doc-fecha { font-size: 6.3pt; }
  .compacta .caja td { padding: 1mm 1.4mm; }
  .compacta .etq { font-size: 5.6pt; } .compacta .val { font-size: 7.6pt; }
  .compacta .lect .val { font-size: 9.0pt; } .compacta .lect .consumo { font-size: 10.6pt; }
  .compacta .conceptos td { padding: 1mm 1.4mm; font-size: 7.4pt; } .compacta .conceptos .monto { width: 22mm; }
  .compacta .conceptos .detalle { font-size: 6.3pt; }
  .compacta .total td { padding: 1.6mm 1.4mm; } .compacta .total .total-etq { font-size: 8.3pt; } .compacta .total .total-val { font-size: 11.2pt; }
  .compacta .sello { width: 24mm; } .compacta .sello .linea { font-size: 5.8pt; margin-top: 5mm; }
  .compacta .notas { font-size: 5.8pt; padding-left: 3mm; } .compacta .contacto { font-size: 6.3pt; }
  .compacta .ref { font-size: 6.6pt; }
  .compacta .sep { height: 1.4mm; }

  /* ---- 1 por hoja: más grande y con más aire ---- */
  .grande .slot { height: 255mm; }
  .grande .logo { width: 26mm; } .grande .logo img { width: 23mm; height: 23mm; }
  .grande .org { font-size: 16pt; } .grande .org-sub { font-size: 8.5pt; }
  .grande .doc-titulo { font-size: 24pt; } .grande .doc-num { font-size: 10.5pt; } .grande .doc-fecha { font-size: 8.5pt; }
  .grande .caja td { padding: 2.6mm 3mm; }
  .grande .etq { font-size: 7pt; } .grande .val { font-size: 10.5pt; }
  .grande .lect .val { font-size: 14pt; } .grande .lect .consumo { font-size: 17pt; }
  .grande .conceptos td { padding: 2.4mm 3mm; font-size: 10pt; } .grande .conceptos .detalle { font-size: 8.5pt; }
  .grande .total td { padding: 3.6mm 3mm; } .grande .total .total-etq { font-size: 12pt; } .grande .total .total-val { font-size: 18pt; }
  .grande .sello .linea { font-size: 8pt; margin-top: 12mm; }
  .grande .notas { font-size: 8pt; padding-left: 5mm; } .grande .contacto { font-size: 8.5pt; }
  .grande .sep { height: 4mm; }
</style>
</head>
<body>
@foreach ($pages as $pageReceipts)
  @if ($porHoja === 4)
    <div class="page compacta @if (!$loop->last) page-break @endif">
      <table class="cuadricula">
        @for ($fila = 0; $fila < 2; $fila++)
          <tr>
            @for ($col = 0; $col < 2; $col++)
              <td class="celda"><div class="slot">@include('receipts._factura', ['receipt' => $pageReceipts[$fila * 2 + $col] ?? null, 'dueDay' => $dueDay, 'lateFee' => $lateFee, 'currentLayout' => $currentLayout])</div></td>
            @endfor
          </tr>
        @endfor
      </table>
    </div>
  @else
    <div class="page {{ $porHoja === 1 ? 'grande' : '' }} @if (!$loop->last) page-break @endif">
      @for ($slot = 0; $slot < $porHoja; $slot++)
        <div class="slot">
          @include('receipts._factura', ['receipt' => $pageReceipts[$slot] ?? null, 'dueDay' => $dueDay, 'lateFee' => $lateFee, 'currentLayout' => $currentLayout])
        </div>
        @if ($slot < $porHoja - 1)<div class="corte"></div>@endif
      @endfor
    </div>
  @endif
@endforeach
</body>
</html>
