<?php

declare(strict_types=1);

namespace App\Services\Reporting\Export;

use Dompdf\Dompdf;
use Dompdf\Options;
use Illuminate\Http\Response;

/**
 * Renders the same report payloads as XlsxExporter into a printable PDF (Blade view → dompdf).
 */
class PdfExporter
{
    /** One section per book: Intern/Fiskal, or both when the report carries a `fiscal` section. */
    public function exportIncomeStatement(array $report, string $entityName): Response
    {
        $books = isset($report['fiscal']) ? [$report, $report['fiscal']] : [$report];
        $suffix = count($books) > 1 ? 'intern-fiskal' : ($report['journal_mode'] ?? 'internal');

        return $this->render(
            'exports.income-statement',
            ['books' => $books, 'entityName' => $entityName],
            $this->filename('laba-rugi-'.$suffix, $report['period_start'].'_'.$report['period_end']),
        );
    }

    /**
     * @param  array<string, mixed>  $summary  FinancialPulseController payload
     * @param  array{months: list<string>, rows: list<array{code: string, label: string, amounts: list<string>, total: string}>}  $pivot
     */
    public function exportDashboardSummary(array $summary, array $pivot, string $entityName): Response
    {
        $range = $summary['range'];
        $columnTotals = array_fill(0, count($pivot['months']), '0.00');
        $grandTotal = '0.00';
        foreach ($pivot['rows'] as $row) {
            foreach ($row['amounts'] as $index => $amount) {
                $columnTotals[$index] = bcadd($columnTotals[$index], $amount, 2);
            }
            $grandTotal = bcadd($grandTotal, $row['total'], 2);
        }

        return $this->render('exports.dashboard-summary', [
            'summary' => $summary,
            'pivot' => $pivot,
            'columnTotals' => $columnTotals,
            'grandTotal' => $grandTotal,
            'entityName' => $entityName,
        ], $this->filename('ringkasan-dashboard', $range['from'].'_'.$range['to']), 'landscape');
    }

    private function render(string $view, array $data, string $filename, string $orientation = 'portrait'): Response
    {
        $options = new Options;
        $options->setIsRemoteEnabled(false);
        $options->setDefaultFont('DejaVu Sans');

        $dompdf = new Dompdf($options);
        $dompdf->loadHtml(view($view, $data + ['generatedAt' => now()->toDateTimeString()])->render());
        $dompdf->setPaper('A4', $orientation);
        $dompdf->render();

        return new Response((string) $dompdf->output(), 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => 'attachment; filename="'.$filename.'"',
            'Cache-Control' => 'no-store, no-cache',
        ]);
    }

    private function filename(string $base, string $tag): string
    {
        return preg_replace('/[^A-Za-z0-9_\-\.]/', '-', $base.'-'.$tag).'.pdf';
    }
}
