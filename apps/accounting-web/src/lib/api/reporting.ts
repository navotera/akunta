import { api, downloadFile } from './client.js';

export interface SourceRef {
  ref_type: string;
  ref_id: string;
  ref_code?: string | null;
  ref_label?: string | null;
  ref_attrs?: Record<string, unknown> | null;
}

export interface ReportMeta {
  entity_id: string;
  entity_name: string;
  generated_at: string;
}

export interface TrialBalanceRow {
  id: string;
  code: string;
  name: string;
  type: string;
  normal_balance: 'debit' | 'credit';
  total_debit: string;
  total_credit: string;
  balance: string;
}

export interface TrialBalanceData {
  rows: TrialBalanceRow[];
  total_debit: string;
  total_credit: string;
  as_of: string;
  entity_id: string;
  comparison?: {
    internal: TrialBalanceData;
    fiscal: TrialBalanceData;
  };
}

export interface BalanceSheetSection {
  lines: TrialBalanceRow[];
  total: string;
  net_income_ytd?: string;
}

export interface BalanceSheetData {
  entity_id: string;
  as_of: string;
  assets: BalanceSheetSection;
  liabilities: BalanceSheetSection;
  equity: BalanceSheetSection;
  balanced: boolean;
  fiscal?: BalanceSheetData;
}

export interface IncomeStatementSection {
  lines: TrialBalanceRow[];
  total: string;
}

export interface IncomeStatementData {
  entity_id: string;
  period_start: string;
  period_end: string;
  revenue: IncomeStatementSection;
  cogs: IncomeStatementSection;
  gross_profit: string;
  expenses: IncomeStatementSection;
  net_income: string;
  fiscal?: IncomeStatementData;
}

export interface GeneralLedgerLine {
  journal_id: string;
  number: string;
  date: string;
  journal_memo: string | null;
  reference: string | null;
  line_id: string;
  debit: string;
  credit: string;
  line_memo: string | null;
  balance: string;
  source_app: string | null;
  source_ref_type: string | null;
  source_ref_id: string | null;
  metadata: { source?: SourceRef } | null;
}

export interface GeneralLedgerAccount {
  id: string;
  code: string;
  name: string;
  type: string;
  normal_balance: 'debit' | 'credit';
}

export interface GeneralLedgerData {
  account: GeneralLedgerAccount;
  period_start: string;
  period_end: string;
  opening: string;
  ending: string;
  total_debit: string;
  total_credit: string;
  lines: GeneralLedgerLine[];
  fiscal?: GeneralLedgerData;
}

export interface FiscalReconciliationRow {
  account_id: string;
  code: string;
  name: string;
  type: string;
  book_amount: string;
  positive_adjustment: string;
  negative_adjustment: string;
  final_amount: string;
}

export interface FiscalReconciliationData {
  entity_id: string;
  period_start: string;
  period_end: string;
  book_net_income: string;
  positive_adjustments: string;
  negative_adjustments: string;
  final_net_income: string;
  rows: FiscalReconciliationRow[];
}

interface Envelope<T> {
  data: T;
  meta: ReportMeta;
}

