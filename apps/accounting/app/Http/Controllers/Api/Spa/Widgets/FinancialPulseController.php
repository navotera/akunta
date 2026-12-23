<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\Spa\Widgets;

use App\Http\Controllers\Api\Spa\Concerns\AuthorizesBookAccess;
use App\Http\Controllers\Api\Spa\Concerns\ResolvesTenant;
use App\Http\Controllers\Controller;
use App\Models\Account;
use App\Models\Journal;
use App\Models\JournalEntry;
use App\Models\Period;
use App\Services\Reporting\Export\XlsxExporter;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\Response;

class FinancialPulseController extends Controller
{
    use AuthorizesBookAccess;
    use ResolvesTenant;

    public function show(Request $request): JsonResponse
    {
        return response()->json(['data' => $this->summary($request)]);
    }

    public function export(Request $request, XlsxExporter $xlsx): Response
    {
        // The PDF is built in the browser from the `show` payload, behind `report.export_pdf`.
        $request->validate(['format' => ['nullable', 'in:xlsx']]);
        $summary = $this->summary($request);

        return $xlsx->exportDashboardSummary($summary, $summary['revenue_by_month'], $this->resolveEntity($request)->name);
    }

    /** @return array<string, mixed> */
    private function summary(Request $request): array
    {
        $entity = $this->resolveEntity($request);
        abort_unless($entity->is_active, 422, 'Entitas yang dipilih sedang nonaktif.');
        $data = $request->validate([
            'period_id' => ['nullable', 'string'],
            'year' => ['nullable', 'integer', 'between:2000,2100', 'required_with:month'],
            'month' => ['nullable', 'integer', 'between:1,12'],
        ]);
        $period = $this->resolvePeriod($entity->id, $data['period_id'] ?? null);
        $previousPeriod = Period::query()
            ->where('entity_id', $entity->id)
            ->whereDate('end_date', '<', $period->start_date)
            ->latest('end_date')
            ->first();
        [$range, $previousRange] = $this->resolveRange(
            $period,
            $previousPeriod,
            isset($data['year']) ? (int) $data['year'] : null,
            isset($data['month']) ? (int) $data['month'] : null,
        );
        $journalMode = $this->isInspector($request) ? Journal::MODE_FISCAL : Journal::MODE_INTERNAL;
        $current = $this->rangeTotals($entity->id, $range['from'], $range['to'], $journalMode);
        $previous = $previousRange
            ? $this->rangeTotals($entity->id, $previousRange['from'], $previousRange['to'], $journalMode)
            : $this->emptyTotals();
        $cashAccountIds = $this->cashAccountIds($entity->id);

        return [
            'entity_id' => $entity->id,
            'period' => $this->periodPayload($period),
            'previous_period' => $previousPeriod ? $this->periodPayload($previousPeriod) : null,
            'period_label' => $range['label'],
            'range' => $range,
            'previous_range' => $previousRange,
            'available_years' => $this->availableYears($entity->id, (int) substr($range['from'], 0, 4)),
            'revenue' => ['current' => $current['revenue'], 'previous' => $previous['revenue']],
            'expenses' => ['current' => $current['total_expenses'], 'previous' => $previous['total_expenses']],
            'net_income' => ['current' => $current['net_income'], 'previous' => $previous['net_income']],
            'cash_balance' => [
                'current' => $this->accountBalance($entity->id, $cashAccountIds, $range['to'], $journalMode),
                'previous' => $previousRange
                    ? $this->accountBalance($entity->id, $cashAccountIds, $previousRange['to'], $journalMode)
                    : '0.00',
                'account_count' => count($cashAccountIds),
            ],
            'journals' => $this->journalCounts($entity->id, $range['from'], $range['to'], $journalMode),
            'trend' => $this->trend($entity->id, $range['from'], $range['to'], $journalMode),
            'revenue_composition' => $this->revenueComposition($entity->id, $range['from'], $range['to'], $journalMode),
            'revenue_by_month' => $this->revenueByMonth($entity->id, $range['from'], $range['to'], $journalMode),
            'balance_accounts' => $this->balanceAccounts($entity->id, $range['to'], $journalMode),
            'pending_journals' => $this->pendingJournals($entity->id, $range['from'], $range['to'], $journalMode),
        ];
    }

