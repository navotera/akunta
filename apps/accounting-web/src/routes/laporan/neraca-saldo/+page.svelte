<script lang="ts">
  import { Check, TriangleAlert } from '@lucide/svelte';
  import type { TableHandler } from '@vincjo/datatables';
  import ReportFilterNote from '$lib/components/datatable/ReportFilterNote.svelte';
  import SortTh from '$lib/components/datatable/SortTh.svelte';
  import TableSearch from '$lib/components/datatable/TableSearch.svelte';
  import {
    restoreTableState,
    tableState,
    useStaticTable,
    type TableState,
  } from '$lib/components/datatable/table.svelte';
  import { createListReturn } from '$lib/utils/list-return.svelte.js';

  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { auth } from '$lib/stores/auth.svelte.js';
  import { canCompareReports, isFiscalInspector } from '$lib/stores/permissions.svelte.js';
  import { reportingApi, type TrialBalanceData } from '$lib/api/reporting.js';
  import { fmtAmount } from '$lib/stores/report-display.svelte.js';
  import {
    trialBalancePdf,
    type PdfBuildOptions,
    type ReportPdfSpec,
  } from '$lib/components/reporting/pdf-spec.js';
  import ReportShell from '$lib/components/reporting/ReportShell.svelte';
  import ReportRunButton from '$lib/components/reporting/ReportRunButton.svelte';
  import ReportRangeFilter from '$lib/components/reporting/ReportRangeFilter.svelte';
  import {
    createReportRange,
    type ReportRangeSnapshot,
  } from '$lib/components/reporting/report-range.svelte.js';
  import { formatDate } from '$lib/utils/date.js';
  import {
    formatPercent,
    mergeCompareRows,
    percentChange,
    percentToneClass,
  } from '$lib/components/reporting/report-merge.js';
  import BookToggle, { type BookToggleValue } from '$lib/components/reporting/BookToggle.svelte';

  const range = createReportRange();
  let report = $state<TrialBalanceData | null>(null);
  let previousReport = $state<TrialBalanceData | null>(null);
  // Date the screen was loaded for, so a PDF comparison always matches what is displayed.
  let loadedPreviousEnd: string | null = null;
  let pdfPrevious: TrialBalanceData | null = null;
  const comparable = $derived(canCompareReports());
  let loading = $state(false);
  let error = $state<string | null>(null);
  let journalMode = $state<BookToggleValue>('internal');
  let isInspector = $derived(isFiscalInspector());

  const internalRows = $derived(
    new Map(report?.comparison?.internal.rows.map((row) => [row.id, row])),
  );
  const fiscalRows = $derived(new Map(report?.comparison?.fiscal.rows.map((row) => [row.id, row])));
  const comparedRows = $derived(
    [...new Set([...internalRows.keys(), ...fiscalRows.keys()])].map((id) => {
      const internal = internalRows.get(id);
      const fiscal = fiscalRows.get(id);
      return {
        id,
        code: (internal ?? fiscal)?.code ?? '',
        name: (internal ?? fiscal)?.name ?? '',
        internal_debit: Number(internal?.total_debit ?? 0),
        fiscal_debit: Number(fiscal?.total_debit ?? 0),
        internal_credit: Number(internal?.total_credit ?? 0),
        fiscal_credit: Number(fiscal?.total_credit ?? 0),
        internal_balance: Number(internal?.balance ?? 0),
        fiscal_balance: Number(fiscal?.balance ?? 0),
      };
    }),
  );
  /** Table rows; with a previous period they are matched by account (union of both periods). */
  function tableRows(current: TrialBalanceData, previous: TrialBalanceData | null) {
    if (!previous) {
      return current.rows.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        debit: r.total_debit,
        credit: r.total_credit,
        balance: r.balance,
        prev: null as string | null,
        diff: null as string | null,
      }));
    }
    return mergeCompareRows(current.rows, previous.rows).map((m) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      debit: m.currentRow?.total_debit ?? '0.00',
      credit: m.currentRow?.total_credit ?? '0.00',
      balance: m.current,
      prev: m.previous as string | null,
      diff: m.diff as string | null,
    }));
  }

  const comparisonTable = useStaticTable(() => comparedRows);
  const balanceTable = useStaticTable(() => (report ? tableRows(report, previousReport) : []));
  const tables: TableHandler<any>[] = [comparisonTable, balanceTable];
  let query = $state('');

  // Excel download of exactly what the last load showed (same range, book and filters).
  let loadedExcel = $state<(() => Promise<void>) | null>(null);

  async function load() {
    loading = true;
    error = null;
    try {
      const comparing = comparable && range.compare && journalMode !== 'both';
      const prevEnd = range.previous.end;
      const [res, prevRes] = await Promise.all([
        reportingApi.trialBalance(range.end, journalMode),
        comparing ? reportingApi.trialBalance(prevEnd, journalMode) : Promise.resolve(null),
      ]);
      report = res.data;
      previousReport = prevRes?.data ?? null;
      const args = [range.end, journalMode] as const;
      loadedExcel = () => reportingApi.downloadTrialBalance(...args);
      loadedPreviousEnd = prevEnd;
      pdfPrevious = null;
    } catch (e) {
      error = (e as Error).message;
    } finally {
      loading = false;
    }
  }

  /** PDF content; with `compare` the previous date is fetched if the screen is not showing it. */
  async function pdfSpec({ compare, thousands }: PdfBuildOptions): Promise<ReportPdfSpec> {
    let prev: TrialBalanceData | null = null;
    if (compare && journalMode !== 'both') {
      prev = previousReport ?? pdfPrevious;
      if (!prev && loadedPreviousEnd) {
        const res = await reportingApi.trialBalance(loadedPreviousEnd, journalMode);
        prev = pdfPrevious = res.data;
      }
    }
    return trialBalancePdf(
      report!,
      journalMode,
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
    listReturn.restore();
    if (isInspector) journalMode = 'fiscal';
    await range.init();
    await load();
  });
  const listReturn = createListReturn<{
    range: ReportRangeSnapshot;
    journalMode: BookToggleValue;
    query?: string;
    table?: TableState;
  }>(
    'trial-balance',
    () => ({
      range: range.snapshot(),
      journalMode,
      query,
      table: tableState(journalMode === 'both' ? comparisonTable : balanceTable),
    }),
    (saved) => {
      range.restore(saved.range);
      journalMode = saved.journalMode;
      query = saved.query ?? '';
      for (const table of tables) restoreTableState(table, saved.table);
    },
    () => !loading && Boolean(report),
  );
