<script lang="ts">
  import ReportFilterNote from '$lib/components/datatable/ReportFilterNote.svelte';
  import SortTh from '$lib/components/datatable/SortTh.svelte';
  import TableSearch from '$lib/components/datatable/TableSearch.svelte';
  import { useStaticTable } from '$lib/components/datatable/table.svelte';
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { auth } from '$lib/stores/auth.svelte.js';
  import { canCompareReports, isFiscalInspector } from '$lib/stores/permissions.svelte.js';
  import {
    reportingApi,
    type IncomeStatementData,
    type IncomeStatementSection,
  } from '$lib/api/reporting.js';
  import { fmtAmount } from '$lib/stores/report-display.svelte.js';
  import {
    incomeStatementPdf,
    type PdfBuildOptions,
    type ReportPdfSpec,
  } from '$lib/components/reporting/pdf-spec.js';
  import {
    diffAmount,
    formatPercent,
    mergeIncomeLines,
    percentChange,
    percentToneClass,
  } from '$lib/components/reporting/report-merge.js';
  import DownloadFormatModal, {
    type DownloadFormat,
  } from '$lib/components/reporting/DownloadFormatModal.svelte';
  import { canExportReportPdf } from '$lib/stores/permissions.svelte.js';
  import ReportShell from '$lib/components/reporting/ReportShell.svelte';
  import ReportRunButton from '$lib/components/reporting/ReportRunButton.svelte';
  import ReportRangeFilter from '$lib/components/reporting/ReportRangeFilter.svelte';
  import { createReportRange } from '$lib/components/reporting/report-range.svelte.js';
  import { sourceFromName } from '$lib/components/reporting/sourceFromName.js';
  import { formatDate } from '$lib/utils/date.js';
  import BookToggle, { type BookToggleValue } from '$lib/components/reporting/BookToggle.svelte';

  const range = createReportRange();
  let report = $state<IncomeStatementData | null>(null);
  let previousReport = $state<IncomeStatementData | null>(null);
  // Range the screen was loaded for, so a PDF comparison always matches what is displayed.
  let loadedPrevious: { start: string; end: string } | null = null;
  let pdfPrevious: IncomeStatementData | null = null;
  const comparable = $derived(canCompareReports());
  let loading = $state(false);
  let error = $state<string | null>(null);
  let journalMode = $state<BookToggleValue>('internal');
  let isInspector = $derived(isFiscalInspector());
  let downloadOpen = $state(false);
  let query = $state('');

  let shell = $state<ReturnType<typeof ReportShell> | null>(null);

  // Downloads what is on screen: the range and book of the last loaded report. PDF opens the
  // shared PDF dialog (options, comparison, preview) when the user may export it there;
  // otherwise it falls back to the server-rendered PDF.
  async function download(format: DownloadFormat) {
    if (!report) return;
    if (format === 'pdf' && canExportReportPdf()) {
      downloadOpen = false;
      await shell?.openPdf();
      return;
    }
    await reportingApi.downloadIncomeStatement(
      report.period_start,
      report.period_end,
      journalMode,
      null,
      format,
    );
  }

  async function load() {
    if (range.start > range.end) {
      error = 'Tanggal mulai tidak boleh setelah tanggal akhir.';
      return;
    }
    loading = true;
    error = null;
    try {
      const comparing = comparable && range.compare && journalMode !== 'both';
      const prev = range.previous;
      const [res, prevRes] = await Promise.all([
        reportingApi.incomeStatement(range.start, range.end, journalMode),
        comparing
          ? reportingApi.incomeStatement(prev.start, prev.end, journalMode)
          : Promise.resolve(null),
      ]);
      report = res.data;
      previousReport = prevRes?.data ?? null;
      loadedPrevious = { start: prev.start, end: prev.end };
      pdfPrevious = null;
    } catch (e) {
      error = (e as Error).message;
    } finally {
      loading = false;
    }
  }

  /** PDF content; with `compare` the previous period is fetched if the screen is not showing it. */
  async function pdfSpec({ compare, thousands }: PdfBuildOptions): Promise<ReportPdfSpec> {
    let prev: IncomeStatementData | null = null;
    if (compare && journalMode !== 'both') {
      prev = previousReport ?? pdfPrevious;
      if (!prev && loadedPrevious) {
        const res = await reportingApi.incomeStatement(
          loadedPrevious.start,
          loadedPrevious.end,
          journalMode,
        );
        prev = pdfPrevious = res.data;
      }
    }
    return incomeStatementPdf(
      report!,
      journalMode,
      prev
        ? {
            previous: prev,
            rangeText: `${formatDate(prev.period_start)} s/d ${formatDate(prev.period_end)}`,
          }
        : undefined,
      { thousands },
    );
  }

  onMount(async () => {
    if (!auth.user) {
      const u = await auth.refresh();
      if (!u) {
        goto('/login', { replaceState: true });
        return;
      }
    }
    if (isInspector) journalMode = 'fiscal';
    await range.init();
    await load();
  });

  /** Lines of one section; with a previous period the lines are matched by account. */
  function sectionRows(section: IncomeStatementSection, previous?: IncomeStatementSection) {
    return previous
      ? mergeIncomeLines(section, previous).map((r) => ({
          id: r.id,
          code: r.code,
          name: r.name,
          value: r.internal,
          prev: r.fiscal as string | null,
        }))
      : section.lines.map((l) => ({
          id: l.id,
          code: l.code,
          name: l.name,
          value: l.balance,
          prev: null as string | null,
        }));
  }
  const revenueTable = useStaticTable(() =>
    report ? sectionRows(report.revenue, previousReport?.revenue) : [],
  );
  const cogsTable = useStaticTable(() =>
    report ? sectionRows(report.cogs, previousReport?.cogs) : [],
  );
  const expensesTable = useStaticTable(() =>
    report ? sectionRows(report.expenses, previousReport?.expenses) : [],
  );

  const comparedRevenue = $derived(
    report?.fiscal ? mergeIncomeLines(report.revenue, report.fiscal.revenue) : [],
  );
  const comparedCogs = $derived(
    report?.fiscal ? mergeIncomeLines(report.cogs, report.fiscal.cogs) : [],
  );
  const comparedExpenses = $derived(
    report?.fiscal ? mergeIncomeLines(report.expenses, report.fiscal.expenses) : [],
  );
  const revenueComparisonTable = useStaticTable(() => comparedRevenue);
  const cogsComparisonTable = useStaticTable(() => comparedCogs);
  const expensesComparisonTable = useStaticTable(() => comparedExpenses);
  const singleBookTables = [revenueTable, cogsTable, expensesTable];
  const comparisonTables = [revenueComparisonTable, cogsComparisonTable, expensesComparisonTable];
  const tables = [...singleBookTables, ...comparisonTables];
