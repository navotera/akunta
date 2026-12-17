<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\Spa;

use Akunta\Rbac\Models\Entity;
use App\Http\Controllers\Api\Spa\Concerns\AuthorizesBookAccess;
use App\Http\Controllers\Api\Spa\Concerns\ResolvesTenant;
use App\Http\Controllers\Controller;
use App\Models\Journal;
use App\Services\Reporting\BalanceSheetService;
use App\Services\Reporting\Export\PdfExporter;
use App\Services\Reporting\Export\XlsxExporter;
use App\Services\Reporting\FiscalReconciliationService;
use App\Services\Reporting\GeneralLedgerService;
use App\Services\Reporting\IncomeStatementService;
use App\Services\Reporting\TrialBalanceService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\Response;

class ReportingController extends Controller
{
    use AuthorizesBookAccess, ResolvesTenant;

    public function __construct(
        private readonly TrialBalanceService $trialBalance,
        private readonly BalanceSheetService $balanceSheet,
        private readonly IncomeStatementService $incomeStatement,
        private readonly GeneralLedgerService $generalLedger,
        private readonly FiscalReconciliationService $fiscalReconciliation,
    ) {}

    public function trialBalance(Request $request): JsonResponse
    {
        [$report, $entity] = $this->trialBalanceReport($request);

        return response()->json([
            'data' => $report,
            'meta' => [
                'entity_id' => $entity->id,
                'entity_name' => $entity->name,
                'generated_at' => now()->toIso8601String(),
            ],
        ]);
    }

    /** Same date, book and authorization as trialBalance(), as an xlsx download (one sheet per book). */
    public function trialBalanceExport(Request $request, XlsxExporter $xlsx): Response
    {
        $request->validate(['format' => 'nullable|in:xlsx']);
        [$report, $entity] = $this->trialBalanceReport($request);
        $books = isset($report['comparison'])
            ? ['Intern' => $report['comparison']['internal'], 'Fiskal' => $report['comparison']['fiscal']]
            : [$this->bookLabel($request) => $report];

        return $xlsx->exportTrialBalance($books, $entity->name, $report['as_of']);
    }

    /** @return array{0: array<string, mixed>, 1: Entity} */
    private function trialBalanceReport(Request $request): array
    {
        $entity = $this->resolveEntity($request);
        $data = $request->validate([
            'as_of' => 'required|date_format:Y-m-d',
            'journal_mode' => 'nullable|in:internal,fiscal,both',
        ]);
        $mode = $data['journal_mode'] ?? Journal::MODE_INTERNAL;
        if ($mode === 'both') {
            $this->authorizeBookRead($request, Journal::MODE_INTERNAL);
            $this->authorizeBookRead($request, Journal::MODE_FISCAL);
        } else {
            $this->authorizeBookRead($request, $mode);
        }

        return [$this->trialBalance->compute($entity->id, $data['as_of'], $mode), $entity];
    }

    public function balanceSheet(Request $request): JsonResponse
    {
        [$report, $entity] = $this->balanceSheetReport($request);

        return response()->json([
            'data' => $report,
            'meta' => [
                'entity_id' => $entity->id,
                'entity_name' => $entity->name,
                'generated_at' => now()->toIso8601String(),
            ],
        ]);
    }

    /** Same date, book and authorization as balanceSheet(), as an xlsx download (one sheet per book). */
    public function balanceSheetExport(Request $request, XlsxExporter $xlsx): Response
    {
        $request->validate(['format' => 'nullable|in:xlsx']);
        [$report, $entity] = $this->balanceSheetReport($request);
        $books = [$this->bookLabel($request) => $report];
        if (isset($report['fiscal'])) {
            $books = ['Intern' => $report, 'Fiskal' => $report['fiscal']];
        }

        return $xlsx->exportBalanceSheet($books, $entity->name, $report['as_of']);
    }

