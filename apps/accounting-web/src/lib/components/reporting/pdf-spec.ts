import type {
  BalanceSheetData,
  GeneralLedgerData,
  GeneralLedgerLine,
  IncomeStatementData,
  TrialBalanceData,
} from '$lib/api/reporting.js';
import type { FinancialPulse } from '$lib/api/widgets.js';
import type { SourceRefAggregateMeta, SourceRefAggregateRow } from '$lib/api/source-ref.js';
import { money } from '@akunta/ui';
import { formatDate } from '$lib/utils/date.js';
import { formatReportAmount } from '$lib/utils/report-amount.js';
import {
  diffAmount,
  formatPercent,
  mergeBalanceRows,
  mergeCompareRows,
  mergeIncomeLines,
  percentChange,
} from './report-merge.js';

/**
 * Renderer-independent description of a report table. Each report page maps its
 * already-loaded data into this shape, so the PDF always matches what is on screen.
 */
export type PdfRowKind = 'normal' | 'section' | 'subtotal' | 'total' | 'note';

export interface PdfColumn {
  header: string;
  align?: 'left' | 'right' | 'center';
  /** Fixed column width in mm; remaining columns share the rest. */
  width?: number;
  /**
   * Styling role: `muted` = previous-period figures (grey), `current` = this period's header
   * (soft green), `delta` = percent change (green up / red down by its sign).
   */
  tone?: 'muted' | 'current' | 'delta';
}

export interface PdfRow {
  kind?: PdfRowKind;
  /** One cell per column. A `section` row only uses cells[0] and spans every column. */
  cells: string[];
}

export interface PdfTable {
  /** Printed as a full-width row above the column headers. */
  heading?: string;
  columns: PdfColumn[];
  rows: PdfRow[];
  /** Denser type for tables with many columns. */
  compact?: boolean;
}

export interface ReportPdfSpec {
  title: string;
  /** Period / as-of line, e.g. "01 Jan 2026 s/d 31 Des 2026". */
  rangeText: string;
  /** Short book code printed in the footer: "BI", "BF" or "BI, BF". No explanation. */
  bookCode: string;
  /** Extra lines under the range (e.g. selected account). */
  details?: string[];
  columns: PdfColumn[];
  rows: PdfRow[];
  /** Further tables printed below the main one. */
  extraTables?: PdfTable[];
  /** Base file name, without extension. */
  filenameBase: string;
  /** Wide tables default to landscape. */
  preferLandscape?: boolean;
}

export type PdfBook = 'internal' | 'fiscal' | 'both';

/** The same report for the previous period ("Bandingkan periode sebelumnya"). */
export interface PdfCompare<T> {
  previous: T;
  /** Human readable previous range, printed under the title (e.g. "01 Jan 2025 s/d 31 Des 2025"). */
  rangeText: string;
}

export function bookCode(book: PdfBook): string {
  return book === 'both' ? 'BI, BF' : book === 'fiscal' ? 'BF' : 'BI';
}

// Whether the report being built shows amounts in thousands (see `scaled`).
let scaleThousands = false;
const rp = (value: string | number): string => formatReportAmount(value, scaleThousands);

/** "Rp 300 (+60,0%)": the difference with its percent change; just the amount without a base. */
function withPercent(amount: string, current: string, previous: string): string {
  const pct = percentChange(current, previous);
  return pct === null ? amount : `${amount} (${formatPercent(pct)})`;
}
const num = (value: string | number): string => formatReportAmount(value, scaleThousands, false);