    /**
     * Dashboard figures cover a date range: a whole year, one month of it, or (without a
     * year) the active period. Date filters let a year span several periods.
     *
     * @return array{0: array{from: string, to: string, label: string, year: ?int, month: ?int}, 1: ?array{from: string, to: string, label: string, year: ?int, month: ?int}}
     */
    private function resolveRange(Period $period, ?Period $previousPeriod, ?int $year, ?int $month): array
    {
        if ($year === null) {
            $range = fn (Period $p): array => [
                'from' => $p->start_date->toDateString(),
                'to' => $p->end_date->toDateString(),
                'label' => $p->name,
                'year' => null,
                'month' => null,
            ];

            return [$range($period), $previousPeriod ? $range($previousPeriod) : null];
        }

        $make = function (Carbon $start, bool $monthly): array {
            $end = $monthly ? $start->copy()->endOfMonth() : $start->copy()->endOfYear();

            return [
                'from' => $start->toDateString(),
                'to' => $end->toDateString(),
                'label' => $monthly ? $start->translatedFormat('F Y') : 'Tahun '.$start->year,
                'year' => $start->year,
                'month' => $monthly ? $start->month : null,
            ];
        };
        $start = Carbon::create($year, $month ?? 1, 1)->startOfDay();
        $previousStart = $month === null ? $start->copy()->subYear() : $start->copy()->subMonthNoOverflow();

        return [$make($start, $month !== null), $make($previousStart, $month !== null)];
    }

    /** @return list<int> */
    private function availableYears(string $entityId, int $selected): array
    {
        $bounds = Period::query()
            ->where('entity_id', $entityId)
            ->selectRaw('MIN(start_date) as first, MAX(end_date) as last')
            ->first();
        $first = $bounds?->first ? (int) substr((string) $bounds->first, 0, 4) : $selected;
        $last = $bounds?->last ? (int) substr((string) $bounds->last, 0, 4) : $selected;

        return range(max(min($first, $selected), $selected - 20), max($last, $selected));
    }

    private function resolvePeriod(string $entityId, ?string $periodId): Period
    {
        $query = Period::query()->where('entity_id', $entityId);
        if ($periodId) {
            $period = (clone $query)->whereKey($periodId)->first();
            if (! $period) {
                throw ValidationException::withMessages([
                    'period_id' => 'Periode aktif bukan milik entitas yang dipilih.',
                ]);
            }

            return $period;
        }

        $period = (clone $query)
            ->whereDate('start_date', '<=', now()->toDateString())
            ->whereDate('end_date', '>=', now()->toDateString())
            ->latest('start_date')
            ->first() ?? (clone $query)->latest('start_date')->first();
        if (! $period) {
            throw ValidationException::withMessages([
                'period_id' => 'Periode aktif tidak ditemukan pada entitas yang dipilih.',
            ]);
        }

        return $period;
    }

    /** @return array{id: string, name: string, start_date: string, end_date: string, status: string} */
    private function periodPayload(Period $period): array
    {
        return [
            'id' => $period->id,
            'name' => $period->name,
            'start_date' => $period->start_date->toDateString(),
            'end_date' => $period->end_date->toDateString(),
            'status' => $period->status,
        ];
    }

    /** @return array{revenue: string, cogs: string, expenses: string, total_expenses: string, net_income: string} */
    private function emptyTotals(): array
    {
        return ['revenue' => '0.00', 'cogs' => '0.00', 'expenses' => '0.00', 'total_expenses' => '0.00', 'net_income' => '0.00'];
    }

    /** @return array{revenue: string, cogs: string, expenses: string, total_expenses: string, net_income: string} */
    private function rangeTotals(string $entityId, string $from, string $to, string $journalMode): array
    {
        $rows = $this->postedEntries($entityId, $journalMode)
            ->whereBetween('journals.date', [$from, $to])
            ->whereIn('accounts.type', ['revenue', 'cogs', 'expense'])
            ->select(['accounts.type', 'accounts.normal_balance'])
            ->selectRaw('SUM(journal_entries.debit) as debit')
            ->selectRaw('SUM(journal_entries.credit) as credit')
            ->groupBy('accounts.type', 'accounts.normal_balance')
            ->get();
        $totals = $this->emptyTotals();
        foreach ($rows as $row) {
            $amount = $row->normal_balance === 'debit'
                ? bcsub((string) $row->debit, (string) $row->credit, 2)
                : bcsub((string) $row->credit, (string) $row->debit, 2);
            $bucket = $row->type === 'revenue' ? 'revenue' : ($row->type === 'cogs' ? 'cogs' : 'expenses');
            $totals[$bucket] = bcadd($totals[$bucket], $amount, 2);
        }
        $totals['total_expenses'] = bcadd($totals['cogs'], $totals['expenses'], 2);
        $totals['net_income'] = bcsub($totals['revenue'], $totals['total_expenses'], 2);

        return $totals;
    }