    /** @return array{0: array<string, mixed>, 1: Entity} */
    private function balanceSheetReport(Request $request): array
    {
        $entity = $this->resolveEntity($request);
        $data = $request->validate([
            'as_of' => 'required|date_format:Y-m-d',
            'period_start' => 'nullable|date_format:Y-m-d|before_or_equal:as_of',
            'show_fiscal' => 'sometimes|boolean',
            'journal_mode' => 'nullable|in:internal,fiscal,both',
        ]);
        $mode = $data['journal_mode'] ?? Journal::MODE_INTERNAL;
        if ($mode === 'both') {
            $this->authorizeBookRead($request, Journal::MODE_INTERNAL);
            $this->authorizeBookRead($request, Journal::MODE_FISCAL);
        } else {
            $this->authorizeBookRead($request, $mode);
        }

        $primaryMode = $mode === 'both' ? Journal::MODE_INTERNAL : $mode;

        $report = $this->balanceSheet->compute(
            $entity->id,
            $data['as_of'],
            $data['period_start'] ?? null,
            $primaryMode,
        );
        if ($mode === 'both' || ($request->boolean('show_fiscal') && $primaryMode === Journal::MODE_INTERNAL)) {
            $this->authorizeBookRead($request, Journal::MODE_FISCAL);
            $report['fiscal'] = $this->balanceSheet->compute(
                $entity->id,
                $data['as_of'],
                $data['period_start'] ?? null,
                Journal::MODE_FISCAL,
            );
        }

        return [$report, $entity];
    }

    public function incomeStatement(Request $request): JsonResponse
    {
        [$report, $entity] = $this->incomeStatementReport($request);

        return response()->json([
            'data' => $report,
            'meta' => [
                'entity_id' => $entity->id,
                'entity_name' => $entity->name,
                'generated_at' => now()->toIso8601String(),
            ],
        ]);
    }

    /** Same range, book and authorization as incomeStatement(), as an xlsx (default) or pdf download. */
    public function incomeStatementExport(Request $request, XlsxExporter $xlsx, PdfExporter $pdf): Response
    {
        $format = $request->validate(['format' => 'nullable|in:xlsx,pdf'])['format'] ?? 'xlsx';
        [$report, $entity] = $this->incomeStatementReport($request);

        return $format === 'pdf'
            ? $pdf->exportIncomeStatement($report, $entity->name)
            : $xlsx->exportIncomeStatement($report, $entity->name);
    }

    /** @return array{0: array<string, mixed>, 1: Entity} */
    private function incomeStatementReport(Request $request): array
    {
        $entity = $this->resolveEntity($request);
        $data = $request->validate([
            'period_start' => 'required|date_format:Y-m-d',
            'period_end' => 'required|date_format:Y-m-d|after_or_equal:period_start',
            'journal_mode' => 'nullable|in:internal,fiscal,both',
        ]);
        $mode = $data['journal_mode'] ?? Journal::MODE_INTERNAL;
        if ($mode === 'both') {
            $this->authorizeBookRead($request, Journal::MODE_INTERNAL);
            $this->authorizeBookRead($request, Journal::MODE_FISCAL);
        } else {
            $this->authorizeBookRead($request, $mode);
        }

        $primaryMode = $mode === 'both' ? Journal::MODE_INTERNAL : $mode;

        $report = $this->incomeStatement->compute(
            $entity->id,
            $data['period_start'],
            $data['period_end'],
            $primaryMode,
        );
        $report['journal_mode'] = $primaryMode;
        if ($mode === 'both') {
            $report['fiscal'] = $this->incomeStatement->compute(
                $entity->id,
                $data['period_start'],
                $data['period_end'],
                Journal::MODE_FISCAL,
            );
            $report['fiscal']['journal_mode'] = Journal::MODE_FISCAL;
        }

        return [$report, $entity];
    }

    public function generalLedger(Request $request): JsonResponse
    {
        [$report, $entity] = $this->generalLedgerReport($request);

        return response()->json([
            'data' => $report,
            'meta' => [
                'entity_id' => $entity->id,
                'entity_name' => $entity->name,
                'generated_at' => now()->toIso8601String(),
            ],
        ]);
    }