</script>

<ReportShell
  title="Neraca Saldo"
  excel={report && !loading ? loadedExcel : null}
  pdf={report && !loading ? pdfSpec : null}
  pdfCompareAvailable={comparable && journalMode !== 'both'}
  pdfCompareInitial={previousReport !== null}
  breadcrumb="Laporan / Neraca Saldo"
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
      asOfOnly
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
  {:else if journalMode === 'both' && report.comparison}
    <ReportFilterNote tables={[comparisonTable]} {query} />
    <table class="w-full text-sm">
      <thead class="bg-page-bg text-xs uppercase tracking-wider text-text-muted">
        <tr>
          <SortTh table={comparisonTable} field="code" class="px-4 py-3 text-left" rowspan="2"
            >Kode</SortTh
          >
          <SortTh table={comparisonTable} field="name" class="px-4 py-3 text-left" rowspan="2"
            >Nama Akun</SortTh
          >
          <th class="w-[16%] px-4 py-2 text-center align-middle text-[#16a34a]" colspan="2"
            >Debit</th
          >
          <th class="w-[16%] px-4 py-2 text-center align-middle text-[#f87171]" colspan="2"
            >Kredit</th
          >
          <th class="w-[16%] px-4 py-2 text-center align-middle" colspan="2">Saldo</th>
        </tr>
        <tr>
          <SortTh
            table={comparisonTable}
            field="internal_debit"
            class="bg-gradient-to-r from-[#f0fdf4] to-[#dcfce7] px-4 py-2 text-center text-[#166534]"
            >Intern</SortTh
          >
          <SortTh
            table={comparisonTable}
            field="fiscal_debit"
            class="bg-gradient-to-r from-[#fffbeb] to-[#fef9c3] px-4 py-2 text-center text-[#854d0e]"
            >Fiskal</SortTh
          >
          <SortTh
            table={comparisonTable}
            field="internal_credit"
            class="bg-gradient-to-r from-[#f0fdf4] to-[#dcfce7] px-4 py-2 text-center text-[#166534]"
            >Intern</SortTh
          >
          <SortTh
            table={comparisonTable}
            field="fiscal_credit"
            class="bg-gradient-to-r from-[#fffbeb] to-[#fef9c3] px-4 py-2 text-center text-[#854d0e]"
            >Fiskal</SortTh
          >
          <SortTh
            table={comparisonTable}
            field="internal_balance"
            class="bg-gradient-to-r from-[#f0fdf4] to-[#dcfce7] px-4 py-2 text-center text-[#166534]"
            >Intern</SortTh
          >
          <SortTh
            table={comparisonTable}
            field="fiscal_balance"
            class="bg-gradient-to-r from-[#fffbeb] to-[#fef9c3] px-4 py-2 text-center text-[#854d0e]"
            >Fiskal</SortTh
          >
        </tr>
      </thead>
      <tbody>
        {#each comparisonTable.rows as { id } (id)}
          {@const internal = internalRows.get(id)}
          {@const fiscal = fiscalRows.get(id)}
          {@const row = internal ?? fiscal}
          <tr
            class="border-t border-border-soft hover:bg-page-bg cursor-pointer"
            data-return-row={`trial-balance:${id}`}
            onclick={() => {
              listReturn.remember(id);
              void goto(`/laporan/buku-besar?account_id=${id}`);
            }}
          >
            <td class="px-4 py-2 font-mono">{row?.code}</td>
            <td class="px-4 py-2">{row?.name}</td>
            <td class="px-4 py-2 text-right font-mono tabnum"
              >{fmtAmount(internal?.total_debit ?? '0')}</td
            >
            <td class="px-4 py-2 text-right font-mono tabnum"
              >{fmtAmount(fiscal?.total_debit ?? '0')}</td
            >
            <td class="px-4 py-2 text-right font-mono tabnum"
              >{fmtAmount(internal?.total_credit ?? '0')}</td
            >
            <td class="px-4 py-2 text-right font-mono tabnum"
              >{fmtAmount(fiscal?.total_credit ?? '0')}</td
            >
            <td class="px-4 py-2 text-right font-mono tabnum"
              >{fmtAmount(internal?.balance ?? '0')}</td
            >
            <td class="px-4 py-2 text-right font-mono tabnum"
              >{fmtAmount(fiscal?.balance ?? '0')}</td
            >
          </tr>
        {:else}
          <tr
            ><td colspan="8" class="px-4 py-10 text-center text-text-muted"
              >Tidak ada akun yang cocok.</td
            ></tr
          >
        {/each}
      </tbody>
    </table>
  {:else}
    {@const colCount = previousReport ? 7 : 5}
    <ReportFilterNote tables={[balanceTable]} {query} />
    <table class="w-full text-sm">
      <thead class="bg-page-bg text-xs uppercase tracking-wider text-text-muted">
        <tr>
          <SortTh table={balanceTable} field="code" class="px-4 py-3 text-left">Kode</SortTh>
          <SortTh table={balanceTable} field="name" class="px-4 py-3 text-left">Nama Akun</SortTh>
          <SortTh
            table={balanceTable}
            field={(r) => Number(r.debit)}
            name="total_debit"
            class="px-4 py-3 text-right text-[#16a34a]">Debit</SortTh
          >
          <SortTh
            table={balanceTable}
            field={(r) => Number(r.credit)}
            name="total_credit"
            class="px-4 py-3 text-right text-[#f87171]">Kredit</SortTh
          >
          {#if previousReport}
            <SortTh
              table={balanceTable}
              field={(r) => Number(r.prev ?? 0)}
              name="previous_balance"
              class="px-4 py-3 text-right">Saldo {formatDate(previousReport.as_of)}</SortTh
            >
          {/if}
          <SortTh
            table={balanceTable}
            field={(r) => Number(r.balance)}
            name="balance"
            class="px-4 py-3 text-right {previousReport
              ? 'bg-gradient-to-r from-[#f0fdf4] to-[#dcfce7] text-[#166534]'
              : ''}">{previousReport ? `Saldo ${formatDate(report.as_of)}` : 'Saldo'}</SortTh
          >
          {#if previousReport}
            <SortTh
              table={balanceTable}
              field={(r) => Number(r.diff ?? 0)}
              name="balance_diff"
              class="px-4 py-3 text-right">Selisih</SortTh
            >
          {/if}
        </tr>
      </thead>
      <tbody>
        {#each balanceTable.rows as r (r.id)}
          <tr
            class="border-t border-border-soft hover:bg-page-bg cursor-pointer"
            data-return-row={`trial-balance:${r.id}`}
            onclick={() => {
              listReturn.remember(r.id);
              void goto(`/laporan/buku-besar?account_id=${r.id}`);
            }}
          >
            <td class="px-4 py-2 font-mono">{r.code}</td>
            <td class="px-4 py-2">{r.name}</td>
            <td class="px-4 py-2 text-right font-mono tabnum">{fmtAmount(r.debit)}</td>
            <td class="px-4 py-2 text-right font-mono tabnum">{fmtAmount(r.credit)}</td>
            {#if r.prev !== null && r.diff !== null}
              <td class="px-4 py-2 text-right font-mono tabnum text-text-muted/80"
                >{fmtAmount(r.prev)}</td
              >
            {/if}
            <td class="px-4 py-2 text-right font-mono tabnum font-semibold"
              >{fmtAmount(r.balance)}</td
            >
            {#if r.prev !== null && r.diff !== null}
              {@const pct = percentChange(r.balance, r.prev)}
              <td class="px-4 py-2 text-right font-mono tabnum"
                >{fmtAmount(r.diff)}{#if pct !== null}
                  <span class="ml-1.5 text-[0.85em] font-normal {percentToneClass(pct)}"
                    >({formatPercent(pct)})</span
                  >{/if}</td
              >
            {/if}
          </tr>
        {:else}
          <tr
            ><td colspan={colCount} class="px-4 py-10 text-center text-text-muted"
              >{query.trim()
                ? 'Tidak ada akun yang cocok.'
                : 'Tidak ada saldo pada tanggal ini.'}</td
            ></tr
          >
        {/each}
      </tbody>
      {#if report.rows.length > 0}
        <tfoot class="bg-page-bg font-semibold">
          <tr class="border-t-2 border-border-default">
            <td class="px-4 py-3" colspan="2">Total</td>
            <td class="px-4 py-3 text-right font-mono tabnum">{fmtAmount(report.total_debit)}</td>
            <td class="px-4 py-3 text-right font-mono tabnum">{fmtAmount(report.total_credit)}</td>
            {#if previousReport}
              <td class="px-4 py-3"></td>
            {/if}
            <td class="px-4 py-3 text-right font-mono tabnum text-paid">
              <span class="inline-flex items-center gap-1">
                {#if report.total_debit === report.total_credit}
                  <Check class="h-3.5 w-3.5" aria-hidden="true" /> Balance
                {:else}
                  <TriangleAlert class="h-3.5 w-3.5" aria-hidden="true" /> Tidak balance
                {/if}
              </span>
            </td>
            {#if previousReport}
              <td class="px-4 py-3"></td>
            {/if}
          </tr>
        </tfoot>
      {/if}
    </table>
  {/if}
</ReportShell>
