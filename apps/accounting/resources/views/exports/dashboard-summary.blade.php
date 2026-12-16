@php($money = fn ($v) => ((float) $v < 0 ? '-' : '').number_format(abs((float) $v), 0, ',', '.'))
@php($range = $summary['range'])
<!DOCTYPE html>
<html lang="id">
<head><meta charset="utf-8"><title>Ringkasan Dashboard</title>@include('exports._styles')</head>
<body>
<div class="entity">{{ $entityName }}</div>
<div class="title">Ringkasan Dashboard</div>
<div class="meta">{{ $range['label'] }} ({{ $range['from'] }} s/d {{ $range['to'] }}) · Dibuat {{ $generatedAt }} · Nilai dalam Rupiah</div>

<table style="width: 60%">
    <thead><tr><th>Indikator</th><th class="num">{{ $range['label'] }}</th><th class="num">{{ $summary['previous_range']['label'] ?? 'Periode sebelumnya' }}</th></tr></thead>
    <tbody>
    @foreach (['Saldo Kas & Bank' => 'cash_balance', 'Pendapatan' => 'revenue', 'Beban' => 'expenses', 'Laba Bersih' => 'net_income'] as $label => $key)
        <tr><td>{{ $label }}</td><td class="num">{{ $money($summary[$key]['current']) }}</td><td class="num">{{ $money($summary[$key]['previous']) }}</td></tr>
    @endforeach
    </tbody>
</table>

<div class="title" style="margin-top: 16px">Tren Pendapatan &amp; Beban</div>
<table>
    <thead><tr><th>Periode</th><th class="num">Pendapatan</th><th class="num">Beban</th><th class="num">Laba Bersih</th></tr></thead>
    <tbody>
    @foreach ($summary['trend'] as $point)
        @php($net = bcsub($point['income'], $point['expense'], 2))
        <tr><td>{{ $point['label'] }}</td><td class="num">{{ $money($point['income']) }}</td><td class="num">{{ $money($point['expense']) }}</td><td class="num {{ (float) $net < 0 ? 'neg' : '' }}">{{ $money($net) }}</td></tr>
    @endforeach
    </tbody>
</table>

<div class="title page-break">Komposisi Pendapatan</div>
<table class="pivot">
    <thead><tr><th style="width: 28px">Kode</th><th style="width: 120px">Akun Pendapatan</th>@foreach ($pivot['months'] as $month)<th class="num">{{ $month }}</th>@endforeach<th class="num">Grand Total</th></tr></thead>
    <tbody>
    @foreach ($pivot['rows'] as $row)
        <tr><td>{{ $row['code'] }}</td><td>{{ $row['label'] }}</td>@foreach ($row['amounts'] as $amount)<td class="num">{{ $money($amount) }}</td>@endforeach<td class="num">{{ $money($row['total']) }}</td></tr>
    @endforeach
    <tr class="grand"><td></td><td>Grand Total</td>@foreach ($columnTotals as $amount)<td class="num">{{ $money($amount) }}</td>@endforeach<td class="num">{{ $money($grandTotal) }}</td></tr>
    </tbody>
</table>
</body>
</html>
