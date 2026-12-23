<script lang="ts">
  import Select from '$lib/components/ui/Select.svelte';
  import { Eye, Funnel, RefreshCw, Search, Settings } from '@lucide/svelte';
  import SortTh from '$lib/components/datatable/SortTh.svelte';
  import TablePager from '$lib/components/datatable/TablePager.svelte';
  import TableSearch from '$lib/components/datatable/TableSearch.svelte';
  import {
    restoreTableState,
    tableState,
    useDataTable,
    type TableState,
  } from '$lib/components/datatable/table.svelte';
  import { createListReturn } from '$lib/utils/list-return.svelte.js';

  import { goto } from '$app/navigation';
  import {
    autoMappingApi,
    type AutoMappingRaw,
    type AutoMappingEntityLink,
    type AutoMappingAppOption,
  } from '$lib/api/auto-mapping.js';
  import { tenant } from '$lib/stores/tenant.svelte.js';
  import { can } from '$lib/stores/permissions.svelte.js';
  import { formatDateTime } from '$lib/utils/date.js';
  import { confirmDialog } from '$lib/stores/dialogs.svelte.js';
  import DateInput from '$lib/components/ui/DateInput.svelte';

  let rows = $state<AutoMappingRaw[]>([]);
  let activeTab = $state<'mapped' | 'raw'>('mapped');
  let search = $state('');
  let sourceFilter = $state('');
  let statusFilter = $state('');
  let dateFilter = $state('');
  let loading = $state(true);
  let error = $state<string | null>(null);
  let entityLinks = $state<AutoMappingEntityLink[]>([]);
  let appOptions = $state<AutoMappingAppOption[]>([]);
  let linkAppCode = $state('');
  let sourceEntityId = $state('');
  let linkBusy = $state(false);
  let linkError = $state<string | null>(null);
  let loadRequest = 0;

  $effect(() => {
    const entityId = tenant.id;
    const requestId = ++loadRequest;
    rows = [];
    entityLinks = [];
    appOptions = [];
    linkAppCode = '';
    sourceEntityId = '';
    clearFilters();
    listReturn.restore();
    loading = true;
    error = null;
    linkError = null;
    if (!entityId) {
      loading = false;
      return;
    }
    void loadForEntity(entityId, requestId);
  });

  async function loadForEntity(entityId: string, requestId: number) {
    try {
      const [rawResponse, linkResponse] = await Promise.all([
        autoMappingApi.list(entityId),
        autoMappingApi.entityLinks(entityId),
      ]);
      if (requestId !== loadRequest) return;
      rows = rawResponse.data;
      entityLinks = linkResponse.data;
      appOptions = linkResponse.apps;
      linkAppCode = appOptions[0]?.code ?? '';
    } catch (e) {
      if (requestId !== loadRequest) return;
      error = e instanceof Error ? e.message : 'Gagal memuat Auto Mapping.';
    } finally {
      if (requestId === loadRequest) loading = false;
    }
  }

  const sources = $derived([...new Set(rows.map((row) => row.source_type))]);
  const tabRows = $derived(
    rows.filter((row) =>
      activeTab === 'mapped' ? row.status === 'mapped' : row.status !== 'mapped',
    ),
  );
  const visibleRows = $derived(
    tabRows.filter((row) => {
      const query = search.trim().toLowerCase();
      const matchesSearch =
        !query ||
        [row.source_type, row.id, row.journal_id ?? '', row.rule?.name ?? ''].some((value) =>
          value.toLowerCase().includes(query),
        );
      const matchesSource = !sourceFilter || row.source_type === sourceFilter;
      const matchesStatus = !statusFilter || row.status === statusFilter;
      const matchesDate = !dateFilter || row.created_at.slice(0, 10) === dateFilter;
      return matchesSearch && matchesSource && matchesStatus && matchesDate;
    }),
  );

  function sourceLabel(value: string): string {
    return value.replace(/[_-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

  function statusLabel(value: string): string {
    return value === 'mapped'
      ? 'Auto Mapped'
      : value === 'unmapped'
        ? 'Belum Mapping'
        : value === 'pending'
          ? 'Menunggu'
          : 'Gagal';
  }

  function clearFilters() {
    search = '';
    sourceFilter = '';
    statusFilter = '';
    dateFilter = '';
  }

  async function syncRows() {
    const entityId = tenant.id;
    if (!entityId) return;
    loading = true;
    error = null;
    try {
      const result = await autoMappingApi.list(entityId);
      if (tenant.id === entityId) rows = result.data;
    } catch (e) {
      if (tenant.id === entityId)
        error = e instanceof Error ? e.message : 'Gagal menyinkronkan Auto Mapping.';
    } finally {
      if (tenant.id === entityId) loading = false;
    }
  }

  async function addEntityLink(event: SubmitEvent) {
    event.preventDefault();
    if (!can('automapping.entity_link.manage') || !linkAppCode || !sourceEntityId.trim()) return;
    const entityId = tenant.id;
    if (!entityId) return;
    linkBusy = true;
    linkError = null;
    try {
      await autoMappingApi.createEntityLink(linkAppCode, sourceEntityId.trim(), entityId);
      const links = (await autoMappingApi.entityLinks(entityId)).data;
      if (tenant.id === entityId) {
        entityLinks = links;
        sourceEntityId = '';
      }
    } catch (e) {
      if (tenant.id === entityId)
        linkError = e instanceof Error ? e.message : 'Gagal menyimpan pemetaan entitas.';
    } finally {
      linkBusy = false;
    }
  }

  async function removeEntityLink(link: AutoMappingEntityLink) {
    if (!can('automapping.entity_link.manage')) return;
    if (
      !(await confirmDialog({
        title: 'Hapus pemetaan?',
        message: `Pemetaan ${link.app.code} / ${link.source_entity_id} akan dihapus.`,
        confirmLabel: 'Hapus',
        danger: true,
      }))
    )
      return;
    const entityId = tenant.id;
    if (!entityId) return;
    linkBusy = true;
    linkError = null;
    try {
      await autoMappingApi.deleteEntityLink(link.id, entityId);
      if (tenant.id === entityId) entityLinks = entityLinks.filter((item) => item.id !== link.id);
    } catch (e) {
      if (tenant.id === entityId)
        linkError = e instanceof Error ? e.message : 'Gagal menghapus pemetaan entitas.';
    } finally {
      linkBusy = false;
    }
  }
  const table = useDataTable(() => visibleRows);
  const linksTable = useDataTable(() => entityLinks);
  const listReturn = createListReturn<{
    activeTab: typeof activeTab;
    search: string;
    sourceFilter: string;
    statusFilter: string;
    dateFilter: string;
    table?: TableState;
    linksTable?: TableState;
  }>(
    'automapping',
    () => ({
      activeTab,
      search,
      sourceFilter,
      statusFilter,
      dateFilter,
      table: tableState(table),
      linksTable: tableState(linksTable),
    }),
    (saved) => {
      ({ activeTab, search, sourceFilter, statusFilter, dateFilter } = saved);
      restoreTableState(table, saved.table);
      restoreTableState(linksTable, saved.linksTable);
    },
    () => !loading,
  );
</script>

<div class="min-h-full px-6 py-6">
  <div class="mx-auto max-w-[1500px]">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold">Auto Mapping</h1>
        <p class="mt-1 text-sm text-text-muted">
          Kelola data masuk dari sumber eksternal dan proses pemetaan otomatis ke jurnal.
        </p>
      </div>
      <div class="flex items-center gap-2">
        <button
          type="button"
          class="inline-flex h-10 items-center gap-2 rounded-md border border-border-default bg-white px-4 text-sm font-semibold text-gray-600 shadow-[0_1px_2px_rgba(15,23,42,.04)] hover:border-primary hover:text-primary"
          onclick={() => goto('/integrasi')}
        >
          <Settings class="h-4 w-4" aria-hidden="true" /> Integrasi
        </button>
        <button
          type="button"
          class="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-white shadow-sm hover:bg-primary-active disabled:opacity-50"
          onclick={syncRows}
          disabled={loading}
        >
          <RefreshCw class="h-4 w-4" aria-hidden="true" /> Sinkronisasi sekarang
        </button>
      </div>
    </div>

    <section class="mt-7 rounded-lg border border-border-default bg-white p-5 shadow-sm">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-lg font-semibold text-text-strong">Pemetaan Entitas Sumber</h2>
        <TableSearch table={linksTable} placeholder="Cari pemetaan entitas…" />
      </div>
      <p class="mt-1 text-sm text-text-muted">
        Hubungkan ID entitas dari aplikasi pengirim ke {tenant.name ?? 'entitas Akunta ini'}.
        Aplikasi cukup mengirim <code>source_entity_id</code>; ID entitas Akunta tidak perlu
        disimpan di aplikasi pengirim.
      </p>
      {#if entityLinks.length > 0}
        <div class="mt-4 overflow-x-auto">
          <table class="w-full min-w-[560px] text-left text-sm">
            <thead class="border-b border-border-soft text-text-muted"
              ><tr>
                <SortTh table={linksTable} field={(row) => row.app.name} name="app" class="py-2"
                  >Aplikasi</SortTh
                ><SortTh table={linksTable} field="source_entity_id" class="py-2"
                  >ID Entitas Sumber</SortTh
                ><SortTh table={linksTable} field="entity_id" class="py-2">Entitas Akunta</SortTh
                ><th class="py-2 text-right">Aksi</th>
              </tr></thead
            >
            <tbody>
              {#each linksTable.rows as link (link.id)}
                <tr class="border-b border-gray-100">
                  <td class="py-2">{link.app.name} ({link.app.code})</td>
                  <td class="py-2 font-mono text-sm">{link.source_entity_id}</td>
                  <td class="py-2">{tenant.name}</td>
                  <td class="py-2 text-right">
                    {#if can('automapping.entity_link.manage')}
                      <button
                        type="button"
                        class="text-[#d61f52] hover:underline"
                        disabled={linkBusy}
                        onclick={() => removeEntityLink(link)}>Hapus</button
                      >
                    {/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
          <TablePager table={linksTable} label="Navigasi halaman pemetaan entitas" />
        </div>
      {/if}
      {#if can('automapping.entity_link.manage')}
        <form class="mt-4 flex flex-wrap items-end gap-3" onsubmit={addEntityLink}>
          <label class="flex min-w-[180px] flex-col gap-1 text-sm font-medium text-gray-600">
            Aplikasi sumber
            <Select
              bind:value={linkAppCode}
              options={appOptions.map((app) => ({
                value: app.code,
                label: `${app.name} (${app.code})`,
              }))}
              class="w-full font-normal"
              ariaLabel="Aplikasi sumber"
            />
          </label>
          <label class="flex min-w-[260px] flex-1 flex-col gap-1 text-sm font-medium text-gray-600">
            ID entitas di aplikasi sumber
            <input
              class="h-9 rounded-md border border-border-default px-3 font-mono"
              bind:value={sourceEntityId}
              maxlength="160"
              placeholder="UUID dari Asseto, POSO, atau aplikasi lain"
              required
            />
          </label>
          <button
            type="submit"
            class="h-10 rounded-md bg-primary px-4 text-sm font-semibold text-white disabled:opacity-50"
            disabled={linkBusy || !linkAppCode}>Simpan Pemetaan</button
          >
        </form>
      {/if}
      {#if linkError}<p class="mt-3 text-sm text-[#d61f52]">{linkError}</p>{/if}
    </section>

    <div class="mt-7 border-b border-border-default">
      <div class="flex gap-7">
        <button
          type="button"
          class="relative pb-3 text-sm font-semibold {activeTab === 'mapped'
            ? 'text-primary'
            : 'text-text-muted hover:text-gray-600'}"
          onclick={() => (activeTab = 'mapped')}
        >
          Auto Mapped <span
            class="ml-1 rounded-full bg-primary-light px-1.5 py-0.5 text-xs text-primary"
            >{rows.filter((row) => row.status === 'mapped').length}</span
          >
          {#if activeTab === 'mapped'}<span
              class="absolute inset-x-0 bottom-[-1px] h-0.5 rounded-full bg-primary"
            ></span>{/if}
        </button>
        <button
          type="button"
          class="relative pb-3 text-sm font-semibold {activeTab === 'raw'
            ? 'text-primary'
            : 'text-text-muted hover:text-gray-600'}"
          onclick={() => (activeTab = 'raw')}
        >
          Raw Data / Belum Dimapping <span
            class="ml-1 rounded-full bg-[#fff8dd] px-1.5 py-0.5 text-xs text-[#a16a00]"
            >{rows.filter((row) => row.status !== 'mapped').length}</span
          >
          {#if activeTab === 'raw'}<span
              class="absolute inset-x-0 bottom-[-1px] h-0.5 rounded-full bg-primary"
            ></span>{/if}
        </button>
      </div>
    </div>

    <section
      class="mt-5 rounded-lg border border-border-default bg-white shadow-[0_1px_2px_rgba(15,23,42,.04)]"
    >
      <div class="flex flex-wrap items-center gap-2 border-b border-border-soft p-4">
        <label class="relative min-w-[240px] flex-1 lg:max-w-[380px]">
          <Search
            class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
            aria-hidden="true"
          />
          <input
            class="h-9 w-full rounded-md border border-border-default bg-white pl-9 pr-3 text-sm outline-none placeholder:text-gray-400 focus:border-primary focus:ring-4 focus:ring-primary/10"
            bind:value={search}
            placeholder="Cari berdasarkan source, referensi, atau jurnal..."
          />
        </label>
        <Select
          bind:value={sourceFilter}
          options={[
            { value: '', label: 'Semua Source' },
            ...sources.map((source) => ({ value: source, label: sourceLabel(source) })),
          ]}
          class="h-10 w-auto min-w-[160px]"
          ariaLabel="Filter source"
        />
        <Select
          bind:value={statusFilter}
          options={[
            { value: '', label: 'Semua Status' },
            { value: 'mapped', label: 'Auto Mapped' },
            { value: 'unmapped', label: 'Belum Mapping' },
            { value: 'pending', label: 'Menunggu' },
            { value: 'failed', label: 'Gagal' },
          ]}
          class="h-9 w-auto min-w-[145px]"
          ariaLabel="Filter status"
        />
        <div class="w-40">
          <DateInput
            value={dateFilter}
            onChange={(iso) => (dateFilter = iso)}
            clearable
            placeholder="Semua tanggal"
            ariaLabel="Filter tanggal"
          />
        </div>
        <button
          type="button"
          class="inline-flex h-10 items-center gap-2 rounded-md border border-border-default px-3 text-sm font-semibold text-gray-600 hover:border-primary hover:text-primary"
          onclick={clearFilters}><Funnel class="h-4 w-4" aria-hidden="true" /> Filter</button
        >
      </div>

      {#if loading}
        <div class="p-12 text-center text-sm text-text-muted">Memuat data Auto Mapping...</div>
      {:else if error}
        <div class="p-12 text-center text-sm text-[#f8285a]">{error}</div>
      {:else if visibleRows.length === 0}
        <div class="p-12 text-center text-sm text-text-muted">
          Belum ada data pada tab atau filter ini.
        </div>
      {:else}
        <div class="overflow-x-auto">
          <table class="w-full min-w-[980px] text-left">
            <thead
              class="bg-page-bg text-xs font-semibold uppercase tracking-[0.04em] text-text-muted"
            >
              <tr
                ><th class="w-12 px-4 py-3 text-center">#</th><SortTh
                  {table}
                  field="created_at"
                  class="px-4 py-3">Waktu Masuk</SortTh
                ><SortTh {table} field="source_type" class="px-4 py-3">Source</SortTh><SortTh
                  {table}
                  field="id"
                  class="px-4 py-3">Referensi / ID Eksternal</SortTh
                ><SortTh {table} field="status" class="px-4 py-3">Status</SortTh><SortTh
                  {table}
                  field={(row) => row.rule?.name ?? ''}
                  name="rule"
                  class="px-4 py-3">Rule / Mapping</SortTh
                ><SortTh {table} field="journal_id" class="px-4 py-3">Jurnal</SortTh><th
                  class="px-4 py-3 text-right">Total (Debit = Kredit)</th
                ><th class="w-16 px-4 py-3 text-center">Aksi</th></tr
              >
            </thead>
            <tbody class="text-sm">
              {#each table.rows as row, index (row.id)}
                <tr
                  class="cursor-pointer border-t border-border-soft transition-colors hover:bg-page-bg"
                  data-return-row={`automapping:${row.id}`}
                  onclick={() => {
                    listReturn.remember(row.id);
                    void goto(`/auto-mapping/${row.id}`);
                  }}
                >
                  <td class="px-4 py-3.5 text-center text-text-muted"
                    >{table.rowCount.start + index}</td
                  >
                  <td class="whitespace-nowrap px-4 py-3.5 text-gray-600"
                    >{formatDateTime(row.created_at)}</td
                  >
                  <td class="px-4 py-3.5 font-semibold text-text-default"
                    >{sourceLabel(row.source_type)}</td
                  >
                  <td class="px-4 py-3.5 font-mono text-sm text-gray-600">{row.id}</td>
                  <td class="px-4 py-3.5"
                    ><span
                      class="rounded px-2 py-1 text-xs font-semibold {row.status === 'mapped'
                        ? 'bg-[#dfffea] text-[#0d9448]'
                        : row.status === 'failed'
                          ? 'bg-[#ffeef3] text-[#d61f52]'
                          : 'bg-[#fff8dd] text-[#a16a00]'}">{statusLabel(row.status)}</span
                    ></td
                  >
                  <td class="px-4 py-3.5 text-gray-600">{row.rule?.name ?? 'Belum ada rule'}</td>
                  <td class="px-4 py-3.5 font-mono text-sm text-primary">{row.journal_id ?? '—'}</td
                  >
                  <td class="px-4 py-3.5 text-right font-mono tabular-nums text-gray-600">—</td>
                  <td class="px-4 py-3.5 text-center text-text-muted"
                    ><Eye class="mx-auto h-4 w-4" aria-hidden="true" /></td
                  >
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        <TablePager {table} label="Navigasi halaman Auto Mapping" />
      {/if}
    </section>
  </div>
</div>
