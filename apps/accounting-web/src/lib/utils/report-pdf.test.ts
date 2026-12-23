import { describe, expect, it } from 'vitest';
import type { BalanceSheetData, IncomeStatementData } from '$lib/api/reporting.js';
import type { FinancialPulse } from '$lib/api/widgets.js';
import {
  balanceSheetPdf,
  dashboardSummaryPdf,
  incomeStatementPdf,
  trialBalancePdf,
  type ReportPdfSpec,
} from '$lib/components/reporting/pdf-spec.js';
import {
  buildReportPdf,
  buildReportPreview,
  DEFAULT_REPORT_PDF_OPTIONS,
  reportPdfFilename,
  type ReportPdfOptions,
} from './report-pdf.js';

const line = (id: string, code: string, name: string, balance: string) => ({
  id,
  code,
  name,
  type: 'asset',
  normal_balance: 'debit' as const,
  total_debit: balance,
  total_credit: '0.00',
  balance,
});

const balanceSheet = (scale = 1): BalanceSheetData => ({
  entity_id: 'e1',
  as_of: '2026-11-28',
  assets: {
    lines: [line('a1', '1-100', 'Kas', String(1000 * scale))],
    total: String(1000 * scale),
  },
  liabilities: {
    lines: [line('l1', '2-100', 'Utang', String(400 * scale))],
    total: String(400 * scale),
  },
  equity: {
    lines: [line('q1', '3-100', 'Modal', String(500 * scale))],
    total: String(600 * scale),
    net_income_ytd: String(100 * scale),
  },
  balanced: true,
});

const ctx = {
  workspaceName: 'PT Contoh Sejahtera',
  workspaceAddress: 'Jl. Contoh No. 1\nJakarta Selatan',
  generatedBy: 'Dede',
  generatedAt: new Date(2026, 10, 28, 15, 30),
};

async function pdfText(spec: ReportPdfSpec, options: Partial<ReportPdfOptions> = {}) {
  const doc = await buildReportPdf(spec, { ...DEFAULT_REPORT_PDF_OPTIONS, ...options }, ctx);
  return { doc, text: doc.output() };
}

describe('report PDF specs', () => {
  it('maps a single-book balance sheet to rows with section and total kinds', () => {
    const spec = balanceSheetPdf(balanceSheet(), 'internal');
    expect(spec.columns.map((c) => c.header)).toEqual(['Kode', 'Nama Akun', 'Intern']);
    expect(spec.rangeText).toContain('Per ');
    const kinds = spec.rows.map((r) => r.kind ?? 'normal');
    expect(kinds.filter((k) => k === 'section')).toHaveLength(3);
    expect(spec.rows.at(-1)?.cells[1]).toBe('Total Liabilitas + Ekuitas');
    // Liabilities 400 + equity 600 = 1.000 matches assets.
    expect(spec.rows.at(-1)?.cells[2]).toBe('Rp 1.000');
    spec.rows.forEach((r) => {
      if (r.kind !== 'section') expect(r.cells).toHaveLength(spec.columns.length);
    });
  });

  it('adds a Fiskal column when both books are shown', () => {
    const report = { ...balanceSheet(), fiscal: balanceSheet(2) };
    const spec = balanceSheetPdf(report, 'both');
    expect(spec.columns.map((c) => c.header)).toEqual(['Kode', 'Nama Akun', 'Intern', 'Fiskal']);
    expect(spec.bookCode).toBe('BI, BF');
    spec.rows.forEach((r) => {
      if (r.kind !== 'section') expect(r.cells).toHaveLength(4);
    });
  });

  it('builds an income statement spec with the date range', () => {
    const empty = { lines: [], total: '0.00' };
    const report: IncomeStatementData = {
      entity_id: 'e1',
      period_start: '2026-01-01',
      period_end: '2026-12-31',
      revenue: { lines: [line('r1', '4-100', 'Penjualan', '500')], total: '500' },
      cogs: empty,
      gross_profit: '500',
      expenses: empty,
      net_income: '500',
    };
    const spec = incomeStatementPdf(report, 'fiscal');
    expect(spec.rangeText).toContain(' s/d ');
    expect(spec.bookCode).toBe('BF');
    expect(spec.filenameBase).toBe('laba-rugi-2026-01-01_2026-12-31');
  });
});