export const reportingApi = {
  trialBalance: (
    asOf: string,
    journalMode: 'internal' | 'fiscal' | 'both' = 'internal',
    tenantSlug?: string | null,
  ) =>
    api<Envelope<TrialBalanceData>>(
      `/api/v1/spa/reports/trial-balance?as_of=${encodeURIComponent(asOf)}&journal_mode=${journalMode}`,
      { tenantSlug, cache: 'no-store' },
    ),

  balanceSheet: (
    asOf: string,
    periodStart?: string | null,
    showFiscal = false,
    journalMode: 'internal' | 'fiscal' | 'both' = 'internal',
    tenantSlug?: string | null,
  ) => {
    const params = new URLSearchParams({ as_of: asOf });
    if (periodStart) params.set('period_start', periodStart);
    if (showFiscal) params.set('show_fiscal', '1');
    params.set('journal_mode', journalMode);
    return api<Envelope<BalanceSheetData>>(
      `/api/v1/spa/reports/balance-sheet?${params.toString()}`,
      { tenantSlug, cache: 'no-store' },
    );
  },

  incomeStatement: (
    periodStart: string,
    periodEnd: string,
    journalMode: 'internal' | 'fiscal' | 'both' = 'internal',
    tenantSlug?: string | null,
  ) =>
    api<Envelope<IncomeStatementData>>(
      `/api/v1/spa/reports/income-statement?period_start=${encodeURIComponent(periodStart)}&period_end=${encodeURIComponent(periodEnd)}&journal_mode=${journalMode}`,
      { tenantSlug, cache: 'no-store' },
    ),

  /** Same range and book as incomeStatement(), downloaded as .xlsx. */
  downloadIncomeStatement: (
    periodStart: string,
    periodEnd: string,
    journalMode: 'internal' | 'fiscal' | 'both' = 'internal',
    tenantSlug?: string | null,
    format: 'xlsx' | 'pdf' = 'xlsx',
  ) =>
    downloadFile(
      `/api/v1/spa/reports/income-statement/export?period_start=${encodeURIComponent(periodStart)}&period_end=${encodeURIComponent(periodEnd)}&journal_mode=${journalMode}&format=${format}`,
      `laba-rugi.${format}`,
      tenantSlug,
    ),

  generalLedger: (
    accountId: string,
    periodStart: string,
    periodEnd: string,
    filters: {
      cost_center_id?: string;
      project_id?: string;
      branch_id?: string;
      source_app?: string;
      source_ref_type?: string;
      source_ref_id?: string;
    } = {},
    journalMode: 'internal' | 'fiscal' | 'both' = 'internal',
    tenantSlug?: string | null,
  ) => {
    const params = new URLSearchParams({
      account_id: accountId,
      period_start: periodStart,
      period_end: periodEnd,
    });
    params.set('journal_mode', journalMode);
    for (const [k, v] of Object.entries(filters)) if (v) params.set(k, v);
    return api<Envelope<GeneralLedgerData>>(
      `/api/v1/spa/reports/general-ledger?${params.toString()}`,
      { tenantSlug, cache: 'no-store' },
    );
  },

  /** Same date and book as trialBalance(), downloaded as .xlsx (one sheet per book). */
  downloadTrialBalance: (
    asOf: string,
    journalMode: 'internal' | 'fiscal' | 'both' = 'internal',
    tenantSlug?: string | null,
  ) =>
    downloadFile(
      `/api/v1/spa/reports/trial-balance/export?${new URLSearchParams({ as_of: asOf, journal_mode: journalMode })}`,
      'neraca-saldo.xlsx',
      tenantSlug,
    ),

  /** Same date range and book as balanceSheet(), downloaded as .xlsx (one sheet per book). */
  downloadBalanceSheet: (
    asOf: string,
    periodStart: string | null,
    journalMode: 'internal' | 'fiscal' | 'both' = 'internal',
    tenantSlug?: string | null,
  ) => {
    const params = new URLSearchParams({ as_of: asOf, journal_mode: journalMode });
    if (periodStart) params.set('period_start', periodStart);
    return downloadFile(
      `/api/v1/spa/reports/balance-sheet/export?${params}`,
      'neraca.xlsx',
      tenantSlug,
    );
  },

  /** Same account, range, filters and book as generalLedger(), downloaded as .xlsx. */
  downloadGeneralLedger: (
    accountId: string,
    periodStart: string,
    periodEnd: string,
    filters: Record<string, string | undefined> = {},
    journalMode: 'internal' | 'fiscal' | 'both' = 'internal',
    tenantSlug?: string | null,
  ) => {
    const params = new URLSearchParams({
      account_id: accountId,
      period_start: periodStart,
      period_end: periodEnd,
      journal_mode: journalMode,
    });
    for (const [k, v] of Object.entries(filters)) if (v) params.set(k, v);
    return downloadFile(
      `/api/v1/spa/reports/general-ledger/export?${params}`,
      'buku-besar.xlsx',
      tenantSlug,
    );
  },

  fiscalReconciliation: (periodStart: string, periodEnd: string, tenantSlug?: string | null) =>
    api<Envelope<FiscalReconciliationData>>(
      `/api/v1/spa/reports/fiscal-reconciliation?period_start=${encodeURIComponent(periodStart)}&period_end=${encodeURIComponent(periodEnd)}`,
      { tenantSlug, cache: 'no-store' },
    ),
};