function rangeText(start: string, end: string): string {
  return `${formatDate(start)} s/d ${formatDate(end)}`;
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function balanceSheetPdfImpl(
  report: BalanceSheetData,
  book: PdfBook,
  fiscal: BalanceSheetData | undefined = book === 'both' ? report.fiscal : undefined,
  compare?: PdfCompare<BalanceSheetData>,
): ReportPdfSpec {
  const second = fiscal ?? compare?.previous;
  const columns: PdfColumn[] = [
    { header: 'Kode', width: 24 },
    { header: 'Nama Akun' },
    ...(compare
      ? [
          {
            header: `Per ${formatDate(compare.previous.as_of)}`,
            align: 'right' as const,
            width: 36,
            tone: 'muted' as const,
          },
          {
            header: `Per ${formatDate(report.as_of)}`,
            align: 'right' as const,
            width: 36,
            tone: 'current' as const,
          },
          { header: 'Selisih', align: 'right' as const, width: 46, tone: 'delta' as const },
        ]
      : [
          { header: book === 'fiscal' ? 'Fiskal' : 'Intern', align: 'right' as const, width: 40 },
          ...(fiscal ? [{ header: 'Fiskal', align: 'right' as const, width: 40 }] : []),
        ]),
  ];
  // Previous period first, then this period, percent change, difference.
  const values = (a: string, b: string) =>
    compare
      ? [rp(b), rp(a), withPercent(rp(diffAmount(a, b)), a, b)]
      : fiscal
        ? [rp(a), rp(b)]
        : [rp(a)];
  const rows: PdfRow[] = [];

  const sectionRows = (
    title: string,
    key: 'assets' | 'liabilities' | 'equity',
    totalLabel: string,
  ) => {
    rows.push({ kind: 'section', cells: [title] });
    for (const r of mergeBalanceRows(report[key], second?.[key])) {
      rows.push({ cells: [r.code, r.name, ...values(r.internalBalance, r.fiscalBalance)] });
    }
    if (key === 'equity') {
      rows.push({
        kind: 'note',
        cells: [
          '-',
          'Laba Bersih YTD (auto)',
          ...values(
            report.equity.net_income_ytd ?? '0.00',
            second?.equity.net_income_ytd ?? '0.00',
          ),
        ],
      });
    }
    rows.push({
      kind: 'subtotal',
      cells: ['', totalLabel, ...values(report[key].total, second?.[key].total ?? '0.00')],
    });
  };

  sectionRows('ASET', 'assets', 'Total Aset');
  sectionRows('LIABILITAS', 'liabilities', 'Total Liabilitas');
  sectionRows('EKUITAS', 'equity', 'Total Ekuitas');
  rows.push({
    kind: 'total',
    cells: [
      '',
      'Total Liabilitas + Ekuitas',
      ...values(
        (Number(report.liabilities.total) + Number(report.equity.total)).toFixed(2),
        second ? (Number(second.liabilities.total) + Number(second.equity.total)).toFixed(2) : '0',
      ),
    ],
  });

  return {
    title: 'Neraca',
    rangeText: `Per ${formatDate(report.as_of)}`,
    bookCode: bookCode(book),
    ...(compare ? { details: [`Pembanding: Per ${formatDate(compare.previous.as_of)}`] } : {}),
    columns,
    rows,
    filenameBase: `neraca-${report.as_of}`,
    ...(compare ? { preferLandscape: true } : {}),
  };
}

function incomeStatementPdfImpl(
  report: IncomeStatementData,
  book: PdfBook,
  compare?: PdfCompare<IncomeStatementData>,
): ReportPdfSpec {
  const fiscal = book === 'both' ? report.fiscal : undefined;
  const second = fiscal ?? compare?.previous;
  const columns: PdfColumn[] = [
    { header: 'Kode', width: 24 },
    { header: 'Akun' },
    ...(compare
      ? [
          { header: 'Sebelumnya', align: 'right' as const, width: 36, tone: 'muted' as const },
          { header: 'Periode Ini', align: 'right' as const, width: 36, tone: 'current' as const },
          { header: 'Selisih', align: 'right' as const, width: 46, tone: 'delta' as const },
        ]
      : [
          {
            header: book === 'fiscal' ? 'Fiskal' : fiscal ? 'Intern' : 'Nilai',
            align: 'right' as const,
            width: 40,
          },
          ...(fiscal ? [{ header: 'Fiskal', align: 'right' as const, width: 40 }] : []),
        ]),
  ];
  // Previous period first, then this period, percent change, difference.
  const values = (a: string, b?: string) =>
    compare
      ? [rp(b ?? '0.00'), rp(a), withPercent(rp(diffAmount(a, b ?? '0.00')), a, b ?? '0.00')]
      : fiscal
        ? [rp(a), rp(b ?? '0.00')]
        : [rp(a)];
  const rows: PdfRow[] = [];

  const sections = [
    { label: 'Pendapatan', key: 'revenue' as const },
    { label: 'Harga Pokok Penjualan', key: 'cogs' as const },
    { label: 'Beban Operasional', key: 'expenses' as const },
  ];
  for (const s of sections) {
    rows.push({ kind: 'section', cells: [s.label.toUpperCase()] });
    if (second) {
      for (const r of mergeIncomeLines(report[s.key], second[s.key])) {
        rows.push({ cells: [r.code, r.name, ...values(r.internal, r.fiscal)] });
      }
    } else {
      for (const r of report[s.key].lines) {
        rows.push({ cells: [r.code, r.name, ...values(r.balance)] });
      }
    }
    rows.push({
      kind: 'subtotal',
      cells: ['', `Total ${s.label}`, ...values(report[s.key].total, second?.[s.key].total)],
    });
  }
  rows.push({
    kind: 'total',
    cells: ['', 'Laba Kotor', ...values(report.gross_profit, second?.gross_profit)],
  });
  rows.push({
    kind: 'total',
    cells: ['', 'Laba Bersih', ...values(report.net_income, second?.net_income)],
  });

  return {
    title: 'Laba Rugi',
    rangeText: rangeText(report.period_start, report.period_end),
    bookCode: bookCode(book),
    ...(compare ? { details: [`Pembanding: ${compare.rangeText}`] } : {}),
    columns,
    rows,
    filenameBase: `laba-rugi-${report.period_start}_${report.period_end}`,
    ...(compare ? { preferLandscape: true } : {}),
  };
}

function trialBalancePdfImpl(
  report: TrialBalanceData,
  book: PdfBook,
  compare?: PdfCompare<TrialBalanceData>,
): ReportPdfSpec {
  const both = book === 'both' && report.comparison;
  if (both) {
    const internalRows = new Map(report.comparison!.internal.rows.map((r) => [r.id, r]));
    const fiscalRows = new Map(report.comparison!.fiscal.rows.map((r) => [r.id, r]));
    const ids = [...new Set([...internalRows.keys(), ...fiscalRows.keys()])];
    const rows: PdfRow[] = ids.map((id) => {
      const i = internalRows.get(id);
      const f = fiscalRows.get(id);
      const base = i ?? f;
      return {
        cells: [
          base?.code ?? '',
          base?.name ?? '',
          num(i?.total_debit ?? '0'),
          num(f?.total_debit ?? '0'),
          num(i?.total_credit ?? '0'),
          num(f?.total_credit ?? '0'),
          num(i?.balance ?? '0'),
          num(f?.balance ?? '0'),
        ],
      };
    });
    const ci = report.comparison!.internal;
    const cf = report.comparison!.fiscal;
    rows.push({
      kind: 'total',
      cells: [
        '',
        'Total',
        num(ci.total_debit),
        num(cf.total_debit),
        num(ci.total_credit),
        num(cf.total_credit),
        '',
        '',
      ],
    });
    return {
      title: 'Neraca Saldo',
      rangeText: `Per ${formatDate(report.as_of)}`,
      bookCode: bookCode(book),
      columns: [
        { header: 'Kode', width: 20 },
        { header: 'Nama Akun' },
        { header: 'Debit Intern', align: 'right', width: 28 },
        { header: 'Debit Fiskal', align: 'right', width: 28 },
        { header: 'Kredit Intern', align: 'right', width: 28 },
        { header: 'Kredit Fiskal', align: 'right', width: 28 },
        { header: 'Saldo Intern', align: 'right', width: 28 },
        { header: 'Saldo Fiskal', align: 'right', width: 28 },
      ],
      rows,
      filenameBase: `neraca-saldo-${report.as_of}`,
      preferLandscape: true,
    };
  }

  if (compare) {
    const merged = mergeCompareRows(report.rows, compare.previous.rows);
    const rows: PdfRow[] = merged.map((r) => ({
      cells: [
        r.code,
        r.name,
        num(r.currentRow?.total_debit ?? '0'),
        num(r.currentRow?.total_credit ?? '0'),
        num(r.previous),
        num(r.current),
        withPercent(num(r.diff), r.current, r.previous),
      ],
    }));
    if (merged.length > 0) {
      rows.push({
        kind: 'total',
        cells: [
          '',
          'Total',
          num(report.total_debit),
          num(report.total_credit),
          '',
          report.total_debit === report.total_credit ? 'Balance' : 'Tidak balance',
          '',
        ],
      });
    }
    return {
      title: 'Neraca Saldo',
      rangeText: `Per ${formatDate(report.as_of)}`,
      bookCode: bookCode(book),
      details: [`Pembanding: Per ${formatDate(compare.previous.as_of)}`],
      columns: [
        { header: 'Kode', width: 22 },
        { header: 'Nama Akun' },
        { header: 'Debit', align: 'right', width: 30 },
        { header: 'Kredit', align: 'right', width: 30 },
        {
          header: `Saldo ${formatDate(compare.previous.as_of)}`,
          align: 'right',
          width: 34,
          tone: 'muted',
        },
        {
          header: `Saldo ${formatDate(report.as_of)}`,
          align: 'right',
          width: 34,
          tone: 'current',
        },
        { header: 'Selisih', align: 'right', width: 42, tone: 'delta' },
      ],
      rows,
      filenameBase: `neraca-saldo-${report.as_of}`,
      preferLandscape: true,
    };
  }

  const rows: PdfRow[] = report.rows.map((r) => ({
    cells: [r.code, r.name, num(r.total_debit), num(r.total_credit), num(r.balance)],
  }));
  if (report.rows.length > 0) {
    rows.push({
      kind: 'total',
      cells: [
        '',
        'Total',
        num(report.total_debit),
        num(report.total_credit),
        report.total_debit === report.total_credit ? 'Balance' : 'Tidak balance',
      ],
    });
  }
  return {
    title: 'Neraca Saldo',
    rangeText: `Per ${formatDate(report.as_of)}`,
    bookCode: bookCode(book),
    columns: [
      { header: 'Kode', width: 24 },
      { header: 'Nama Akun' },
      { header: 'Debit', align: 'right', width: 36 },
      { header: 'Kredit', align: 'right', width: 36 },
      { header: 'Saldo', align: 'right', width: 36 },
    ],
    rows,
    filenameBase: `neraca-saldo-${report.as_of}`,
  };
}

function ledgerSource(line: GeneralLedgerLine): string {
  const meta = line.metadata?.source;
  if (meta?.ref_label) return meta.ref_label;
  if (meta?.ref_code) return meta.ref_code;
  if (line.source_ref_id) return `${line.source_ref_type}:${line.source_ref_id}`;
  return '-';
}

function generalLedgerPdfImpl(report: GeneralLedgerData, book: PdfBook): ReportPdfSpec {
  const fiscal = book === 'both' ? report.fiscal : undefined;
  const details = [`Akun: ${report.account.code} - ${report.account.name}`];
  const base = {
    title: 'Buku Besar',
    rangeText: rangeText(report.period_start, report.period_end),
    bookCode: bookCode(book),
    details,
    filenameBase: `buku-besar-${slug(report.account.code)}-${report.period_start}_${report.period_end}`,
    preferLandscape: true,
  };

  if (fiscal) {
    const lines = [
      ...report.lines.map((line) => ({ book: 'internal' as const, line })),
      ...fiscal.lines.map((line) => ({ book: 'fiscal' as const, line })),
    ].sort(
      (a, b) =>
        a.line.date.localeCompare(b.line.date) || a.line.number.localeCompare(b.line.number),
    );
    const pick = (item: (typeof lines)[number], b: 'internal' | 'fiscal', v: string) =>
      item.book === b ? num(v) : '0';
    const rows: PdfRow[] = [
      {
        kind: 'note',
        cells: [
          '',
          '',
          `Saldo Awal (${formatDate(report.period_start)})`,
          '',
          '',
          '',
          '',
          '',
          num(report.opening),
          num(fiscal.opening),
        ],
      },
      ...lines.map<PdfRow>((item) => ({
        cells: [
          formatDate(item.line.date),
          item.line.number,
          item.line.line_memo ?? item.line.journal_memo ?? '-',
          ledgerSource(item.line),
          pick(item, 'internal', item.line.debit),
          pick(item, 'fiscal', item.line.debit),
          pick(item, 'internal', item.line.credit),
          pick(item, 'fiscal', item.line.credit),
          pick(item, 'internal', item.line.balance),
          pick(item, 'fiscal', item.line.balance),
        ],
      })),
      {
        kind: 'total',
        cells: [
          '',
          '',
          'Total',
          '',
          num(report.total_debit),
          num(fiscal.total_debit),
          num(report.total_credit),
          num(fiscal.total_credit),
          num(report.ending),
          num(fiscal.ending),
        ],
      },
    ];
    return {
      ...base,
      columns: [
        { header: 'Tanggal', width: 22 },
        { header: 'No. Jurnal', width: 28 },
        { header: 'Keterangan' },
        { header: 'Sumber', width: 24 },
        { header: 'Debit Intern', align: 'right', width: 24 },
        { header: 'Debit Fiskal', align: 'right', width: 24 },
        { header: 'Kredit Intern', align: 'right', width: 24 },
        { header: 'Kredit Fiskal', align: 'right', width: 24 },
        { header: 'Saldo Intern', align: 'right', width: 24 },
        { header: 'Saldo Fiskal', align: 'right', width: 24 },
      ],
      rows,
    };
  }

  const rows: PdfRow[] = [
    {
      kind: 'note',
      cells: [
        '',
        '',
        `Saldo Awal (${formatDate(report.period_start)})`,
        '',
        '',
        '',
        num(report.opening),
      ],
    },
    ...report.lines.map<PdfRow>((l) => ({
      cells: [
        formatDate(l.date),
        l.number,
        l.line_memo ?? l.journal_memo ?? '-',
        ledgerSource(l),
        Number(l.debit) > 0 ? num(l.debit) : '-',
        Number(l.credit) > 0 ? num(l.credit) : '-',
        num(l.balance),
      ],
    })),
  ];
  if (report.lines.length > 0) {
    rows.push({
      kind: 'total',
      cells: [
        '',
        '',
        'Total',
        '',
        num(report.total_debit),
        num(report.total_credit),
        num(report.ending),
      ],
    });
  }
  return {
    ...base,
    columns: [
      { header: 'Tanggal', width: 24 },
      { header: 'No. Jurnal', width: 32 },
      { header: 'Keterangan' },
      { header: 'Sumber', width: 32 },
      { header: 'Debit', align: 'right', width: 30 },
      { header: 'Kredit', align: 'right', width: 30 },
      { header: 'Saldo', align: 'right', width: 30 },
    ],
    rows,
  };
}

function dashboardSummaryPdfImpl(pulse: FinancialPulse): ReportPdfSpec {
  const { range, previous_range: previous, revenue_by_month: pivot } = pulse;
  const right = (header: string): PdfColumn => ({ header, align: 'right' });
  const sum = (values: string[]) =>
    values.reduce((total, value) => total.plus(money(value)), money(0)).toFixed(2);
  const indicators = [
    ['Saldo Kas & Bank', pulse.cash_balance],
    ['Pendapatan', pulse.revenue],
    ['Beban', pulse.expenses],
    ['Laba Bersih', pulse.net_income],
  ] as const;

  return {
    title: 'Ringkasan Dashboard',
    rangeText: rangeText(range.from, range.to),
    bookCode: bookCode('internal'),
    columns: [
      { header: 'Indikator' },
      right(range.label),
      right(previous?.label ?? 'Periode sebelumnya'),
    ],
    rows: indicators.map(([label, values]) => ({
      cells: [label, rp(values.current), rp(values.previous)],
    })),
    extraTables: [
      {
        heading: 'Tren Pendapatan & Beban',
        columns: [{ header: 'Periode' }, right('Pendapatan'), right('Beban'), right('Laba Bersih')],
        rows: pulse.trend.map((point) => ({
          cells: [
            point.label,
            num(point.income),
            num(point.expense),
            num(diffAmount(point.income, point.expense)),
          ],
        })),
      },
      {
        heading: 'Komposisi Pendapatan',
        compact: pivot.months.length > 4,
        columns: [
          { header: 'Kode' },
          { header: 'Akun Pendapatan' },
          ...pivot.months.map(right),
          right('Grand Total'),
        ],
        rows: [
          ...pivot.rows.map((row) => ({
            cells: [row.code, row.label, ...row.amounts.map(num), num(row.total)],
          })),
          {
            kind: 'total' as const,
            cells: [
              '',
              'Grand Total',
              ...pivot.months.map((_, i) => num(sum(pivot.rows.map((row) => row.amounts[i])))),
              num(sum(pivot.rows.map((row) => row.total))),
            ],
          },
        ],
      },
    ],
    filenameBase: `ringkasan-dashboard-${range.from}_${range.to}`,
    preferLandscape: pivot.months.length > 4,
  };
}

function subsidiaryLedgerPdfImpl(
  meta: SourceRefAggregateMeta,
  rows: SourceRefAggregateRow[],
  fiscal: { meta: SourceRefAggregateMeta; rows: SourceRefAggregateRow[] } | null,
  book: PdfBook,
): ReportPdfSpec {
  const base = {
    title: 'Buku Pembantu',
    rangeText: rangeText(meta.period_start, meta.period_end),
    bookCode: bookCode(book),
    details: [`Sumber: ${meta.source_app} - ${meta.ref_type}`],
    filenameBase: `buku-pembantu-${slug(`${meta.source_app}-${meta.ref_type}`)}-${meta.period_start}_${meta.period_end}`,
  };

  if (fiscal) {
    const merged = new Map<
      string,
      {
        code: string | null;
        label: string | null;
        i: SourceRefAggregateRow | null;
        f: SourceRefAggregateRow | null;
      }
    >();
    for (const r of rows) merged.set(r.ref_id, { code: r.code, label: r.label, i: r, f: null });
    for (const r of fiscal.rows) {
      const cur = merged.get(r.ref_id);
      if (cur) cur.f = r;
      else merged.set(r.ref_id, { code: r.code, label: r.label, i: null, f: r });
    }
    const out: PdfRow[] = [...merged.entries()].map(([id, m]) => ({
      cells: [
        m.code ?? '-',
        m.label ?? id,
        String(m.i?.entry_count ?? 0),
        String(m.f?.entry_count ?? 0),
        num(m.i?.total_debit ?? '0'),
        num(m.f?.total_debit ?? '0'),
        num(m.i?.total_credit ?? '0'),
        num(m.f?.total_credit ?? '0'),
        num(m.i?.net ?? '0'),
        num(m.f?.net ?? '0'),
      ],
    }));
    out.push({
      kind: 'total',
      cells: [
        '',
        'Total',
        '',
        '',
        num(meta.totals.debit),
        num(fiscal.meta.totals.debit),
        num(meta.totals.credit),
        num(fiscal.meta.totals.credit),
        '',
        '',
      ],
    });
    return {
      ...base,
      columns: [
        { header: 'Kode', width: 22 },
        { header: 'Nama' },
        { header: 'Entri Intern', align: 'right', width: 20 },
        { header: 'Entri Fiskal', align: 'right', width: 20 },
        { header: 'Debit Intern', align: 'right', width: 26 },
        { header: 'Debit Fiskal', align: 'right', width: 26 },
        { header: 'Kredit Intern', align: 'right', width: 26 },
        { header: 'Kredit Fiskal', align: 'right', width: 26 },
        { header: 'Net Intern', align: 'right', width: 26 },
        { header: 'Net Fiskal', align: 'right', width: 26 },
      ],
      rows: out,
      preferLandscape: true,
    };
  }

  const out: PdfRow[] = rows.map((r) => ({
    cells: [
      r.code ?? '-',
      r.label ?? r.ref_id,
      String(r.entry_count),
      num(r.total_debit),
      num(r.total_credit),
      num(r.net),
    ],
  }));
  if (rows.length > 0) {
    out.push({
      kind: 'total',
      cells: ['', 'Total', '', num(meta.totals.debit), num(meta.totals.credit), ''],
    });
  }
  return {
    ...base,
    columns: [
      { header: 'Kode', width: 26 },
      { header: 'Nama' },
      { header: 'Jumlah Entri', align: 'right', width: 28 },
      { header: 'Total Debit', align: 'right', width: 34 },
      { header: 'Total Kredit', align: 'right', width: 34 },
      { header: 'Net (D-K)', align: 'right', width: 34 },
    ],
    rows: out,
  };
}

/** Options shared by every PDF builder. */
export interface PdfAmountOptions {
  /** Show amounts in thousands ("dalam ribuan"). */
  thousands?: boolean;
}

/** What the PDF dialog can ask a page to build. */
export interface PdfBuildOptions {
  compare: boolean;
  thousands: boolean;
}

/** Runs one synchronous spec build with the chosen amount unit. */
function scaled(opts: PdfAmountOptions | undefined, build: () => ReportPdfSpec): ReportPdfSpec {
  const before = scaleThousands;
  scaleThousands = Boolean(opts?.thousands);
  try {
    // Every scaled amount carries its own "rb" unit, so the PDF needs no separate note.
    return build();
  } finally {
    scaleThousands = before;
  }
}

export const balanceSheetPdf = (
  report: BalanceSheetData,
  book: PdfBook,
  fiscal?: BalanceSheetData,
  compare?: PdfCompare<BalanceSheetData>,
  opts?: PdfAmountOptions,
): ReportPdfSpec => scaled(opts, () => balanceSheetPdfImpl(report, book, fiscal, compare));

export const incomeStatementPdf = (
  report: IncomeStatementData,
  book: PdfBook,
  compare?: PdfCompare<IncomeStatementData>,
  opts?: PdfAmountOptions,
): ReportPdfSpec => scaled(opts, () => incomeStatementPdfImpl(report, book, compare));

export const trialBalancePdf = (
  report: TrialBalanceData,
  book: PdfBook,
  compare?: PdfCompare<TrialBalanceData>,
  opts?: PdfAmountOptions,
): ReportPdfSpec => scaled(opts, () => trialBalancePdfImpl(report, book, compare));

export const generalLedgerPdf = (
  report: GeneralLedgerData,
  book: PdfBook,
  opts?: PdfAmountOptions,
): ReportPdfSpec => scaled(opts, () => generalLedgerPdfImpl(report, book));

export const subsidiaryLedgerPdf = (
  meta: SourceRefAggregateMeta,
  rows: SourceRefAggregateRow[],
  fiscal: { meta: SourceRefAggregateMeta; rows: SourceRefAggregateRow[] } | null,
  book: PdfBook,
  opts?: PdfAmountOptions,
): ReportPdfSpec => scaled(opts, () => subsidiaryLedgerPdfImpl(meta, rows, fiscal, book));

export const dashboardSummaryPdf = (pulse: FinancialPulse, opts?: PdfAmountOptions) =>
  scaled(opts, () => dashboardSummaryPdfImpl(pulse));
