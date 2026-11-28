<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { auth } from '$lib/stores/auth.svelte.js';
  import { isFiscalInspector } from '$lib/stores/permissions.svelte.js';
  import { reportingApi, type BalanceSheetData } from '$lib/api/reporting.js';
  import ReportShell from '$lib/components/reporting/ReportShell.svelte';
  import ReportRangeFilter from '$lib/components/reporting/ReportRangeFilter.svelte';
  import { createReportRange } from '$lib/components/reporting/report-range.svelte.js';
  import BalanceSheetTable from '$lib/components/reporting/BalanceSheetTable.svelte';
  import { formatDate } from '$lib/utils/date.js';
  import BookToggle, { type BookToggleValue } from '$lib/components/reporting/BookToggle.svelte';

  const range = createReportRange();
  let report = $state<BalanceSheetData | null>(null);
  let journalMode = $state<BookToggleValue>('internal');
  let isInspector = $derived(isFiscalInspector());
  let loading = $state(false);
  let error = $state<string | null>(null);

  async function load() {
    if (range.start > range.end) {
      error = 'Tanggal mulai tidak boleh setelah tanggal akhir.';
      return;
    }
    loading = true;
    error = null;
    try {
      const res = await reportingApi.balanceSheet(range.end, range.start, false, journalMode);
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
    await range.init();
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
    <ReportRangeFilter {range} disabled={loading} />
    <button
      type="button"
      class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-active disabled:opacity-50"
      onclick={load}
      disabled={loading}
      data-testid="report-run"
    >
      {loading ? 'Memuat…' : 'Tampilkan'}
    </button>
  {/snippet}

  {#if error}
    <div class="p-4 text-sm text-danger">{error}</div>
  {:else if !report}
    <div class="p-6 text-center text-text-muted">Memuat…</div>
  {:else}
    <div class="p-5">
      <BalanceSheetTable
        {report}
        fiscal={journalMode === 'both' ? report.fiscal : undefined}
        primaryBook={journalMode === 'fiscal' ? 'fiscal' : 'internal'}
      />
    </div>
  {/if}
</ReportShell>
