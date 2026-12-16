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

    public function exportTrialBalance(array $report, string $entityName): StreamedResponse
    {
        return $this->stream($this->filename('neraca-saldo', $report['as_of']), function (Writer $w) use ($report, $entityName) {
            $this->writeTitle($w, 'Neraca Saldo (Trial Balance)', $entityName, 'Per '.$report['as_of']);
            $this->writeRow($w, ['Kode', 'Nama Akun', 'Tipe', 'Debit', 'Kredit', 'Saldo'], $this->headerStyle());

            foreach ($report['rows'] as $row) {
                $this->writeRow($w, [
                    $row->code,
                    $row->name,
                    $row->type,
                    (float) $row->total_debit,
                    (float) $row->total_credit,
                    (float) $row->balance,
                ]);
            }

            $this->writeRow($w, [
                '', '', 'Total',
                (float) $report['total_debit'],
                (float) $report['total_credit'],
                '',
            ], $this->totalStyle());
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

    public function exportBalanceSheet(array $report, string $entityName): StreamedResponse
    {
        return $this->stream($this->filename('neraca', $report['as_of']), function (Writer $w) use ($report, $entityName) {
            $this->writeTitle($w, 'Neraca (Balance Sheet)', $entityName, 'Per '.$report['as_of']);

            $sections = [
                'Aset' => $report['assets'] ?? ['lines' => [], 'total' => '0'],
                'Liabilitas' => $report['liabilities'] ?? ['lines' => [], 'total' => '0'],
                'Ekuitas' => $report['equity'] ?? ['lines' => [], 'total' => '0'],
            ];

            foreach ($sections as $label => $section) {
                $this->writeRow($w, [$label], $this->sectionStyle());
                $this->writeRow($w, ['Kode', 'Nama Akun', 'Saldo'], $this->headerStyle());
                foreach ($this->normalizeLines($section['lines']) as $line) {
                    $this->writeRow($w, [
                        $line->code ?? '',
                        $line->name ?? '',
                        (float) ($line->balance ?? 0),
                    ]);
                }
                $this->writeRow($w, ['', 'Subtotal '.$label, (float) $section['total']], $this->totalStyle());
                $this->writeRow($w, ['']);
            }
        });
    }

    public function exportGeneralLedger(array $report, string $entityName): StreamedResponse
    {
        return $this->stream($this->filename('buku-besar-'.$report['account']->code, $report['period_start'].'_'.$report['period_end']), function (Writer $w) use ($report, $entityName) {
            $a = $report['account'];
            $this->writeTitle($w, 'Buku Besar — '.$a->code.' '.$a->name, $entityName, $report['period_start'].' s/d '.$report['period_end']);

            $this->writeRow($w, ['Saldo Awal', (float) $report['opening']], $this->totalStyle());
            $this->writeRow($w, ['']);

            $this->writeRow($w, ['Tanggal', 'No. Jurnal', 'Referensi', 'Keterangan', 'Debit', 'Kredit', 'Saldo'], $this->headerStyle());
            foreach ($report['lines'] as $l) {
                $this->writeRow($w, [
                    (string) $l->date,
                    (string) ($l->number ?? ''),
                    (string) ($l->reference ?? ''),
                    trim((string) ($l->line_memo ?: $l->journal_memo)),
                    (float) $l->debit,
                    (float) $l->credit,
                    (float) $l->balance,
                ]);
            }

            $this->writeRow($w, ['']);
            $this->writeRow($w, ['', '', '', 'Total Periode', (float) $report['total_debit'], (float) $report['total_credit'], ''], $this->totalStyle());
            $this->writeRow($w, ['', '', '', 'Saldo Akhir', '', '', (float) $report['ending']], $this->totalStyle());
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
