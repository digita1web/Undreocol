@if ($receipt)
  @php
    $data = $receipt->template_snapshot ?? [];
    $layout = \App\Support\ReceiptLayout::merge($data['layout'] ?? $currentLayout);
    $color = \App\Support\ReceiptLayout::accentColor($layout);
    $usage = (int) ($data['usage'] ?? 0);
    $waterRate = (int) ($data['water_rate'] ?? 0);
    $adminFee = (int) ($data['admin_fee'] ?? 0);
    $totalAmount = (int) ($data['bill_amount'] ?? 0);
    $consumo = max($totalAmount - $adminFee, 0);
    $money = fn (int $value) => \App\Support\ReceiptLayout::money($value, $layout);
    $meses = [1 => 'ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
    $fecha = function (?string $iso, bool $corta = false) use ($meses): string {
        if (! $iso) { return ''; }
        $d = \Carbon\CarbonImmutable::parse($iso);
        $mes = $meses[(int) $d->month];
        return $corta ? sprintf('%02d %s %d', $d->day, mb_substr($mes, 0, 3), $d->year) : sprintf('%d %s %d', $d->day, $mes, $d->year);
    };
    $numero = $data['receipt_number'] ?? $receipt->receipt_number;
    $codigo = $data['customer_code'] ?? $receipt->customer?->customer_code;
    $referencia = trim(preg_replace('/^REC-/', '', (string) $numero).($codigo ? '-'.$codigo : ''), '-');
    $subtitulo = array_values(array_filter([$layout['org_line2'] ?? '', ($layout['org_phone'] ?? '') !== '' ? 'Tel. '.$layout['org_phone'] : '']));
    $contacto = array_values(array_filter([$layout['org_email'] ?? '', $layout['org_web'] ?? '']));
  @endphp
  {{-- Encabezado --}}
  <table class="cab">
    <tr>
      <td class="logo"><img src="{{ \App\Support\ReceiptLayout::logoDataUri($layout['logo_path']) }}" alt="Logo"></td>
      <td>
        <div class="org">{{ $layout['org_name'] }}</div>
        @if (! empty($layout['org_line1']))<div class="org-sub">{{ $layout['org_line1'] }}</div>@endif
        @if (count($subtitulo))<div class="org-sub">{{ implode('  ·  ', $subtitulo) }}</div>@endif
      </td>
      <td class="doc">
        <div class="doc-titulo" style="color: {{ $color }}">FACTURA</div>
        <div class="doc-num">N.º {{ $numero }}</div>
        <div class="doc-fecha">{{ $fecha($data['issued_on'] ?? optional($receipt->printed_at)->toDateString(), true) }}</div>
      </td>
    </tr>
  </table>
  <div class="sep"></div>

  {{-- Usuario --}}
  <table class="caja tinte">
    <tr>
      <td class="tintado" style="width: 58%"><div class="etq" style="color: {{ $color }}">Usuario</div><div class="val val-fuerte">{{ mb_strtoupper($data['customer_name'] ?? $receipt->customer_name_snapshot) }}</div></td>
      <td class="tintado"><div class="etq" style="color: {{ $color }}">Código</div><div class="val val-fuerte">{{ $codigo }}</div></td>
    </tr>
    <tr>
      <td><div class="etq">Dirección</div><div class="val">{{ $data['address'] ?? $receipt->customer_address_snapshot }}</div></td>
      <td><div class="etq">Periodo</div><div class="val">{{ mb_strtoupper($data['month_label'] ?? '') }}</div></td>
    </tr>
  </table>
  <div class="sep"></div>

  {{-- Lecturas --}}
  <table class="caja lect">
    <tr>
      <td><div class="etq">Lectura anterior</div><div class="val">{{ $data['previous_meter'] ?? 0 }} m³</div></td>
      <td><div class="etq">Lectura actual</div><div class="val">{{ $data['current_meter'] ?? 0 }} m³</div></td>
      <td><div class="etq">Consumo</div><div class="val consumo" style="color: {{ $color }}">{{ $usage }} m³</div></td>
    </tr>
  </table>
  <div class="sep"></div>

  {{-- Conceptos y total --}}
  <table class="caja conceptos">
    <tr>
      <td>Consumo de acueducto <span class="detalle">({{ $usage }} m³ × {{ $money($waterRate) }})</span></td>
      <td class="monto">{{ $money($consumo) }}</td>
    </tr>
    <tr>
      <td>{{ $layout['fixed_fee_label'] }}</td>
      <td class="monto">{{ $money($adminFee) }}</td>
    </tr>
  </table>
  <table class="total" style="background: {{ $color }}">
    <tr>
      <td class="total-etq">TOTAL A PAGAR</td>
      <td class="total-val">{{ $money($totalAmount) }}</td>
    </tr>
  </table>
  <div class="sep"></div>

  {{-- Fecha límite, referencia y sello --}}
  <table class="caja pie-tabla">
    <tr>
      <td><div class="etq">Fecha límite de pago</div><div class="val val-fuerte" style="color: {{ $color }}">{{ $fecha($data['due_date'] ?? null) }}</div></td>
      <td><div class="etq">Referencia</div><div class="val val-fuerte ref">{{ $referencia }}</div></td>
      <td class="sello">
        <div class="linea">{{ $layout['stamp_label'] ?: 'Sello' }}@if (! empty($data['signatory_name'])) · {{ $data['signatory_name'] }}@endif @if (! empty($data['signatory_title']))({{ $data['signatory_title'] }})@endif</div>
      </td>
    </tr>
  </table>

  @if (count($layout['notes']) > 0)
    <ol class="notas">
      @foreach ($layout['notes'] as $note)
        <li>{{ \App\Support\ReceiptLayout::renderNote($note, $dueDay, $lateFee, $layout) }}</li>
      @endforeach
    </ol>
  @endif
  @if (count($contacto))
    <div class="contacto">Contacto: {{ implode('  ·  ', $contacto) }}</div>
  @endif
@endif
