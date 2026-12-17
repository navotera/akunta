<script lang="ts">
  import ReportFilterNote from '$lib/components/datatable/ReportFilterNote.svelte';
  import TableSearch from '$lib/components/datatable/TableSearch.svelte';
  import { useStaticTable } from '$lib/components/datatable/table.svelte';
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { auth } from '$lib/stores/auth.svelte.js';
  import { canCompareReports, isFiscalInspector } from '$lib/stores/permissions.svelte.js';
  import { reportingApi, type BalanceSheetData } from '$lib/api/reporting.js';
  import {
    balanceSheetPdf,
    type PdfBuildOptions,
    type ReportPdfSpec,
  } from '$lib/components/reporting/pdf-spec.js';
  import ReportShell from '$lib/components/reporting/ReportShell.svelte';
  import ReportRunButton from '$lib/components/reporting/ReportRunButton.svelte';
  import ReportRangeFilter from '$lib/components/reporting/ReportRangeFilter.svelte';
  import { createReportRange } from '$lib/components/reporting/report-range.svelte.js';
  import BalanceSheetTable from '$lib/components/reporting/BalanceSheetTable.svelte';
  import { formatDate } from '$lib/utils/date.js';
  import { mergeBalanceRows } from '$lib/components/reporting/report-merge.js';
  import BookToggle, { type BookToggleValue } from '$lib/components/reporting/BookToggle.svelte';

  const range = createReportRange();
  let report = $state<BalanceSheetData | null>(null);
  let previousReport = $state<BalanceSheetData | null>(null);
  // Range the screen was loaded for, so a PDF comparison always matches what is displayed.
  let loadedPrevious: { start: string; end: string } | null = null;
  let pdfPrevious: BalanceSheetData | null = null;
  const comparable = $derived(canCompareReports());
  let journalMode = $state<BookToggleValue>('internal');
  let isInspector = $derived(isFiscalInspector());
  let loading = $state(false);
  let error = $state<string | null>(null);
  let query = $state('');

  const fiscal = $derived(journalMode === 'both' ? report?.fiscal : undefined);

  // Second figure per account: Fiskal (side by side) or the previous period (comparison).
  const second = $derived(fiscal ?? previousReport ?? undefined);
  const assetRows = $derived(mergeBalanceRows(report?.assets, second?.assets));
  const liabilityRows = $derived(mergeBalanceRows(report?.liabilities, second?.liabilities));
  const equityRows = $derived(mergeBalanceRows(report?.equity, second?.equity));
  const assetsTable = useStaticTable(() => assetRows);
  const liabilitiesTable = useStaticTable(() => liabilityRows);
  const equityTable = useStaticTable(() => equityRows);
  const tables = [assetsTable, liabilitiesTable, equityTable];

  // Excel download of exactly what the last load showed (same range, book and filters).
  let loadedExcel = $state<(() => Promise<void>) | null>(null);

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
        reportingApi.balanceSheet(range.end, range.start, false, journalMode),
        comparing
          ? reportingApi.balanceSheet(prev.end, prev.start, false, journalMode)
          : Promise.resolve(null),
      ]);
      report = res.data;
      previousReport = prevRes?.data ?? null;
      const args = [range.end, range.start, journalMode] as const;
      loadedExcel = () => reportingApi.downloadBalanceSheet(...args);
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
    let prev: BalanceSheetData | null = null;
    if (compare && journalMode !== 'both') {
      prev = previousReport ?? pdfPrevious;
      if (!prev && loadedPrevious) {
        const res = await reportingApi.balanceSheet(
          loadedPrevious.end,
          loadedPrevious.start,
          false,
          journalMode,
        );
        prev = pdfPrevious = res.data;
      }
    }
    return balanceSheetPdf(
      report!,
      journalMode,
      undefined,
      prev ? { previous: prev, rangeText: `Per ${formatDate(prev.as_of)}` } : undefined,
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
</script>

<ReportShell
  title="Neraca"
  excel={report && !loading ? loadedExcel : null}
  pdf={report && !loading ? pdfSpec : null}
  pdfCompareAvailable={comparable && journalMode !== 'both'}
  pdfCompareInitial={previousReport !== null}
  breadcrumb="Laporan / Neraca"
  subtitle={report ? `Per ${formatDate(report.as_of)}` : null}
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
  {:else}
    <ReportFilterNote {tables} {query} />
    <div class="p-5">
      <BalanceSheetTable
        {report}
        {fiscal}
        {assetsTable}
        {liabilitiesTable}
        {equityTable}
        {query}
        primaryBook={journalMode === 'fiscal' ? 'fiscal' : 'internal'}
        previous={previousReport ?? undefined}
        currentLabel={`Per ${formatDate(report.as_of)}`}
        previousLabel={previousReport ? `Per ${formatDate(previousReport.as_of)}` : undefined}
      />
    </div>
  {/if}
</ReportShell>