describe('buildReportPdf', () => {
  const spec = balanceSheetPdf(balanceSheet(), 'internal');

  it('prints the workspace name, title and range in the header', async () => {
    const { text } = await pdfText(spec);
    expect(text).toContain('PT Contoh Sejahtera');
    expect(text).toContain('Neraca');
    // Book is shown as a bare code in the footer, never spelled out.
    expect(text).toContain('(BI) Tj');
    expect(text).not.toContain('Buku Intern');
    expect(text).not.toContain('Buku Fiskal');
    expect(text).toContain('Kas');
  });

  it('includes generated date, author, footnote and page numbers only when enabled', async () => {
    const on = (
      await pdfText(spec, {
        showGeneratedAt: true,
        showGeneratedBy: true,
        showPageNumbers: true,
        footnote: 'Catatan kaki uji.',
      })
    ).text;
    expect(on).toContain('Dibuat pada');
    expect(on).toContain('oleh Dede');
    expect(on).toContain('Catatan kaki uji.');
    expect(on).toContain('Halaman 1 dari 1');

    const off = (
      await pdfText(spec, {
        showGeneratedAt: false,
        showGeneratedBy: false,
        showPageNumbers: false,
        footnote: '',
      })
    ).text;
    expect(off).not.toContain('Dibuat pada');
    expect(off).not.toContain('oleh Dede');
    expect(off).not.toContain('Halaman 1');
  });

  it('prints the workspace address under the name only when enabled and available', async () => {
    const on = (await pdfText(spec, { showAddress: true })).text;
    expect(on).toContain('Jl. Contoh No. 1');
    expect(on).toContain('Jakarta Selatan');

    const off = (await pdfText(spec, { showAddress: false })).text;
    expect(off).not.toContain('Jl. Contoh No. 1');

    // No address in the Entity Profile: nothing printed, no blank gap or error.
    const doc = await buildReportPdf(
      spec,
      { ...DEFAULT_REPORT_PDF_OPTIONS, showAddress: true },
      { ...ctx, workspaceAddress: '' },
    );
    expect(doc.output()).not.toContain('Jl. Contoh');
  });

  it('centres the letterhead and title and draws a thin rule under the letterhead', async () => {
    const doc = await buildReportPdf(spec, DEFAULT_REPORT_PDF_OPTIONS, ctx);
    const text = doc.output();
    // Thin rule across the content width, below the address and above the title.
    const rule = text.match(/39\.68\d* ([\d.]+) m\s*555\.59\d* \1 l/);
    expect(rule).not.toBeNull();
    const y = (re: RegExp) => Number(text.match(re)![1]);
    const ruleY = Number(rule![1]);
    expect(ruleY).toBeLessThan(y(/[\d.]+ ([\d.]+) Td\s*\(Jl\. Contoh No\. 1\) Tj/));
    expect(ruleY).toBeGreaterThan(y(/[\d.]+ ([\d.]+) Td\s*\(Neraca\) Tj/));
    const pageWidth = doc.internal.pageSize.getWidth();
    // Centred text is placed from the page middle, so the name starts well right of the margin.
    const nameX = text.match(/([\d.]+) [\d.]+ Td\s*\(PT Contoh Sejahtera\) Tj/);
    expect(nameX).not.toBeNull();
    const mm = Number(nameX![1]) / (72 / 25.4);
    expect(mm).toBeGreaterThan(30); // left margin is 14 mm: it is not left-aligned
    expect(mm).toBeLessThan(pageWidth / 2);
  });

  it('honours orientation', async () => {
    const portrait = (await pdfText(spec, { landscape: false })).doc;
    const landscape = (await pdfText(spec, { landscape: true })).doc;
    expect(portrait.internal.pageSize.getWidth()).toBeLessThan(
      portrait.internal.pageSize.getHeight(),
    );
    expect(landscape.internal.pageSize.getWidth()).toBeGreaterThan(
      landscape.internal.pageSize.getHeight(),
    );
  });

  it('repeats the header and numbers every page of a long report', async () => {
    const long: ReportPdfSpec = {
      ...spec,
      rows: Array.from({ length: 120 }, (_, i) => ({
        cells: [`1-${i}`, `Akun ${i}`, 'Rp 1.000'],
      })),
    };
    const { doc, text } = await pdfText(long);
    const pages = doc.getNumberOfPages();
    expect(pages).toBeGreaterThan(1);
    expect(text.split('PT Contoh Sejahtera').length - 1).toBe(pages);
    expect(text).toContain(`Halaman ${pages} dari ${pages}`);
  });

  it('builds a safe file name from the workspace and report', () => {
    expect(reportPdfFilename(spec, ctx)).toBe('pt-contoh-sejahtera-neraca-2026-11-28.pdf');
  });
});