</script>

{#snippet figure(current: string, prev: string | null, extra: string, currentTone: string)}
  {@const pct = prev !== null ? percentChange(current, prev) : null}
  {#if prev !== null}
    <td class="px-4 py-2 text-right font-mono tabnum text-text-muted/80 {extra}"
      >{fmtAmount(prev)}</td
    >
  {/if}
  <td class="px-4 py-2 text-right font-mono tabnum {extra} {currentTone}">{fmtAmount(current)}</td>
  {#if prev !== null}
    <td class="px-4 py-2 text-right font-mono tabnum {extra}"
      >{fmtAmount(diffAmount(current, prev))}{#if pct !== null}
        <span class="ml-1.5 text-[0.85em] font-normal {percentToneClass(pct)}"
          >({formatPercent(pct)})</span
        >{/if}</td
    >
  {/if}
{/snippet}

{#snippet noMatches(columns: number)}
  {#if query.trim()}
    <tr>
      <td colspan={columns} class="px-4 py-3 text-center text-text-muted">
        Tidak ada akun yang cocok.
      </td>
    </tr>
  {/if}
{/snippet}

<ReportShell
  bind:this={shell}
  title="Laba Rugi"
  download={report && !loading ? () => (downloadOpen = true) : null}
  pdf={report && !loading ? pdfSpec : null}
  pdfCompareAvailable={comparable && journalMode !== 'both'}
  pdfCompareInitial={previousReport !== null}
  breadcrumb="Laporan / Laba Rugi"
  subtitle={report
    ? `${formatDate(report.period_start)} s/d ${formatDate(report.period_end)}`
    : null}
>
  {#snippet actions()}
    <BookToggle
      value={journalMode}
      includeBoth
      disabled={isInspector || loading}
      onChange={async (value: BookToggleValue) => {
        journalMode = value;
        // Comparing with the previous period is only offered for a single book.
        if (value === 'both') range.compare = false;
        await load();
      }}
    />
  {/snippet}
  {#snippet toolbar()}
    <ReportRangeFilter
      {range}
      disabled={loading}
      {comparable}
      compareDisabledReason={journalMode === 'both'
        ? 'Tidak tersedia pada mode Intern & Fiskal'
        : null}
      onCompareChange={load}
    />
    <ReportRunButton onclick={load} {loading} testId="report-run" />
  {/snippet}
  {#snippet search()}
    <TableSearch
      table={tables}
      bind:value={query}
      scope={['code', 'name']}
      placeholder="Cari kode atau nama akun…"
      testid="report-search"
    />
  {/snippet}

  {#if error}
    <div class="p-4 text-sm text-danger">{error}</div>
  {:else if !report}
    <div class="p-6 text-center text-text-muted">Memuat…</div>
  {:else if journalMode === 'both' && report.fiscal}
    {@const fiscal = report.fiscal}
    {@const comparisonSections = [
      {
        label: 'Pendapatan',
        internal: report.revenue,
        fiscal: fiscal.revenue,
        table: revenueComparisonTable,
      },
      {
        label: 'Harga Pokok Penjualan',
        internal: report.cogs,
        fiscal: fiscal.cogs,
        table: cogsComparisonTable,
      },
      {
        label: 'Beban Operasional',
        internal: report.expenses,
        fiscal: fiscal.expenses,
        table: expensesComparisonTable,
      },
    ]}

    <div class="ak-pl-kpis">
      {#each [{ label: 'Pendapatan', internal: report.revenue.total, fiscal: fiscal.revenue.total }, { label: 'Beban Pokok', internal: report.cogs.total, fiscal: fiscal.cogs.total }, { label: 'Laba Kotor', internal: report.gross_profit, fiscal: fiscal.gross_profit }, { label: 'Laba Bersih', internal: report.net_income, fiscal: fiscal.net_income }] as item (item.label)}
        <div class="ak-pl-kpi">
          <p class="ak-pl-kpi__label">{item.label}</p>
          <div class="mt-3 grid grid-cols-2 gap-3">
            <div>
              <p class="text-xs font-semibold text-[#166534]">Intern</p>
              <p class="mt-1 font-mono font-bold tabnum">{fmtAmount(item.internal)}</p>
            </div>
            <div>
              <p class="text-xs font-semibold text-[#854d0e]">Fiskal</p>
              <p class="mt-1 font-mono font-bold tabnum">{fmtAmount(item.fiscal)}</p>
            </div>
          </div>
        </div>
      {/each}
    </div>

    <ReportFilterNote tables={comparisonTables} {query} />
    <table class="w-full text-sm">
      <thead class="bg-page-bg text-xs uppercase tracking-wider text-text-muted">
        <tr>
          <SortTh table={comparisonTables} field="code" class="w-24 px-4 py-2 text-left" rowspan="2"
            >Kode</SortTh
          >
          <SortTh table={comparisonTables} field="name" class="px-4 py-2 text-left" rowspan="2"
            >Akun</SortTh
          >
          <th class="px-4 py-2 text-center" colspan="2">Nilai</th>
          <SortTh
            table={comparisonTables}
            field={(r) => sourceFromName(r.name)}
            name="source"
            class="w-32 px-4 py-2 text-right"
            rowspan="2">Sumber</SortTh
          >
        </tr>
        <tr>
          <SortTh
            table={comparisonTables}
            field={(r) => Number(r.internal)}
            name="internal"
            class="bg-gradient-to-r from-[#f0fdf4] to-[#dcfce7] px-4 py-2 text-center text-[#166534]"
            >Intern</SortTh
          >
          <SortTh
            table={comparisonTables}
            field={(r) => Number(r.fiscal)}
            name="fiscal"
            class="bg-gradient-to-r from-[#fffbeb] to-[#fef9c3] px-4 py-2 text-center text-[#854d0e]"
            >Fiskal</SortTh
          >
        </tr>
      </thead>
      <tbody>
        {#each comparisonSections as section (section.label)}
          <tr class="bg-page-bg">
            <td
              colspan="5"
              class="px-4 py-2 text-xs font-bold uppercase tracking-wider text-text-muted"
              >{section.label}</td
            >
          </tr>
          {#each section.table.rows as row (row.id)}
            <tr class="border-t border-border-soft">
              <td class="px-4 py-2 font-mono">{row.code}</td>
              <td class="px-4 py-2">{row.name}</td>
              <td class="px-4 py-2 text-right font-mono tabnum">{fmtAmount(row.internal)}</td>
              <td class="px-4 py-2 text-right font-mono tabnum">{fmtAmount(row.fiscal)}</td>
              <td class="px-4 py-2 text-right"
                ><span class="ak-source-pill">{sourceFromName(row.name)}</span></td
              >
            </tr>
          {:else}
            {@render noMatches(5)}
          {/each}
          <tr class="border-t border-border-default font-semibold">
            <td></td>
            <td class="px-4 py-2">Total {section.label}</td>
            <td class="px-4 py-2 text-right font-mono tabnum"
              >{fmtAmount(section.internal.total)}</td
            >
            <td class="px-4 py-2 text-right font-mono tabnum">{fmtAmount(section.fiscal.total)}</td>
            <td></td>
          </tr>
        {/each}
        <tr class="border-t-2 border-border-default bg-page-bg font-semibold">
          <td></td>
          <td class="px-4 py-2">Laba Kotor</td>
          <td class="px-4 py-2 text-right font-mono tabnum">{fmtAmount(report.gross_profit)}</td>
          <td class="px-4 py-2 text-right font-mono tabnum">{fmtAmount(fiscal.gross_profit)}</td>
          <td></td>
        </tr>
        <tr class="border-t-2 border-border-default bg-page-bg text-base font-bold">
          <td></td>
          <td class="px-4 py-2">Laba Bersih (YTD)</td>
          <td class="px-4 py-2 text-right font-mono tabnum">{fmtAmount(report.net_income)}</td>
          <td class="px-4 py-2 text-right font-mono tabnum">{fmtAmount(fiscal.net_income)}</td>
          <td></td>
        </tr>
      </tbody>
    </table>
  {:else}
    {@const sections = [
      {
        label: 'Pendapatan',
        total: report.revenue.total,
        prevTotal: previousReport?.revenue.total ?? null,
        table: revenueTable,
      },
      {
        label: 'Harga Pokok Penjualan',
        total: report.cogs.total,
        prevTotal: previousReport?.cogs.total ?? null,
        table: cogsTable,
      },
      {
        label: 'Beban Operasional',
        total: report.expenses.total,
        prevTotal: previousReport?.expenses.total ?? null,
        table: expensesTable,
      },
    ]}
    {@const colCount = previousReport ? 6 : 4}
    {@const revenueTotal = Number(report.revenue.total)}
    {@const grossMargin = revenueTotal > 0 ? (Number(report.gross_profit) / revenueTotal) * 100 : 0}
    {@const netMargin = revenueTotal > 0 ? (Number(report.net_income) / revenueTotal) * 100 : 0}

    <div class="ak-pl-kpis">
      <div class="ak-pl-kpi">
        <p class="ak-pl-kpi__label">Pendapatan</p>
        <p class="ak-pl-kpi__value">{fmtAmount(report.revenue.total)}</p>
      </div>
      <div class="ak-pl-kpi">
        <p class="ak-pl-kpi__label">Beban Pokok</p>
        <p class="ak-pl-kpi__value">{fmtAmount(report.cogs.total)}</p>
      </div>
      <div class="ak-pl-kpi">
        <p class="ak-pl-kpi__label">Laba Kotor</p>
        <p class="ak-pl-kpi__value">{fmtAmount(report.gross_profit)}</p>
        <p class="ak-pl-kpi__sub">margin {grossMargin.toFixed(1)}%</p>
      </div>
      <div class="ak-pl-kpi">
        <p class="ak-pl-kpi__label">Laba Bersih</p>
        <p
          class="ak-pl-kpi__value {Number(report.net_income) >= 0 ? 'text-paid' : 'text-danger'}"
          data-testid="net-income"
        >
          {fmtAmount(report.net_income)}
        </p>
        <p class="ak-pl-kpi__sub">margin {netMargin.toFixed(1)}%</p>
      </div>
    </div>

    <ReportFilterNote tables={singleBookTables} {query} />
    <table class="w-full text-sm">
      <thead class="bg-page-bg text-xs uppercase tracking-wider text-text-muted">
        <tr>
          <SortTh table={singleBookTables} field="code" class="px-4 py-2 text-left w-24"
            >Kode</SortTh
          >
          <SortTh table={singleBookTables} field="name" class="px-4 py-2 text-left">Akun</SortTh>
          {#if previousReport}
            <SortTh
              table={singleBookTables}
              field={(r) => Number(r.prev ?? 0)}
              name="previous"
              class="px-4 py-2 text-right w-36">Sebelumnya</SortTh
            >
          {/if}
          <SortTh
            table={singleBookTables}
            field={(r) => Number(r.value)}
            name="balance"
            class="px-4 py-2 text-right w-40 {previousReport
              ? 'bg-gradient-to-r from-[#f0fdf4] to-[#dcfce7] text-[#166534]'
              : ''}">{previousReport ? 'Periode Ini' : 'Nilai'}</SortTh
          >
          {#if previousReport}
            <SortTh
              table={singleBookTables}
              field={(r) => Number(r.value) - Number(r.prev ?? 0)}
              name="diff"
              class="px-4 py-2 text-right w-48">Selisih</SortTh
            >
          {/if}
          <SortTh
            table={singleBookTables}
            field={(r) => sourceFromName(r.name)}
            name="source"
            class="px-4 py-2 text-right w-32">Sumber</SortTh
          >
        </tr>
      </thead>
      <tbody>
        {#each sections as sec}
          <tr class="bg-page-bg">
            <td
              colspan={colCount}
              class="px-4 py-2 text-xs font-bold uppercase tracking-wider text-text-muted"
              >{sec.label}</td
            >
          </tr>
          {#each sec.table.rows as r (r.id)}
            <tr class="border-t border-border-soft">
              <td class="px-4 py-2 font-mono">{r.code}</td>
              <td class="px-4 py-2">{r.name}</td>
              {@render figure(r.value, r.prev, '', '')}
              <td class="px-4 py-2 text-right">
                <span class="ak-source-pill">{sourceFromName(r.name)}</span>
              </td>
            </tr>
          {:else}
            {@render noMatches(colCount)}
          {/each}
          <tr class="border-t border-border-default">
            <td class="px-4 py-2"></td>
            <td class="px-4 py-2 font-semibold">Total {sec.label}</td>
            {@render figure(sec.total, sec.prevTotal, 'font-semibold', '')}
            <td class="px-4 py-2"></td>
          </tr>
        {/each}
        <tr class="border-t-2 border-border-default bg-page-bg">
          <td class="px-4 py-2"></td>
          <td class="px-4 py-2 font-semibold">Laba Kotor</td>
          {@render figure(
            report.gross_profit,
            previousReport?.gross_profit ?? null,
            'font-semibold',
            '',
          )}
          <td class="px-4 py-2"></td>
        </tr>
        <tr class="border-t-2 border-border-default bg-page-bg">
          <td class="px-4 py-2"></td>
          <td class="px-4 py-2 text-base font-bold">Laba Bersih (YTD)</td>
          {@render figure(
            report.net_income,
            previousReport?.net_income ?? null,
            'text-base font-bold',
            Number(report.net_income) >= 0 ? 'text-paid' : 'text-danger',
          )}
          <td class="px-4 py-2"></td>
        </tr>
      </tbody>
    </table>
  {/if}
</ReportShell>

<DownloadFormatModal
  open={downloadOpen}
  title="Download Laba Rugi"
  description="Pilih format file untuk laporan yang sedang tampil."
  onClose={() => (downloadOpen = false)}
  onDownload={download}
/>
