<script lang="ts">
  import ReportFilterNote from '$lib/components/datatable/ReportFilterNote.svelte';
  import TableSearch from '$lib/components/datatable/TableSearch.svelte';
  import { useStaticTable } from '$lib/components/datatable/table.svelte';
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { auth } from '$lib/stores/auth.svelte.js';
  import { isFiscalInspector } from '$lib/stores/permissions.svelte.js';
  import {
    reportingApi,
    type BalanceSheetData,
    type BalanceSheetSection,
  } from '$lib/api/reporting.js';
  import ReportShell from '$lib/components/reporting/ReportShell.svelte';
  import DateInput from '$lib/components/ui/DateInput.svelte';
  import BalanceSheetTable, {
    type MergedRow,
  } from '$lib/components/reporting/BalanceSheetTable.svelte';
  import { formatDate, getTodayIso } from '$lib/utils/date.js';
  import BookToggle, { type BookToggleValue } from '$lib/components/reporting/BookToggle.svelte';

  let asOf = $state(getTodayIso());
  let report = $state<BalanceSheetData | null>(null);
  let journalMode = $state<BookToggleValue>('internal');
  let isInspector = $derived(isFiscalInspector());
  let loading = $state(false);
  let error = $state<string | null>(null);
  let query = $state('');

  const fiscal = $derived(journalMode === 'both' ? report?.fiscal : undefined);

  function mergedRows(
    internal: BalanceSheetSection | undefined,
    fiscalSection?: BalanceSheetSection,
  ) {
    const rows = new Map<string, MergedRow>();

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

  const assetRows = $derived(mergedRows(report?.assets, fiscal?.assets));
  const liabilityRows = $derived(mergedRows(report?.liabilities, fiscal?.liabilities));
  const equityRows = $derived(mergedRows(report?.equity, fiscal?.equity));
  const assetsTable = useStaticTable(() => assetRows);
  const liabilitiesTable = useStaticTable(() => liabilityRows);
  const equityTable = useStaticTable(() => equityRows);
  const tables = [assetsTable, liabilitiesTable, equityTable];

  async function load() {
    loading = true;
    error = null;
    try {
      const res = await reportingApi.balanceSheet(asOf, undefined, false, journalMode);
      report = res.data;
    } catch (e) {
      error = (e as Error).message;
    } finally {
      loading = false;
    }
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
    await load();
  });
</script>

<ReportShell
  title="Neraca"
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
        await load();
      }}
    />
  {/snippet}
  {#snippet toolbar()}
    <label class="text-sm">
      <span class="block font-medium mb-1">Per Tanggal</span>
      <DateInput value={asOf} onChange={(iso) => (asOf = iso)} testId="report-as-of" />
    </label>
    <button
      type="button"
      class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-active disabled:opacity-50"
      onclick={load}
      disabled={loading}
      data-testid="report-run"
    >
      {loading ? 'Memuat…' : 'Tampilkan'}
    </button>
    <TableSearch
      table={tables}
      bind:value={query}
      scope={['code', 'name']}
      placeholder="Cari kode atau nama akun…"
      class="ml-auto"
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
      />
    </div>
  {/if}
</ReportShell>
