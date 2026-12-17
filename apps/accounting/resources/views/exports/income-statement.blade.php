@php($money = fn ($v) => ((float) $v < 0 ? '-' : '').'Rp '.number_format(abs((float) $v), 0, ',', '.'))
<!DOCTYPE html>
<html lang="id">
<head><meta charset="utf-8"><title>Laporan Laba Rugi</title>@include('exports._styles')</head>
<body>
@foreach ($books as $index => $book)
    @php($bookLabel = ($book['journal_mode'] ?? 'internal') === 'fiscal' ? 'Fiskal' : 'Intern')
    <div class="{{ $index > 0 ? 'page-break' : '' }}">
        <div class="entity">{{ $entityName }}</div>
        <div class="title">Laporan Laba Rugi — Buku {{ $bookLabel }}</div>
        <div class="meta">{{ $book['period_start'] }} s/d {{ $book['period_end'] }} · Dibuat {{ $generatedAt }}</div>
        <table>
            <thead><tr><th style="width: 70px">Kode</th><th>Nama Akun</th><th class="num" style="width: 130px">Nilai</th></tr></thead>
            <tbody>
            @foreach (['Pendapatan' => 'revenue', 'Harga Pokok Penjualan' => 'cogs', 'Beban Operasional' => 'expenses'] as $label => $key)
                <tr class="section"><td colspan="3">{{ $label }}</td></tr>
                @foreach ($book[$key]['lines'] as $line)
                    <tr><td>{{ $line->code }}</td><td>{{ $line->name }}</td><td class="num">{{ $money($line->balance) }}</td></tr>
                @endforeach
                <tr class="total"><td></td><td>Total {{ $label }}</td><td class="num">{{ $money($book[$key]['total']) }}</td></tr>
            @endforeach
            <tr class="grand"><td></td><td>Laba Kotor</td><td class="num">{{ $money($book['gross_profit']) }}</td></tr>
            <tr class="grand"><td></td><td>Laba Bersih</td><td class="num {{ (float) $book['net_income'] < 0 ? 'neg' : '' }}">{{ $money($book['net_income']) }}</td></tr>
            </tbody>
        </table>
    </div>
@endforeach
</body>
</html>
