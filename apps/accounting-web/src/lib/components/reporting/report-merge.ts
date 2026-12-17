import { money } from '@akunta/ui';
import type {
  BalanceSheetSection,
  IncomeStatementSection,
  TrialBalanceRow,
} from '$lib/api/reporting.js';

export interface MergedBalanceRow {
  id: string;
  code: string;
  name: string;
  internalBalance: string;
  fiscalBalance: string;
}

/** Combine Intern and Fiskal lines of a balance-sheet section by account, sorted by code. */
export function mergeBalanceRows(
  internal: BalanceSheetSection | undefined,
  fiscalSection?: BalanceSheetSection,
): MergedBalanceRow[] {
  const rows = new Map<string, MergedBalanceRow>();

  for (const row of internal?.lines ?? []) {
    rows.set(row.id, {
      id: row.id,
      code: row.code,
      name: row.name,
      internalBalance: row.balance,
      fiscalBalance: '0.00',
    });
  }

  for (const row of fiscalSection?.lines ?? []) {
    const existing = rows.get(row.id);
    if (existing) {
      existing.fiscalBalance = row.balance;
    } else {
      rows.set(row.id, {
        id: row.id,
        code: row.code,
        name: row.name,
        internalBalance: '0.00',
        fiscalBalance: row.balance,
      });
    }
  }

  return [...rows.values()].sort((a, b) => a.code.localeCompare(b.code));
}

export interface MergedIncomeRow {
  id: string;
  code: string;
  name: string;
  internal: string;
  fiscal: string;
}

/** Combine Intern and Fiskal lines of an income-statement section by account, sorted by code. */
export function mergeIncomeLines(
  internal: IncomeStatementSection,
  fiscal: IncomeStatementSection,
): MergedIncomeRow[] {
  const rows = new Map<string, MergedIncomeRow>();
  for (const row of internal.lines) {
    rows.set(row.id, {
      id: row.id,
      code: row.code,
      name: row.name,
      internal: row.balance,
      fiscal: '0.00',
    });
  }
  for (const row of fiscal.lines) {
    const current = rows.get(row.id);
    if (current) current.fiscal = row.balance;
    else
      rows.set(row.id, {
        id: row.id,
        code: row.code,
        name: row.name,
        internal: '0.00',
        fiscal: row.balance,
      });
  }
  return [...rows.values()].sort((a, b) => a.code.localeCompare(b.code));
}

/** `current - previous` as a 2-decimal string (money is never computed with JS floats). */
export function diffAmount(current: string | number, previous: string | number): string {
  return money(current).minus(money(previous)).toFixed(2);
}

export interface MergedCompareRow {
  id: string;
  code: string;
  name: string;
  current: string;
  previous: string;
  diff: string;
  /** The current-period row, when the account has one (debit/credit totals live there). */
  currentRow: TrialBalanceRow | null;
}

/** Match two periods' account lines by account id, sorted by code; missing side counts as 0. */
export function mergeCompareRows(
  current: TrialBalanceRow[],
  previous: TrialBalanceRow[],
): MergedCompareRow[] {
  const rows = new Map<string, MergedCompareRow>();
  for (const row of current) {
    rows.set(row.id, {
      id: row.id,
      code: row.code,
      name: row.name,
      current: row.balance,
      previous: '0.00',
      diff: row.balance,
      currentRow: row,
    });
  }
  for (const row of previous) {
    const existing = rows.get(row.id);
    if (existing) {
      existing.previous = row.balance;
      existing.diff = diffAmount(existing.current, row.balance);
    } else {
      rows.set(row.id, {
        id: row.id,
        code: row.code,
        name: row.name,
        current: '0.00',
        previous: row.balance,
        diff: diffAmount('0', row.balance),
        currentRow: null,
      });
    }
  }
  return [...rows.values()].sort((a, b) => a.code.localeCompare(b.code));
}

/**
 * Change from `previous` to `current` in percent of the previous magnitude
 * (so a loss that shrinks reads as an increase). `null` when there is no base to compare to.
 */
export function percentChange(current: string | number, previous: string | number): number | null {
  const base = money(previous);
  if (base.isZero()) return null;
  return money(current).minus(base).div(base.abs()).times(100).toNumber();
}

/** "+12,5%", "-3,0%", "0,0%" or "-" when there is nothing to compare with. */
export function formatPercent(value: number | null): string {
  if (value === null) return '-';
  const rounded = Math.round(value * 10) / 10;
  const text = new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(Math.abs(rounded));
  if (rounded === 0) return `${text}%`;
  return `${rounded > 0 ? '+' : '-'}${text}%`;
}

/** Soft green for an increase, soft red for a decrease, grey for no change. Meant for small text. */
export function percentToneClass(value: number | null): string {
  if (value === null) return 'text-text-muted/80';
  const rounded = Math.round(value * 10) / 10;
  if (rounded > 0) return 'text-[#5b9f78]';
  if (rounded < 0) return 'text-[#c98481]';
  return 'text-text-muted/80';
}