    /** @return array{draft_count: int, submitted_count: int, rejected_count: int, posted_count: int} */
    private function journalCounts(string $entityId, string $from, string $to, string $journalMode): array
    {
        $row = Journal::query()
            ->where('entity_id', $entityId)
            ->whereBetween('date', [$from, $to])
            ->where('journal_mode', $journalMode)
            ->selectRaw('SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) as draft_count', [Journal::STATUS_DRAFT])
            ->selectRaw('SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) as submitted_count', [Journal::STATUS_SUBMITTED])
            ->selectRaw('SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) as rejected_count', [Journal::STATUS_REJECTED])
            ->selectRaw('SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) as posted_count', [Journal::STATUS_POSTED])
            ->first();

        return [
            'draft_count' => (int) ($row->draft_count ?? 0),
            'submitted_count' => (int) ($row->submitted_count ?? 0),
            'rejected_count' => (int) ($row->rejected_count ?? 0),
            'posted_count' => (int) ($row->posted_count ?? 0),
        ];
    }

    /** @return Builder<JournalEntry> */
    private function postedEntries(string $entityId, string $journalMode): Builder
    {
        return JournalEntry::query()
            ->join('journals', 'journals.id', '=', 'journal_entries.journal_id')
            ->join('accounts', 'accounts.id', '=', 'journal_entries.account_id')
            ->where('journals.entity_id', $entityId)
            ->where('accounts.entity_id', $entityId)
            ->where('journals.status', Journal::STATUS_POSTED)
            ->whereNull('journals.deleted_at')
            ->where('journals.journal_mode', $journalMode);
    }

    /** @return list<string> */
    private function cashAccountIds(string $entityId): array
    {
        $accounts = Account::withTrashed()
            ->where('entity_id', $entityId)
            ->where('type', 'asset')
            ->get(['id', 'parent_account_id', 'name', 'is_postable']);
        $cashParents = $accounts
            ->filter(fn (Account $account): bool => str_contains(mb_strtolower($account->name), 'kas dan setara kas'))
            ->pluck('id')
            ->all();

        return $accounts
            ->filter(function (Account $account) use ($cashParents): bool {
                if (! $account->is_postable) {
                    return false;
                }
                $name = mb_strtolower($account->name);

                return in_array($account->parent_account_id, $cashParents, true)
                    || str_contains($name, 'kas')
                    || str_contains($name, 'bank')
                    || str_contains($name, 'payment gateway');
            })
            ->pluck('id')->values()->all();
    }

    /** @param list<string> $accountIds */
    private function accountBalance(string $entityId, array $accountIds, string $asOf, string $journalMode): string
    {
        if ($accountIds === []) {
            return '0.00';
        }
        $row = $this->postedEntries($entityId, $journalMode)
            ->whereIn('accounts.id', $accountIds)
            ->whereDate('journals.date', '<=', $asOf)
            ->selectRaw('COALESCE(SUM(journal_entries.debit - journal_entries.credit), 0) as balance')
            ->first();

        return number_format((float) ($row->balance ?? 0), 2, '.', '');
    }

    /**
     * Daily points for a range up to two months, otherwise one point per calendar month.
     *
     * @return list<array{label: string, income: string, expense: string}>
     */
    private function trend(string $entityId, string $from, string $to, string $journalMode): array
    {
        $start = Carbon::parse($from)->startOfDay();
        $end = Carbon::parse($to)->startOfDay();
        $daily = $start->diffInDays($end) + 1 <= 62;
        $keyOf = fn (Carbon $date): string => $date->format($daily ? 'Y-m-d' : 'Y-m');
        $buckets = [];
        for ($cursor = $start->copy(); $cursor->lte($end); $daily ? $cursor->addDay() : $cursor->addMonthNoOverflow()->startOfMonth()) {
            $buckets[$keyOf($cursor)] = [
                'label' => $cursor->translatedFormat($daily ? 'd M' : 'M'),
                'income' => '0.00',
                'expense' => '0.00',
            ];
        }

        $rows = $this->postedEntries($entityId, $journalMode)
            ->whereBetween('journals.date', [$from, $to])
            ->whereIn('accounts.type', ['revenue', 'cogs', 'expense'])
            ->get(['journals.date', 'accounts.type', 'accounts.normal_balance', 'journal_entries.debit', 'journal_entries.credit']);
        foreach ($rows as $row) {
            $key = $keyOf(Carbon::parse($row->date));
            if (! isset($buckets[$key])) {
                continue;
            }
            $amount = $row->normal_balance === 'debit'
                ? bcsub((string) $row->debit, (string) $row->credit, 2)
                : bcsub((string) $row->credit, (string) $row->debit, 2);
            $side = $row->type === 'revenue' ? 'income' : 'expense';
            $buckets[$key][$side] = bcadd($buckets[$key][$side], $amount, 2);
        }

        return array_values($buckets);
    }

