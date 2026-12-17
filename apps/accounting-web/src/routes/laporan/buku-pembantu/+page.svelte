<script lang="ts">
  import Select from '$lib/components/ui/Select.svelte';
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
  import { isFiscalInspector } from '$lib/stores/permissions.svelte.js';
  import {
    sourceRefApi,
    type SourceRefAggregateRow,
    type SourceRefAggregateMeta,
  } from '$lib/api/source-ref.js';
  import { fmtAmount } from '$lib/stores/report-display.svelte.js';
  import { subsidiaryLedgerPdf } from '$lib/components/reporting/pdf-spec.js';
  import ReportShell from '$lib/components/reporting/ReportShell.svelte';
  import ReportRunButton from '$lib/components/reporting/ReportRunButton.svelte';
  import ReportRangeFilter from '$lib/components/reporting/ReportRangeFilter.svelte';
  import {
    createReportRange,
    type ReportRangeSnapshot,
  } from '$lib/components/reporting/report-range.svelte.js';
  import { formatDate } from '$lib/utils/date.js';
  import BookToggle, { type BookToggleValue } from '$lib/components/reporting/BookToggle.svelte';

  let pair = $state(''); // "source_app:ref_type"
  let knownPairs = $state<{ value: string; label: string }[]>([]);
  const range = createReportRange();
  let rows = $state<SourceRefAggregateRow[]>([]);
  let fiscalRows = $state<SourceRefAggregateRow[]>([]);
  let meta = $state<SourceRefAggregateMeta | null>(null);
  let fiscalMeta = $state<SourceRefAggregateMeta | null>(null);
  let loading = $state(false);
  let error = $state<string | null>(null);
  let journalMode = $state<BookToggleValue>('internal');
  let isInspector = $derived(isFiscalInspector());

  function parsePair(): { source_app: string; ref_type: string } | null {
    if (!pair) return null;
    const [app, type] = pair.split(':');
    if (!app || !type) return null;
    return { source_app: app, ref_type: type };
  }

  async function deriveKnownPairs(): Promise<void> {
    const all = await sourceRefApi.list();
    const seen = new Set<string>();
    const list: { value: string; label: string }[] = [];
    for (const r of all) {
      const key = `${r.source_app}:${r.ref_type}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ value: key, label: `${r.source_app} · ${r.ref_type}` });
    }
    knownPairs = list;
    if (!pair && knownPairs[0]) pair = knownPairs[0].value;
  }

  // Excel download of exactly what the last load showed (same range, book and filters).
  let loadedExcel = $state<(() => Promise<void>) | null>(null);

  async function load() {
    const p = parsePair();
    if (!p) return;
    if (range.start > range.end) {
      error = 'Tanggal mulai tidak boleh setelah tanggal akhir.';
      return;
    }
    loading = true;
    error = null;
    try {
      if (journalMode === 'both') {
        const [internal, fiscal] = await Promise.all([
          sourceRefApi.aggregate(
            p.source_app,
            p.ref_type,
            range.start,
            range.end,
            null,
            'internal',
          ),
          sourceRefApi.aggregate(p.source_app, p.ref_type, range.start, range.end, null, 'fiscal'),
        ]);
        rows = internal.data;
        meta = internal.meta;
        fiscalRows = fiscal.data;
        fiscalMeta = fiscal.meta;
      } else {
        const res = await sourceRefApi.aggregate(
          p.source_app,
          p.ref_type,
          range.start,
          range.end,
          null,
          journalMode,
        );
        rows = res.data;
        meta = res.meta;
        fiscalRows = [];
        fiscalMeta = null;
      }
      const args = [p.source_app, p.ref_type, range.start, range.end, null, journalMode] as const;
      loadedExcel = () => sourceRefApi.downloadAggregate(...args);
    } catch (e) {
      error = (e as Error).message;
    } finally {
      loading = false;
    }
  }

  function netClass(net: string): string {
    return Number(net) < 0 ? 'text-danger' : '';
  }

  function mergedRows() {
    const merged = new Map<
      string,
      {
        ref_id: string;
        code: string | null;
        label: string | null;
        internal: SourceRefAggregateRow | null;
        fiscal: SourceRefAggregateRow | null;
      }
    >();
    for (const row of rows)
      merged.set(row.ref_id, {
        ref_id: row.ref_id,
        code: row.code,
        label: row.label,
        internal: row,
        fiscal: null,
      });
    for (const row of fiscalRows) {
      const current = merged.get(row.ref_id);
      if (current) current.fiscal = row;
      else
        merged.set(row.ref_id, {
          ref_id: row.ref_id,
          code: row.code,
          label: row.label,
          internal: null,
          fiscal: row,
        });
    }
    return [...merged.values()].map((row) => ({
      ...row,
      label: row.label ?? row.ref_id,
      internal_entry_count: row.internal?.entry_count ?? 0,
      fiscal_entry_count: row.fiscal?.entry_count ?? 0,
      internal_total_debit: Number(row.internal?.total_debit ?? 0),
      fiscal_total_debit: Number(row.fiscal?.total_debit ?? 0),
      internal_total_credit: Number(row.internal?.total_credit ?? 0),
      fiscal_total_credit: Number(row.fiscal?.total_credit ?? 0),
      internal_net: Number(row.internal?.net ?? 0),
      fiscal_net: Number(row.fiscal?.net ?? 0),
    }));
  }

  const comparedRows = $derived(mergedRows());
  const comparisonTable = useStaticTable(() => comparedRows);
  const ledgerTable = useStaticTable(() =>
    rows.map((row) => ({ ...row, label: row.label ?? row.ref_id })),
  );
  const tables: TableHandler<any>[] = [comparisonTable, ledgerTable];
  const activeTable = $derived(
    journalMode === 'both' && fiscalMeta ? comparisonTable : ledgerTable,
  );
  let query = $state('');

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
    await deriveKnownPairs();
    if (pair) await load();
  });
  const listReturn = createListReturn<{
    pair: string;
    range: ReportRangeSnapshot;
    journalMode: BookToggleValue;
    query?: string;
    table?: TableState;
  }>(
    'subsidiary-ledger',
    () => ({
      pair,
      range: range.snapshot(),
      journalMode,
      query,
      table: tableState(activeTable),
    }),
    (saved) => {
      ({ pair, journalMode } = saved);
      range.restore(saved.range);
      query = saved.query ?? '';
      for (const table of tables) restoreTableState(table, saved.table);
    },
    () => !loading && Boolean(meta),
  );
</script>

<ReportShell
  title="Buku Pembantu"
  excel={meta && !loading ? loadedExcel : null}
  pdf={meta && !loading
    ? ({ thousands }) =>
        subsidiaryLedgerPdf(
          meta!,
          rows,
          journalMode === 'both' && fiscalMeta ? { meta: fiscalMeta, rows: fiscalRows } : null,
          journalMode,
          { thousands },
        )
    : null}
  breadcrumb="Laporan / Buku Pembantu"
  subtitle={meta
    ? `${meta.source_app} · ${meta.ref_type} · ${formatDate(meta.period_start)} → ${formatDate(meta.period_end)}`
    : null}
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
      <span class="block font-medium mb-1">Sumber</span>
      <Select
        bind:value={pair}
        options={knownPairs.length ? knownPairs : [{ value: '', label: 'Belum ada data' }]}
        class="w-auto min-w-48"
        ariaLabel="Sumber"
      />
    </label>
    <ReportRangeFilter {range} disabled={loading} />
    <ReportRunButton onclick={load} {loading} disabled={!pair} testId="bp-run" />
  {/snippet}
  {#snippet search()}
    <TableSearch
      table={tables}
      bind:value={query}
      scope={['code', 'label']}
      placeholder="Cari kode atau nama referensi…"
      testid="report-search"
    />
  {/snippet}

  {#if error}
    <div class="p-4 text-sm text-danger">{error}</div>
  {:else if !meta}
    <div class="p-6 text-center text-text-muted">
      {knownPairs.length === 0
        ? 'Belum ada jurnal yang membawa source-ref. Aktivitas dari POSO/Payroll akan muncul di sini.'
        : 'Pilih sumber dan rentang tanggal.'}
    </div>
  {:else if journalMode === 'both' && fiscalMeta}
    <ReportFilterNote tables={[activeTable]} {query} unit="referensi" />
    <table class="w-full text-sm">
      <thead class="bg-page-bg text-xs uppercase tracking-wider text-text-muted">
        <tr>
          <SortTh table={comparisonTable} field="code" class="px-4 py-3 text-left" rowspan="2"
            >Kode</SortTh
          >
          <SortTh table={comparisonTable} field="label" class="px-4 py-3 text-left" rowspan="2"
            >Nama</SortTh
          >
          <th class="px-4 py-2 text-center" colspan="2">Jumlah Entri</th>
          <th class="px-4 py-2 text-center text-[#16a34a]" colspan="2">Total Debit</th>
          <th class="px-4 py-2 text-center text-[#f87171]" colspan="2">Total Kredit</th>
          <th class="px-4 py-2 text-center" colspan="2">Net (D–K)</th>
        </tr>
        <tr>
          {#each ['entry_count', 'total_debit', 'total_credit', 'net'] as const as field (field)}
            <SortTh
              table={comparisonTable}
              field={`internal_${field}`}
              class="bg-gradient-to-r from-[#f0fdf4] to-[#dcfce7] px-4 py-2 text-center text-[#166534]"
              >Intern</SortTh
            >
            <SortTh
              table={comparisonTable}
              field={`fiscal_${field}`}
              class="bg-gradient-to-r from-[#fffbeb] to-[#fef9c3] px-4 py-2 text-center text-[#854d0e]"
              >Fiskal</SortTh
            >
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each comparisonTable.rows as row (row.ref_id)}
          <tr
            class="cursor-pointer border-t border-border-soft hover:bg-page-bg"
            data-return-row={`subsidiary-ledger:${row.ref_id}`}
            onclick={() => {
              listReturn.remember(row.ref_id);
              void goto(
                `/laporan/buku-besar?source_app=${meta?.source_app}&source_ref_type=${meta?.ref_type}&source_ref_id=${row.ref_id}`,
              );
            }}
          >
            <td class="px-4 py-2 font-mono">{row.code ?? '—'}</td>
            <td class="px-4 py-2">{row.label}</td>
            <td class="px-4 py-2 text-right tabnum">{row.internal?.entry_count ?? 0}</td>
            <td class="px-4 py-2 text-right tabnum">{row.fiscal?.entry_count ?? 0}</td>
            <td class="px-4 py-2 text-right font-mono tabnum"
              >{fmtAmount(row.internal?.total_debit ?? '0')}</td
            >
            <td class="px-4 py-2 text-right font-mono tabnum"
              >{fmtAmount(row.fiscal?.total_debit ?? '0')}</td
            >
            <td class="px-4 py-2 text-right font-mono tabnum"
              >{fmtAmount(row.internal?.total_credit ?? '0')}</td
            >
            <td class="px-4 py-2 text-right font-mono tabnum"
              >{fmtAmount(row.fiscal?.total_credit ?? '0')}</td
            >
            <td class="px-4 py-2 text-right font-mono tabnum {netClass(row.internal?.net ?? '0')}"
              >{fmtAmount(row.internal?.net ?? '0')}</td
            >
            <td class="px-4 py-2 text-right font-mono tabnum {netClass(row.fiscal?.net ?? '0')}"
              >{fmtAmount(row.fiscal?.net ?? '0')}</td
            >
          </tr>
        {:else}
          <tr
            ><td colspan="10" class="px-4 py-10 text-center text-text-muted"
              >{query.trim()
                ? 'Tidak ada akun yang cocok.'
                : 'Tidak ada transaksi pada rentang ini.'}</td
            ></tr
          >
        {/each}
      </tbody>
      <tfoot class="bg-page-bg font-semibold">
        <tr class="border-t-2 border-border-default">
          <td class="px-4 py-2" colspan="4">Total</td>
          <td class="px-4 py-2 text-right font-mono tabnum">{fmtAmount(meta.totals.debit)}</td>
          <td class="px-4 py-2 text-right font-mono tabnum">{fmtAmount(fiscalMeta.totals.debit)}</td
          >
          <td class="px-4 py-2 text-right font-mono tabnum">{fmtAmount(meta.totals.credit)}</td>
          <td class="px-4 py-2 text-right font-mono tabnum"
            >{fmtAmount(fiscalMeta.totals.credit)}</td
          >
          <td colspan="2"></td>
        </tr>
      </tfoot>
    </table>
  {:else}
    <ReportFilterNote tables={[activeTable]} {query} unit="referensi" />
    <table class="w-full text-sm">
      <thead class="bg-page-bg text-xs uppercase tracking-wider text-text-muted">
        <tr>
          <SortTh table={ledgerTable} field="code" class="px-4 py-3 text-left">Kode</SortTh>
          <SortTh table={ledgerTable} field="label" class="px-4 py-3 text-left">Nama</SortTh>
          <SortTh table={ledgerTable} field="entry_count" class="px-4 py-3 text-right"
            >Jumlah Entri</SortTh
          >
          <SortTh
            table={ledgerTable}
            field={(r) => Number(r.total_debit)}
            name="total_debit"
            class="px-4 py-3 text-right text-[#16a34a]">Total Debit</SortTh
          >
          <SortTh
            table={ledgerTable}
            field={(r) => Number(r.total_credit)}
            name="total_credit"
            class="px-4 py-3 text-right text-[#f87171]">Total Kredit</SortTh
          >
          <SortTh
            table={ledgerTable}
            field={(r) => Number(r.net)}
            name="net"
            class="px-4 py-3 text-right">Net (D–K)</SortTh
          >
        </tr>
      </thead>
      <tbody>
        {#each ledgerTable.rows as r (r.ref_id)}
          <tr
            class="border-t border-border-soft hover:bg-page-bg cursor-pointer"
            data-return-row={`subsidiary-ledger:${r.ref_id}`}
            onclick={() => {
              listReturn.remember(r.ref_id);
              void goto(
                `/laporan/buku-besar?source_app=${meta?.source_app}&source_ref_type=${meta?.ref_type}&source_ref_id=${r.ref_id}`,
              );
            }}
          >
            <td class="px-4 py-2 font-mono">{r.code ?? '—'}</td>
            <td class="px-4 py-2">{r.label}</td>
            <td class="px-4 py-2 text-right">{r.entry_count}</td>
            <td class="px-4 py-2 text-right font-mono tabnum">{fmtAmount(r.total_debit)}</td>
            <td class="px-4 py-2 text-right font-mono tabnum">{fmtAmount(r.total_credit)}</td>
            <td class="px-4 py-2 text-right font-mono tabnum {netClass(r.net)}"
              >{fmtAmount(r.net)}</td
            >
          </tr>
        {:else}
          <tr
            ><td colspan="6" class="px-4 py-10 text-center text-text-muted"
              >{query.trim()
                ? 'Tidak ada akun yang cocok.'
                : 'Tidak ada transaksi pada rentang ini.'}</td
            ></tr
          >
        {/each}
      </tbody>
      {#if rows.length > 0 && meta}
        <tfoot class="bg-page-bg font-semibold">
          <tr class="border-t-2 border-border-default">
            <td class="px-4 py-2" colspan="3">Total</td>
            <td class="px-4 py-2 text-right font-mono tabnum">{fmtAmount(meta.totals.debit)}</td>
            <td class="px-4 py-2 text-right font-mono tabnum">{fmtAmount(meta.totals.credit)}</td>
            <td class="px-4 py-2"></td>
          </tr>
        </tfoot>
      {/if}
    </table>
  {/if}
</ReportShell>