describe('HTML preview fidelity', () => {
  const longName =
    'Biaya perjalanan dinas luar kota untuk kunjungan ke cabang dan pelanggan utama '.repeat(3);
  const spec: ReportPdfSpec = {
    ...balanceSheetPdf(balanceSheet(), 'internal'),
    rows: [
      { kind: 'section', cells: ['ASET'] },
      ...Array.from({ length: 90 }, (_, i) => ({
        cells: [`1-${i}`, i % 7 === 0 ? longName : `Akun ${i}`, 'Rp 1.000'],
      })),
      { kind: 'total', cells: ['', 'Total', 'Rp 90.000'] },
    ],
  };

  it('replays exactly the drawing commands that end up in the PDF', async () => {
    const { buildReportPdf: build } = await import('./report-pdf.js');
    const { renderPreviewHtml } = await import('./report-preview.js');
    const ops: import('./report-preview.js').PreviewOp[] = [];
    const doc = await build(spec, DEFAULT_REPORT_PDF_OPTIONS, ctx, ops);
    const stream = doc.output();

    const count = (re: RegExp) => stream.match(re)?.length ?? 0;
    // Same number of text runs, rectangles and lines in the recording as in the real PDF.
    // (Empty strings draw nothing, so they are not recorded.)
    expect(ops.filter((o) => o.type === 'text').length).toBe(count(/\) Tj/g) - count(/\(\) Tj/g));
    expect(ops.filter((o) => o.type === 'rect').length).toBe(count(/ re\n/g));
    expect(ops.filter((o) => o.type === 'line').length).toBe(count(/ l\n/g));

    const pages = doc.getNumberOfPages();
    expect(pages).toBeGreaterThan(1);
    const html = renderPreviewHtml(ops, pages, 210, 297);
    expect(html.match(/<svg class="page"/g)).toHaveLength(pages);
    expect(new Set(ops.map((o) => o.page)).size).toBe(pages);
  });

  it('shows the same texts as the PDF, page by page, and the same toggles', async () => {
    const withAll = await buildReportPreview(spec, DEFAULT_REPORT_PDF_OPTIONS, ctx);
    expect(withAll.html).toContain('PT Contoh Sejahtera');
    expect(withAll.html).toContain('Jl. Contoh No. 1');
    expect(withAll.html).toContain('>BI<');
    expect(withAll.html).toContain(`Halaman ${withAll.pages} dari ${withAll.pages}`);

    const pdf = await buildReportPdf(spec, DEFAULT_REPORT_PDF_OPTIONS, ctx);
    expect(pdf.getNumberOfPages()).toBe(withAll.pages);

    const minimal = await buildReportPreview(
      spec,
      {
        ...DEFAULT_REPORT_PDF_OPTIONS,
        showAddress: false,
        showGeneratedAt: false,
        showPageNumbers: false,
      },
      ctx,
    );
    expect(minimal.html).not.toContain('Jl. Contoh No. 1');
    expect(minimal.html).not.toContain('Dibuat pada');
    expect(minimal.html).not.toContain('>Halaman 1 dari');
  });

  it('escapes user-provided text so the preview cannot inject markup', async () => {
    const { html } = await buildReportPreview(
      spec,
      { ...DEFAULT_REPORT_PDF_OPTIONS, footnote: '<img src=x onerror=alert(1)> & "q"' },
      { ...ctx, workspaceName: '<script>alert(1)</script> PT' },
    );
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; PT');
    expect(html).toContain('&amp; &quot;q&quot;');
  });
});