    /**
     * Revenue per account per calendar month of the range, for the summary download.
     *
     * @return array{months: list<string>, rows: list<array{code: string, label: string, amounts: list<string>, total: string}>}
     */
    private function revenueByMonth(string $entityId, string $from, string $to, string $journalMode): array
    {
        $months = [];
        for ($cursor = Carbon::parse($from)->startOfMonth(); $cursor->lte(Carbon::parse($to)); $cursor->addMonthNoOverflow()) {
            $months[$cursor->format('Y-m')] = $cursor->translatedFormat('M Y');
        }
        $rows = [];
        $entries = $this->postedEntries($entityId, $journalMode)
            ->whereBetween('journals.date', [$from, $to])
            ->where('accounts.type', 'revenue')
            ->select(['accounts.id', 'accounts.code', 'accounts.name', 'journals.date'])
            ->selectRaw('SUM(journal_entries.debit) as debit')
            ->selectRaw('SUM(journal_entries.credit) as credit')
            ->groupBy('accounts.id', 'accounts.code', 'accounts.name', 'journals.date')
            ->orderBy('accounts.code')
            ->get();
        foreach ($entries as $entry) {
            $rows[$entry->id] ??= ['code' => $entry->code, 'label' => $entry->name, 'amounts' => array_fill_keys(array_keys($months), '0.00'), 'total' => '0.00'];
            $month = Carbon::parse($entry->date)->format('Y-m');
            $amount = bcsub((string) $entry->credit, (string) $entry->debit, 2);
            $rows[$entry->id]['amounts'][$month] = bcadd($rows[$entry->id]['amounts'][$month], $amount, 2);
            $rows[$entry->id]['total'] = bcadd($rows[$entry->id]['total'], $amount, 2);
        }

        return [
            'months' => array_values($months),
            'rows' => array_values(array_map(fn (array $row): array => ['amounts' => array_values($row['amounts'])] + $row, $rows)),
        ];
    }

    /** @return list<array{account_id: string, code: string, label: string, amount: string}> */
    private function revenueComposition(string $entityId, string $from, string $to, string $journalMode): array
    {
        return $this->postedEntries($entityId, $journalMode)
            ->whereBetween('journals.date', [$from, $to])
            ->where('accounts.type', 'revenue')
            ->select(['accounts.id as account_id', 'accounts.code', 'accounts.name as label'])
            ->selectRaw('SUM(journal_entries.credit - journal_entries.debit) as amount')
            ->groupBy('accounts.id', 'accounts.code', 'accounts.name')
            ->orderByDesc('amount')->limit(6)->get()
            ->map(fn ($row): array => [
                'account_id' => $row->account_id,
                'code' => $row->code,
                'label' => $row->label,
                'amount' => number_format((float) $row->amount, 2, '.', ''),
            ])->all();
    }

    /** @return list<array{account_id: string, code: string, label: string, type: string, amount: string}> */
    private function balanceAccounts(string $entityId, string $asOf, string $journalMode): array
    {
        return $this->postedEntries($entityId, $journalMode)
            ->whereDate('journals.date', '<=', $asOf)
            ->whereIn('accounts.type', ['asset', 'liability'])
            ->select(['accounts.id as account_id', 'accounts.code', 'accounts.name as label', 'accounts.type', 'accounts.normal_balance'])
            ->selectRaw('SUM(journal_entries.debit) as debit')
            ->selectRaw('SUM(journal_entries.credit) as credit')
            ->groupBy('accounts.id', 'accounts.code', 'accounts.name', 'accounts.type', 'accounts.normal_balance')
            ->get()
            ->map(function ($row): array {
                $amount = $row->normal_balance === 'debit'
                    ? bcsub((string) $row->debit, (string) $row->credit, 2)
                    : bcsub((string) $row->credit, (string) $row->debit, 2);

                return ['account_id' => $row->account_id, 'code' => $row->code, 'label' => $row->label, 'type' => $row->type, 'amount' => $amount];
            })
            ->filter(fn (array $row): bool => bccomp($row['amount'], '0.00', 2) !== 0)
            ->sortByDesc(fn (array $row): float => abs((float) $row['amount']))
            ->take(8)->values()->all();
    }

    /** @return list<array{id: string, number: string, date: string, memo: ?string, total: string}> */
    private function pendingJournals(string $entityId, string $from, string $to, string $journalMode): array
    {
        return Journal::query()
            ->where('entity_id', $entityId)
            ->whereBetween('date', [$from, $to])
            ->where('journal_mode', $journalMode)
            ->where('status', Journal::STATUS_SUBMITTED)
            ->withSum('entries as total_debit', 'debit')
            ->latest('date')->limit(5)
            ->get(['id', 'number', 'date', 'memo'])
            ->map(fn (Journal $journal): array => [
                'id' => $journal->id,
                'number' => $journal->number,
                'date' => $journal->date->toDateString(),
                'memo' => $journal->memo,
                'total' => (string) ($journal->total_debit ?? 0),
            ])->all();
    }
}
