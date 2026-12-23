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

    private function render(string $view, array $data, string $filename): Response
    {
        $options = new Options;
        $options->setIsRemoteEnabled(false);
        $options->setDefaultFont('DejaVu Sans');

        $dompdf = new Dompdf($options);
        $dompdf->loadHtml(view($view, $data + ['generatedAt' => now()->toDateTimeString()])->render());
        $dompdf->setPaper('A4');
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