describe('comparison with the previous period', () => {
  it('adds previous and difference columns to the balance sheet', () => {
    const previous = { ...balanceSheet(0.5), as_of: '2025-12-31' };
    const spec = balanceSheetPdf(balanceSheet(), 'internal', undefined, {
      previous,
      rangeText: 'Per 31 Des 2025',
    });
    // Previous period on the left, then this period, percent change and difference.
    expect(spec.columns.map((c) => c.header)).toEqual([
      'Kode',
      'Nama Akun',
      'Per 31 Des 2025',
      'Per 28 Nov 2026',
      'Selisih',
    ]);
    expect(spec.columns.map((c) => c.tone)).toEqual([
      undefined,
      undefined,
      'muted',
      'current',
      'delta',
    ]);
    expect(spec.details).toEqual(['Pembanding: Per 31 Des 2025']);
    const kas = spec.rows.find((r) => r.cells[1] === 'Kas');
    // 500 before, 1.000 now: +100%, difference 500.
    expect(kas?.cells.slice(2)).toEqual(['Rp 500', 'Rp 1.000', 'Rp 500 (+100,0%)']);
    spec.rows.forEach((r) => {
      if (r.kind !== 'section') expect(r.cells).toHaveLength(5);
    });
  });

  it('matches income statement accounts by id, including accounts only in one period', () => {
    const section = (lines: ReturnType<typeof line>[], total: string) => ({ lines, total });
    const empty = section([], '0.00');
    const current: IncomeStatementData = {
      entity_id: 'e1',
      period_start: '2026-01-01',
      period_end: '2026-12-31',
      revenue: section([line('r1', '4-100', 'Penjualan', '800')], '800'),
      cogs: empty,
      gross_profit: '800',
      expenses: empty,
      net_income: '800',
    };
    const previous: IncomeStatementData = {
      ...current,
      period_start: '2025-01-01',
      period_end: '2025-12-31',
      revenue: section(
        [line('r2', '4-200', 'Jasa', '300'), line('r1', '4-100', 'Penjualan', '500')],
        '800',
      ),
      gross_profit: '800',
      net_income: '500',
    };
    const spec = incomeStatementPdf(current, 'internal', {
      previous,
      rangeText: '01 Jan 2025 s/d 31 Des 2025',
    });
    expect(spec.columns.map((c) => c.header)).toEqual([
      'Kode',
      'Akun',
      'Sebelumnya',
      'Periode Ini',
      'Selisih',
    ]);
    expect(spec.details).toEqual(['Pembanding: 01 Jan 2025 s/d 31 Des 2025']);
    const byName = (name: string) => spec.rows.find((r) => r.cells[1] === name)?.cells.slice(2);
    expect(byName('Penjualan')).toEqual(['Rp 500', 'Rp 800', 'Rp 300 (+60,0%)']);
    expect(byName('Jasa')).toEqual(['Rp 300', 'Rp 0', 'Rp -300 (-100,0%)']);
    expect(byName('Laba Bersih')).toEqual(['Rp 500', 'Rp 800', 'Rp 300 (+60,0%)']);
  });

  it('compares trial balance saldo per account, keeping debit and credit of this period', () => {
    const tb = (asOf: string, rows: ReturnType<typeof line>[]) => ({
      as_of: asOf,
      entity_id: 'e1',
      rows,
      total_debit: '0',
      total_credit: '0',
    });
    const spec = trialBalancePdf(
      tb('2026-11-28', [line('a1', '1-100', 'Kas', '1000')]),
      'internal',
      {
        previous: tb('2025-12-31', [
          line('a1', '1-100', 'Kas', '400'),
          line('a9', '1-900', 'Lama', '50'),
        ]),
        rangeText: 'x',
      },
    );
    expect(spec.preferLandscape).toBe(true);
    expect(spec.columns).toHaveLength(7);
    const cells = (name: string) => spec.rows.find((r) => r.cells[1] === name)?.cells;
    expect(cells('Kas')?.slice(4)).toEqual(['400', '1.000', '600 (+150,0%)']);
    expect(cells('Lama')?.slice(2)).toEqual(['0', '0', '50', '0', '-50 (-100,0%)']);
  });
});