    /** Same account, range, filters, book and authorization as generalLedger(), as an xlsx download. */
    public function generalLedgerExport(Request $request, XlsxExporter $xlsx): Response
    {
        $request->validate(['format' => 'nullable|in:xlsx']);
        [$report, $entity] = $this->generalLedgerReport($request);
        $books = [$this->bookLabel($request) => $report];
        if (isset($report['fiscal'])) {
            $books = ['Intern' => $report, 'Fiskal' => $report['fiscal']];
        }

        return $xlsx->exportGeneralLedger($books, $entity->name);
    }

    /** @return array{0: array<string, mixed>, 1: Entity} */
    private function generalLedgerReport(Request $request): array
    {
        $entity = $this->resolveEntity($request);
        $data = $request->validate([
            'account_id' => 'required|string|size:26',
            'period_start' => 'required|date_format:Y-m-d',
            'period_end' => 'required|date_format:Y-m-d|after_or_equal:period_start',
            'cost_center_id' => 'nullable|string|size:26',
            'project_id' => 'nullable|string|size:26',
            'branch_id' => 'nullable|string|size:26',
            'source_app' => 'nullable|string|max:40',
            'source_ref_type' => 'nullable|string|max:40',
            'source_ref_id' => 'nullable|string|max:80',
            'journal_mode' => 'nullable|in:internal,fiscal,both',
        ]);
        $mode = $data['journal_mode'] ?? Journal::MODE_INTERNAL;
        if ($mode === 'both') {
            $this->authorizeBookRead($request, Journal::MODE_INTERNAL);
            $this->authorizeBookRead($request, Journal::MODE_FISCAL);
        } else {
            $this->authorizeBookRead($request, $mode);
        }

        $primaryMode = $mode === 'both' ? Journal::MODE_INTERNAL : $mode;

        $filters = array_filter([
            'cost_center_id' => $data['cost_center_id'] ?? null,
            'project_id' => $data['project_id'] ?? null,
            'branch_id' => $data['branch_id'] ?? null,
            'source_app' => $data['source_app'] ?? null,
            'source_ref_type' => $data['source_ref_type'] ?? null,
            'source_ref_id' => $data['source_ref_id'] ?? null,
        ]);

        $report = $this->generalLedger->compute(
            $entity->id,
            $data['account_id'],
            $data['period_start'],
            $data['period_end'],
            $filters,
            $primaryMode,
        );
        if ($mode === 'both') {
            $report['fiscal'] = $this->generalLedger->compute(
                $entity->id,
                $data['account_id'],
                $data['period_start'],
                $data['period_end'],
                $filters,
                Journal::MODE_FISCAL,
            );
        }

        return [$report, $entity];
    }

    /** Sheet label of a single-book request (validation already limited journal_mode). */
    private function bookLabel(Request $request): string
    {
        return $request->query('journal_mode') === Journal::MODE_FISCAL ? 'Fiskal' : 'Intern';
    }

    public function fiscalReconciliation(Request $request): JsonResponse
    {
        $entity = $this->resolveEntity($request);
        $this->authorizeBookRead($request, Journal::MODE_FISCAL);
        abort_unless(
            $request->user()?->hasPermission('fiscal.adjustment.read', $entity->id),
            403,
            'Anda tidak memiliki izin melihat rekonsiliasi Fiskal.',
        );
        $data = $request->validate([
            'period_start' => 'required|date_format:Y-m-d',
            'period_end' => 'required|date_format:Y-m-d|after_or_equal:period_start',
        ]);

        return response()->json([
            'data' => $this->fiscalReconciliation->compute(
                $entity->id,
                $data['period_start'],
                $data['period_end'],
            ),
            'meta' => [
                'entity_id' => $entity->id,
                'entity_name' => $entity->name,
                'generated_at' => now()->toIso8601String(),
            ],
        ]);
    }

    private function resolveEntity(Request $request): Entity
    {
        $tenantSlug = $request->header('X-Tenant-Slug');
        $entity = null;
        if ($tenantSlug) {
            $entity = Entity::find($tenantSlug);
        }
        $entity ??= Auth::user()?->getDefaultTenant();

        if (! $entity instanceof Entity) {
            throw ValidationException::withMessages(['tenant' => 'Tenant not resolvable.']);
        }

        return $entity;
    }
}
