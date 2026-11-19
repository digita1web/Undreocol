@if ($receipt)
  @php
    $data = $receipt->template_snapshot ?? [];
    // Receipts printed before the layout became editable carry no "layout"
    // key; they fall back to the current layout so they still render.
    $layout = \App\Support\ReceiptLayout::merge($data['layout'] ?? $currentLayout);
    $usage = (int) ($data['usage'] ?? 0);
    $waterRate = (int) ($data['water_rate'] ?? 0);
    $totalAmount = (int) ($data['bill_amount'] ?? 0);
    $money = fn (int $value) => \App\Support\ReceiptLayout::money($value, $layout);
  @endphp
  <table class="slip">
    <tr>
      <td class="slip-outer-cell">
        <table class="header-table">
          <tr>
            <td class="logo-cell"><img src="{{ \App\Support\ReceiptLayout::logoDataUri($layout['logo_path']) }}" alt="Logo"></td>
            <td>
              <div class="brand-name">{{ $layout['org_name'] }}</div>
              @if (! empty($layout['org_line1']))<div class="brand-sub">{{ $layout['org_line1'] }}</div>@endif
              @if (! empty($layout['org_line2']))<div class="brand-sub">{{ $layout['org_line2'] }}</div>@endif
            </td>
            <td class="receipt-no-cell">N.º {{ $data['receipt_number'] ?? $receipt->receipt_number }}</td>
          </tr>
        </table>

        <table class="content-table">
          <tr>
            <td class="main-col">
              <div class="title-bar">{{ $layout['title'] }}</div>
              <table class="data-table">
                <colgroup>
                  <col class="col-nama"><col class="col-value">
                  <col class="col-meter"><col class="col-meter">
                  <col class="col-total-meter"><col class="col-admin">
                </colgroup>
                <tr>
                  <th colspan="2">Datos del suscriptor</th>
                  <th colspan="4">Cobro — {{ $data['month_label'] ?? '' }}</th>
                </tr>
                <tr>
                  <td class="label">Nombre :</td>
                  <td class="value-left">{{ $data['customer_name'] ?? $receipt->customer_name_snapshot }}</td>
                  <td class="label">Lectura anterior :</td>
                  <td class="label">Lectura actual :</td>
                  <td class="label">Consumo :</td>
                  <td class="label">{{ $layout['fixed_fee_label'] }} :</td>
                </tr>
                <tr>
                  <td class="label" rowspan="2">Dirección :</td>
                  <td class="value-left" rowspan="2">{{ $data['address'] ?? $receipt->customer_address_snapshot }}</td>
                  <td>{{ $data['previous_meter'] ?? 0 }} m³</td>
                  <td>{{ $data['current_meter'] ?? 0 }} m³</td>
                  <td>{{ $usage }} m³</td>
                  <td>{{ $money((int) ($data['admin_fee'] ?? 0)) }}</td>
                </tr>
                <tr>
                  <td class="total-label" colspan="3">Total a pagar : (agua {{ $usage }} m³ x {{ $money($waterRate) }} + {{ mb_strtolower($layout['fixed_fee_label']) }})</td>
                  <td class="total-value">{{ $money($totalAmount) }}</td>
                </tr>
              </table>
              @if (count($layout['notes']) > 0)
                <ol class="notes">
                  @foreach ($layout['notes'] as $note)
                    <li>{{ \App\Support\ReceiptLayout::renderNote($note, $dueDay, $lateFee, $layout) }}</li>
                  @endforeach
                </ol>
              @endif
            </td>
            <td class="aside-col">
              <div class="stamp-box"><span class="stamp-label">{{ $layout['stamp_label'] }}</span></div>
              <div class="sign-block">
                <div class="sign-date">{{ trim(($layout['city'] ? $layout['city'].', ' : '').($data['month_label'] ?? '')) }}</div>
                <div class="sign-title">{{ $data['signatory_title'] ?? '' }}</div>
                <div class="sign-name">{{ $data['signatory_name'] ?? '' }}</div>
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
@else
  <table class="slip slip-empty"><tr><td class="slip-outer-cell">&nbsp;</td></tr></table>
@endif