describe('comparison styling', () => {
  const sec = (lines: ReturnType<typeof line>[], total: string) => ({ lines, total });
  const empty = sec([], '0.00');
  const make = (start: string, end: string, up: string, down: string): IncomeStatementData => ({
    entity_id: 'e1',
    period_start: start,
    period_end: end,
    revenue: sec([line('r1', '4-100', 'Naik', up), line('r2', '4-200', 'Turun', down)], '0'),
    cogs: empty,
    gross_profit: '0',
    expenses: empty,
    net_income: '0',
  });

  it('colours the percent column green when up, calm red when down, and greys the previous column', async () => {
    const spec = incomeStatementPdf(make('2026-01-01', '2026-12-31', '800', '100'), 'internal', {
      previous: make('2025-01-01', '2025-12-31', '500', '400'),
      rangeText: 'x',
    });
    const { html } = await buildReportPreview(spec, DEFAULT_REPORT_PDF_OPTIONS, ctx);
    const fillOf = (text: string) =>
      html.match(new RegExp(`fill="(#[0-9a-f]{6})">${text.replace(/[+()]/g, '\\$&')}</text>`))?.[1];
    // jsPDF stores colours as 0-1 floats, so allow one unit of rounding against the intended RGB.
    const near = (hex: string | undefined, rgb: number[]) =>
      hex !== undefined &&
      rgb.every((v, i) => Math.abs(parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) - v) <= 1);

    // The percent sits next to the difference, in a soft colour of its own.
    expect(near(fillOf('(+60,0%)'), [91, 159, 120])).toBe(true); // up: soft green
    expect(near(fillOf('(-75,0%)'), [201, 132, 129])).toBe(true); // down: soft red
    expect(fillOf('Rp 300')).toBeDefined(); // the amount is its own run, normal text colour
    expect(near(fillOf('Rp 300'), [91, 159, 120])).toBe(false);
    expect(near(fillOf('Rp 500'), [140, 146, 156])).toBe(true); // previous period: grey
    expect(near(fillOf('Rp 800'), [140, 146, 156])).toBe(false); // this period: normal text
    // This period's header cell is tinted green.
    // (jsPDF keeps 2 decimals per colour channel, so this is within ~2 units of 232,246,236.)
    const rectFills = [...html.matchAll(/<rect[^>]*fill="(#[0-9a-f]{6})"/g)].map((m) => m[1]);
    const closeTo = (hex: string, rgb: number[]) =>
      rgb.every((v, i) => Math.abs(parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) - v) <= 3);
    expect(rectFills.some((hex) => closeTo(hex, [232, 246, 236]))).toBe(true);
  });
});

