<?php

declare(strict_types=1);

namespace App\Services\Reporting\Export;

use Illuminate\Support\Collection;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Common\Entity\Style\Border;
use OpenSpout\Common\Entity\Style\BorderPart;
use OpenSpout\Common\Entity\Style\Color;
use OpenSpout\Common\Entity\Style\Style;
use OpenSpout\Writer\XLSX\Writer;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Tiny wrapper around openspout to render report payloads to xlsx via streamed response.
 * Each report (TB / IS / BS / GL / comparative) plugs in via a callable that receives the writer.
 */
class XlsxExporter
{
    public function stream(string $filename, callable $writeUsing): StreamedResponse
    {
        return new StreamedResponse(function () use ($writeUsing) {
            $writer = new Writer;
            $writer->openToFile('php://output');
            $writeUsing($writer);
            $writer->close();
        }, 200, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition' => 'attachment; filename="'.$filename.'"',
            'Cache-Control' => 'no-store, no-cache',
        ]);
    }

    /**
     * One sheet per book, keyed by its label ("Intern" / "Fiskal"); the books are never added up.
     *
     * @param  array<string, array<string, mixed>>  $books
     */
    public function exportTrialBalance(array $books, string $entityName, string $asOf): StreamedResponse
    {
        return $this->stream($this->filename('neraca-saldo-'.$this->booksSuffix($books), $asOf), function (Writer $w) use ($books, $entityName, $asOf) {
            [$money, $moneyTotal] = $this->moneyStyles();
            $this->eachBook($w, $books, 'Neraca Saldo', [10, 44, 18, 18, 18], function (string $label, array $report) use ($w, $entityName, $asOf, $money, $moneyTotal) {
                $this->writeTitle($w, 'Neraca Saldo — Buku '.$label, $entityName, 'Per '.$asOf);
                $this->writeRow($w, ['Kode', 'Nama Akun', 'Debit', 'Kredit', 'Saldo'], $this->headerStyle());
                foreach ($report['rows'] as $row) {
                    $w->addRow(Row::fromValues([
                        $row->code,
                        $row->name,
                        (float) $row->total_debit,
                        (float) $row->total_credit,
                        (float) $row->balance,
                    ], $money));
                }
                $w->addRow(Row::fromValues([
                    '', 'Total',
                    (float) $report['total_debit'],
                    (float) $report['total_credit'],
                    '',
                ], $moneyTotal));
            });
        });
    }

    /** One sheet per book: Intern/Fiskal, or both when the report carries a `fiscal` section. */
    public function exportIncomeStatement(array $report, string $entityName): StreamedResponse
    {
        $books = isset($report['fiscal']) ? [$report, $report['fiscal']] : [$report];
        $suffix = count($books) > 1 ? 'intern-fiskal' : ($report['journal_mode'] ?? 'internal');

        return $this->stream($this->filename('laba-rugi-'.$suffix, $report['period_start'].'_'.$report['period_end']), function (Writer $w) use ($books, $entityName) {
            $money = (new Style)->setFormat('#,##0');
            $moneyTotal = $this->totalStyle()->setFormat('#,##0');
            foreach ($books as $index => $book) {
                $bookLabel = ($book['journal_mode'] ?? 'internal') === 'fiscal' ? 'Fiskal' : 'Intern';
                $sheet = $index === 0 ? $w->getCurrentSheet() : $w->addNewSheetAndMakeItCurrent();
                $sheet->setName('Laba Rugi '.$bookLabel);
                $sheet->setColumnWidth(10, 1);
                $sheet->setColumnWidth(48, 2);
                $sheet->setColumnWidth(20, 3);
                $this->writeTitle($w, 'Laporan Laba Rugi — Buku '.$bookLabel, $entityName, $book['period_start'].' s/d '.$book['period_end']);

                foreach (['Pendapatan' => 'revenue', 'Harga Pokok Penjualan' => 'cogs', 'Beban Operasional' => 'expenses'] as $label => $key) {
                    $section = $book[$key];
                    $this->writeRow($w, [$label], $this->sectionStyle());
                    $this->writeRow($w, ['Kode', 'Nama Akun', 'Nilai'], $this->headerStyle());
                    foreach ($section['lines'] as $line) {
                        $w->addRow(Row::fromValues([$line->code, $line->name, (float) $line->balance], $money));
                    }
                    $w->addRow(Row::fromValues(['', 'Total '.$label, (float) $section['total']], $moneyTotal));
                    $this->writeRow($w, ['']);
                }

                $w->addRow(Row::fromValues(['', 'Laba Kotor', (float) $book['gross_profit']], $moneyTotal));
                $w->addRow(Row::fromValues(['', 'Laba Bersih', (float) $book['net_income']], $moneyTotal));
            }
        });
    }

    /**
     * One sheet per book, keyed by its label ("Intern" / "Fiskal").
     *
     * @param  array<string, array<string, mixed>>  $books
     */
    public function exportBalanceSheet(array $books, string $entityName, string $asOf): StreamedResponse
    {
        return $this->stream($this->filename('neraca-'.$this->booksSuffix($books), $asOf), function (Writer $w) use ($books, $entityName, $asOf) {
            [$money, $moneyTotal] = $this->moneyStyles();
            $this->eachBook($w, $books, 'Neraca', [10, 48, 20], function (string $label, array $report) use ($w, $entityName, $asOf, $money, $moneyTotal) {
                $this->writeTitle($w, 'Neraca — Buku '.$label, $entityName, 'Per '.$asOf);

                foreach (['Aset' => 'assets', 'Liabilitas' => 'liabilities', 'Ekuitas' => 'equity'] as $title => $key) {
                    $section = $report[$key] ?? ['lines' => [], 'total' => '0'];
                    $this->writeRow($w, [$title], $this->sectionStyle());
                    $this->writeRow($w, ['Kode', 'Nama Akun', 'Saldo'], $this->headerStyle());
                    foreach ($this->normalizeLines($section['lines']) as $line) {
                        $w->addRow(Row::fromValues([
                            $line->code ?? '',
                            $line->name ?? '',
                            (float) ($line->balance ?? 0),
                        ], $money));
                    }
                    if ($key === 'equity') {
                        $w->addRow(Row::fromValues(['-', 'Laba Bersih YTD', (float) ($section['net_income_ytd'] ?? 0)], $money));
                    }
                    $w->addRow(Row::fromValues(['', 'Total '.$title, (float) $section['total']], $moneyTotal));
                    $this->writeRow($w, ['']);
                }

                $w->addRow(Row::fromValues([
                    '',
                    'Total Liabilitas + Ekuitas',
                    (float) bcadd((string) $report['liabilities']['total'], (string) $report['equity']['total'], 2),
                ], $moneyTotal));
            });
        });
    }

    /**
     * One sheet per book, keyed by its label ("Intern" / "Fiskal").
     *
     * @param  array<string, array<string, mixed>>  $books
     */
    public function exportGeneralLedger(array $books, string $entityName): StreamedResponse
    {
        $first = reset($books);
        $account = $first['account'];
        $range = $first['period_start'].'_'.$first['period_end'];

        return $this->stream($this->filename('buku-besar-'.$account->code.'-'.$this->booksSuffix($books), $range), function (Writer $w) use ($books, $entityName, $account) {
            [$money, $moneyTotal] = $this->moneyStyles();
            $this->eachBook($w, $books, 'Buku Besar', [12, 20, 18, 44, 18, 18, 18], function (string $label, array $report) use ($w, $entityName, $account, $money, $moneyTotal) {
                $this->writeTitle(
                    $w,
                    'Buku Besar — '.$account->code.' '.$account->name.' — Buku '.$label,
                    $entityName,
                    $report['period_start'].' s/d '.$report['period_end'],
                );
                $w->addRow(Row::fromValues(['', '', '', 'Saldo Awal', '', '', (float) $report['opening']], $moneyTotal));
                $this->writeRow($w, ['Tanggal', 'No. Jurnal', 'Referensi', 'Keterangan', 'Debit', 'Kredit', 'Saldo'], $this->headerStyle());
                foreach ($report['lines'] as $l) {
                    $w->addRow(Row::fromValues([
                        (string) $l->date,
                        (string) ($l->number ?? ''),
                        (string) ($l->reference ?? ''),
                        trim((string) ($l->line_memo ?: $l->journal_memo)),
                        (float) $l->debit,
                        (float) $l->credit,
                        (float) $l->balance,
                    ], $money));
                }
                $w->addRow(Row::fromValues(['', '', '', 'Total Periode', (float) $report['total_debit'], (float) $report['total_credit'], ''], $moneyTotal));
                $w->addRow(Row::fromValues(['', '', '', 'Saldo Akhir', '', '', (float) $report['ending']], $moneyTotal));
            });
        });
    }

    /**
     * Buku Pembantu: totals per source reference, one sheet per book.
     *
     * @param  array<string, array{rows: list<array<string, mixed>>, totals: array{debit: string, credit: string}}>  $books
     * @param  array<string, mixed>  $filters  validated source_app, ref_type, period_start, period_end
     */
    public function exportSourceRefAggregate(array $books, string $entityName, array $filters): StreamedResponse
    {
        $base = 'buku-pembantu-'.$filters['source_app'].'-'.$filters['ref_type'].'-'.$this->booksSuffix($books);

        return $this->stream($this->filename($base, $filters['period_start'].'_'.$filters['period_end']), function (Writer $w) use ($books, $entityName, $filters) {
            [$money, $moneyTotal] = $this->moneyStyles();
            $this->eachBook($w, $books, 'Buku Pembantu', [16, 44, 18, 18, 18, 10], function (string $label, array $book) use ($w, $entityName, $filters, $money, $moneyTotal) {
                $this->writeTitle(
                    $w,
                    'Buku Pembantu '.$filters['source_app'].' / '.$filters['ref_type'].' — Buku '.$label,
                    $entityName,
                    $filters['period_start'].' s/d '.$filters['period_end'],
                );
                $this->writeRow($w, ['Kode', 'Nama', 'Debit', 'Kredit', 'Saldo', 'Entri'], $this->headerStyle());
                foreach ($book['rows'] as $row) {
                    $w->addRow(Row::fromValues([
                        (string) ($row['code'] ?? $row['ref_id']),
                        (string) ($row['label'] ?? ''),
                        (float) $row['total_debit'],
                        (float) $row['total_credit'],
                        (float) $row['net'],
                        $row['entry_count'],
                    ], $money));
                }
                $w->addRow(Row::fromValues([
                    '',
                    'Total',
                    (float) $book['totals']['debit'],
                    (float) $book['totals']['credit'],
                    (float) bcsub($book['totals']['debit'], $book['totals']['credit'], 2),
                    '',
                ], $moneyTotal));
            });
        });
    }

    /**
     * Dashboard summary: KPI sheet, monthly trend sheet, and a revenue account × month pivot.
     *
     * @param  array<string, mixed>  $summary  FinancialPulseController payload
     * @param  array{months: list<string>, rows: list<array{code: string, label: string, amounts: list<string>, total: string}>}  $pivot
     */
    public function exportDashboardSummary(array $summary, array $pivot, string $entityName): StreamedResponse
    {
        $range = $summary['range'];
        $money = (new Style)->setFormat('#,##0');
        $moneyTotal = $this->totalStyle()->setFormat('#,##0');

        return $this->stream($this->filename('ringkasan-dashboard', $range['from'].'_'.$range['to']), function (Writer $w) use ($summary, $pivot, $entityName, $range, $money, $moneyTotal) {
            $subtitle = $range['label'].' ('.$range['from'].' s/d '.$range['to'].')';
            $previousLabel = $summary['previous_range']['label'] ?? 'Periode sebelumnya';

            $sheet = $w->getCurrentSheet()->setName('Ringkasan');
            $sheet->setColumnWidth(22, 1);
            $sheet->setColumnWidth(20, 2, 3);
            $this->writeTitle($w, 'Ringkasan Dashboard', $entityName, $subtitle);
            $this->writeRow($w, ['Indikator', $range['label'], $previousLabel], $this->headerStyle());
            foreach ([
                'Saldo Kas & Bank' => $summary['cash_balance'],
                'Pendapatan' => $summary['revenue'],
                'Beban' => $summary['expenses'],
                'Laba Bersih' => $summary['net_income'],
            ] as $label => $values) {
                $w->addRow(Row::fromValues([$label, (float) $values['current'], (float) $values['previous']], $money));
            }

            $sheet = $w->addNewSheetAndMakeItCurrent()->setName('Tren Pendapatan & Beban');
            $sheet->setColumnWidth(12, 1);
            $sheet->setColumnWidth(18, 2, 3, 4);
            $this->writeTitle($w, 'Tren Pendapatan & Beban', $entityName, $subtitle);
            $this->writeRow($w, ['Periode', 'Pendapatan', 'Beban', 'Laba Bersih'], $this->headerStyle());
            foreach ($summary['trend'] as $point) {
                $w->addRow(Row::fromValues([
                    $point['label'],
                    (float) $point['income'],
                    (float) $point['expense'],
                    (float) bcsub($point['income'], $point['expense'], 2),
                ], $money));
            }

            $sheet = $w->addNewSheetAndMakeItCurrent()->setName('Komposisi Pendapatan');
            $sheet->setColumnWidth(10, 1);
            $sheet->setColumnWidth(44, 2);
            $sheet->setColumnWidthForRange(16, 3, 3 + count($pivot['months']));
            $this->writeTitle($w, 'Komposisi Pendapatan', $entityName, $subtitle);
            $this->writeRow($w, ['Kode', 'Akun Pendapatan', ...$pivot['months'], 'Grand Total'], $this->headerStyle());
            $columnTotals = array_fill(0, count($pivot['months']), '0.00');
            $grandTotal = '0.00';
            foreach ($pivot['rows'] as $row) {
                $w->addRow(Row::fromValues([
                    $row['code'],
                    $row['label'],
                    ...array_map('floatval', $row['amounts']),
                    (float) $row['total'],
                ], $money));
                foreach ($row['amounts'] as $index => $amount) {
                    $columnTotals[$index] = bcadd($columnTotals[$index], $amount, 2);
                }
                $grandTotal = bcadd($grandTotal, $row['total'], 2);
            }
            $w->addRow(Row::fromValues([
                '',
                'Grand Total',
                ...array_map('floatval', $columnTotals),
                (float) $grandTotal,
            ], $moneyTotal));
        });
    }

    /**
     * Writes one sheet per book ("<title> Intern", "<title> Fiskal").
     *
     * @param  array<string, array<string, mixed>>  $books
     * @param  list<int>  $widths  column widths, first column first
     */
    private function eachBook(Writer $w, array $books, string $title, array $widths, callable $writeBook): void
    {
        $index = 0;
        foreach ($books as $label => $book) {
            $sheet = $index++ === 0 ? $w->getCurrentSheet() : $w->addNewSheetAndMakeItCurrent();
            $sheet->setName($title.' '.$label);
            foreach ($widths as $column => $width) {
                $sheet->setColumnWidth($width, $column + 1);
            }
            $writeBook((string) $label, $book);
        }
    }

    /** @param array<string, mixed> $books */
    private function booksSuffix(array $books): string
    {
        if (count($books) > 1) {
            return 'intern-fiskal';
        }

        return array_key_first($books) === 'Fiskal' ? 'fiscal' : 'internal';
    }

    /** @return array{0: Style, 1: Style} plain and total money styles */
    private function moneyStyles(): array
    {
        return [(new Style)->setFormat('#,##0'), $this->totalStyle()->setFormat('#,##0')];
    }

    private function normalizeLines(mixed $lines): Collection
    {
        if ($lines instanceof Collection) {
            return $lines;
        }
        if (is_array($lines) && isset($lines['lines'])) {
            return collect($lines['lines']);
        }

        return collect($lines);
    }

    private function writeTitle(Writer $w, string $title, string $entity, string $period): void
    {
        $this->writeRow($w, [$entity], (new Style)->setFontBold()->setFontSize(14));
        $this->writeRow($w, [$title], (new Style)->setFontBold()->setFontSize(12));
        $this->writeRow($w, [$period]);
        $this->writeRow($w, ['Generated: '.now()->toDateTimeString()]);
        $this->writeRow($w, ['']);
    }

    private function writeRow(Writer $w, array $cells, ?Style $style = null): void
    {
        $w->addRow($style ? Row::fromValues($cells, $style) : Row::fromValues($cells));
    }

    private function headerStyle(): Style
    {
        $border = new Border(new BorderPart(Border::BOTTOM, Color::BLACK, Border::WIDTH_THIN));

        return (new Style)
            ->setFontBold()
            ->setBorder($border)
            ->setBackgroundColor('EFEDE5');
    }

    private function totalStyle(): Style
    {
        return (new Style)->setFontBold()->setBackgroundColor('F7F5EE');
    }

    private function sectionStyle(): Style
    {
        return (new Style)->setFontBold()->setFontSize(11)->setFontColor('0D3B2E');
    }

    private function filename(string $base, string $tag): string
    {
        $safe = preg_replace('/[^A-Za-z0-9_\-\.]/', '-', $base.'-'.$tag);

        return $safe.'.xlsx';
    }
}
