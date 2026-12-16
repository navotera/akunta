import { api, ApiError } from './client.js';

export interface PulseRange {
  from: string;
  to: string;
  label: string;
  year: number | null;
  month: number | null;
}

/** Without a year the dashboard covers the active period. */
export interface PulseFilter {
  year?: number | null;
  month?: number | null;
}

function pulseQuery(periodId?: string | null, filter: PulseFilter = {}): string {
  const params = new URLSearchParams();
  if (periodId) params.set('period_id', periodId);
  if (filter.year) params.set('year', String(filter.year));
  if (filter.year && filter.month) params.set('month', String(filter.month));
  return params.size ? `?${params.toString()}` : '';
}

export interface PulseValues {
  current: string;
  previous: string;
}

export interface FinancialPulse {
  entity_id: string;
  period: {
    id: string;
    name: string;
    start_date: string;
    end_date: string;
    status: 'open' | 'closing' | 'closed';
  };
  previous_period: FinancialPulse['period'] | null;
  period_label: string;
  range: PulseRange;
  previous_range: PulseRange | null;
  available_years: number[];
  revenue: PulseValues;
  expenses: PulseValues;
  net_income: PulseValues;
  cash_balance: PulseValues & { account_count: number };
  journals: {
    draft_count: number;
    submitted_count: number;
    rejected_count: number;
    posted_count: number;
  };
  trend: Array<{ label: string; income: string; expense: string }>;
  revenue_composition: Array<{
    account_id: string;
    code: string;
    label: string;
    amount: string;
  }>;
  balance_accounts: Array<{
    account_id: string;
    code: string;
    label: string;
    type: 'asset' | 'liability';
    amount: string;
  }>;
  pending_journals: Array<{
    id: string;
    number: string;
    date: string;
    memo: string | null;
    total: string;
  }>;
}

export interface RecentJournal {
  id: string;
  number: string;
  date: string;
  memo: string | null;
  status: 'draft' | 'submitted' | 'posted' | 'rejected' | 'reversed';
  type: string;
  total: string;
}

export const widgetsApi = {
  financialPulse: (periodId?: string | null, tenantSlug?: string | null, filter?: PulseFilter) =>
    api<{ data: FinancialPulse }>(
      `/api/v1/spa/widgets/financial-pulse${pulseQuery(periodId, filter)}`,
      { tenantSlug, cache: 'no-store' },
    ).then((r) => r.data),

  /** Downloads the dashboard summary workbook (.xlsx) for the same filter. */
  downloadSummary: async (
    periodId: string | null,
    tenantSlug: string | null,
    filter: PulseFilter,
  ): Promise<void> => {
    const headers = new Headers({
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    });
    if (tenantSlug) headers.set('X-Tenant-Slug', tenantSlug);
    const res = await fetch(
      `/api/v1/spa/widgets/financial-pulse/export${pulseQuery(periodId, filter)}`,
      { headers, credentials: 'include', cache: 'no-store' },
    );
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new ApiError(res.status, body);
    }
    const name =
      /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ??
      'ringkasan-dashboard.xlsx';
    const url = URL.createObjectURL(await res.blob());
    const link = Object.assign(document.createElement('a'), { href: url, download: name });
    link.click();
    URL.revokeObjectURL(url);
  },

  recentJournals: (
    limit = 10,
    periodId?: string | null,
    tenantSlug?: string | null,
    journalMode: 'internal' | 'fiscal' = 'internal',
  ) => {
    const params = new URLSearchParams({ limit: String(limit), journal_mode: journalMode });
    if (periodId) params.set('period_id', periodId);

    return api<{ data: RecentJournal[] }>(
      `/api/v1/spa/widgets/recent-journals?${params.toString()}`,
      { tenantSlug, cache: 'no-store' },
    ).then((r) => r.data);
  },
};