describe('amounts in thousands', () => {
  it('drops the last three digits in the PDF table and marks each amount with "rb"', () => {
    const report = balanceSheet(1500); // Kas 1.500.000
    const full = balanceSheetPdf(report, 'internal');
    const thousands = balanceSheetPdf(report, 'internal', undefined, undefined, {
      thousands: true,
    });

    expect(full.rows.find((r) => r.cells[1] === 'Kas')?.cells[2]).toBe('Rp 1.500.000');
    expect(thousands.rows.find((r) => r.cells[1] === 'Kas')?.cells[2]).toBe('Rp 1.500 rb');
    // The unit is on every amount; no separate "Dalam ribuan Rupiah" line in the PDF.
    expect(full.details ?? []).not.toContain('Dalam ribuan Rupiah');
    expect(thousands.details ?? []).not.toContain('Dalam ribuan Rupiah');
  });

  it('does not leak into the next build', () => {
    const report = balanceSheet(1500);
    balanceSheetPdf(report, 'internal', undefined, undefined, { thousands: true });
    const after = balanceSheetPdf(report, 'internal');
    expect(after.rows.find((r) => r.cells[1] === 'Kas')?.cells[2]).toBe('Rp 1.500.000');
  });

  it('applies to the comparison difference and keeps the percent exact', () => {
    const spec = balanceSheetPdf(
      balanceSheet(1500),
      'internal',
      undefined,
      { previous: { ...balanceSheet(1000), as_of: '2025-12-31' }, rangeText: 'x' },
      { thousands: true },
    );
    // 1.500.000 now, 1.000.000 before: +500.000 -> 500 in thousands, still +50,0%.
    expect(spec.rows.find((r) => r.cells[1] === 'Kas')?.cells.slice(2)).toEqual([
      'Rp 1.000 rb',
      'Rp 1.500 rb',
      'Rp 500 rb (+50,0%)',
    ]);
  });
});

describe('dashboard summary PDF', () => {
  const months = Array.from({ length: 12 }, (_, i) => `Bln${i + 1}`);
  const amounts = (value: string) => months.map(() => value);
  const pulse = {
    range: { from: '2026-01-01', to: '2026-12-31', label: 'Tahun 2026', year: 2026, month: null },
    previous_range: null,
    cash_balance: { current: '5000000.00', previous: '0.00', account_count: 1 },
    revenue: { current: '36000000.00', previous: '0.00' },
    expenses: { current: '1000000.00', previous: '0.00' },
    net_income: { current: '35000000.00', previous: '0.00' },
    trend: months.map((label) => ({ label, income: '1000.00', expense: '1500.00' })),
    revenue_by_month: {
      months,
      rows: [
        { code: '4101', label: 'Penjualan', amounts: amounts('1000000.00'), total: '12000000.00' },
        { code: '4102', label: 'Jasa', amounts: amounts('2000000.00'), total: '24000000.00' },
      ],
    },
  } as unknown as FinancialPulse;

  it('totals the revenue pivot per month and overall', () => {
    const [trend, pivot] = dashboardSummaryPdf(pulse).extraTables!;
    expect(trend.rows[0].cells).toEqual(['Bln1', '1.000', '1.500', '-500']);
    expect(pivot.columns).toHaveLength(15);
    expect(pivot.rows.at(-1)?.cells).toEqual([
      '',
      'Grand Total',
      ...amounts('3.000.000'),
      '36.000.000',
    ]);
  });

  it('prints all three tables and applies the thousands unit to each', async () => {
    const { text } = await pdfText(dashboardSummaryPdf(pulse), { landscape: true });
    for (const part of ['Saldo Kas & Bank', 'Tren Pendapatan & Beban', 'Komposisi Pendapatan'])
      expect(text).toContain(part);
    const [, pivot] = dashboardSummaryPdf(pulse, { thousands: true }).extraTables!;
    expect(pivot.rows.at(-1)?.cells.at(-1)).toBe('36.000 rb');
  });
});
