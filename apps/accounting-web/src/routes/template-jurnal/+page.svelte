<script lang="ts">
  import { Tabs } from 'bits-ui';
  import { Check } from '@lucide/svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import Select from '$lib/components/ui/Select.svelte';
  import { Toggle } from 'bits-ui';
  import { createListReturn } from '$lib/utils/list-return.svelte.js';

  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { auth } from '$lib/stores/auth.svelte.js';
  import { can } from '$lib/stores/permissions.svelte.js';
  import { tenant } from '$lib/stores/tenant.svelte.js';
  import {
    templateApi,
    type JournalTemplateSummary,
    type JournalTemplateDetail,
    type JournalTemplateInput,
  } from '$lib/api/template.js';
  import { accountApi, type Account } from '$lib/api/account.js';
  import { ApiError } from '$lib/api/client.js';
  import AccountCombobox from '$lib/components/ui/AccountCombobox.svelte';
  import SortTh from '$lib/components/datatable/SortTh.svelte';
  import TablePager from '$lib/components/datatable/TablePager.svelte';
  import {
    restoreTableState,
    tableState,
    useDataTable,
    type TableState,
  } from '$lib/components/datatable/table.svelte';
  import {
    notifyPermissionDenied,
    permissionDeniedMessage,
  } from '$lib/utils/permission-feedback.js';
  import { alertDialog, confirmDialog } from '$lib/stores/dialogs.svelte.js';

  interface LineDraft {
    account_id: string;
    side: 'debit' | 'credit';
    amount: string;
    memo: string;
  }

  const templateTabs = [
    { key: 'all', label: 'Semua' },
    { key: 'internal', label: 'Intern' },
    { key: 'fiscal', label: 'Fiskal' },
    { key: 'both', label: 'Intern & Fiskal' },
  ] as const;
  type TemplateTab = (typeof templateTabs)[number]['key'];

  let items = $state<JournalTemplateSummary[]>([]);
  let accounts = $state<Account[]>([]);
  let loading = $state(false);
  let error = $state<string | null>(null);
  let activeTab = $state<TemplateTab>('all');
  let searchQuery = $state('');

  const templateCounts = $derived({
    all: items.length,
    internal: items.filter((item) => (item.journal_mode ?? 'internal') === 'internal').length,
    fiscal: items.filter((item) => item.journal_mode === 'fiscal').length,
    both: items.filter((item) => item.journal_mode === 'both').length,
  });
  const visibleItems = $derived(
    items.filter((item) => {
      const matchesTab = activeTab === 'all' || (item.journal_mode ?? 'internal') === activeTab;
      const query = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !query ||
        [item.name, item.description, item.code].some((value) =>
          value?.toLowerCase().includes(query),
        );

      return matchesTab && matchesSearch;
    }),
  );

  let editing = $state<JournalTemplateDetail | null>(null);
  let creating = $state(false);
  let form = $state<{
    code: string;
    name: string;
    description: string;
    journal_mode: 'internal' | 'fiscal';
    lines: LineDraft[];
  }>({
    code: '',
    name: '',
    description: '',
    journal_mode: 'internal',
    lines: [],
  });
  let formErrors = $state<Record<string, string[]> | null>(null);
  let saving = $state(false);
  let bookmarking = $state<string | null>(null);
  const visibleAccounts = $derived(
    accounts.filter(
      (account) =>
        account.availability === 'both' ||
        (form.journal_mode === 'internal'
          ? account.availability === 'intern'
          : account.availability === 'fiskal'),
    ),
  );

  function changeMode(mode: 'internal' | 'fiscal') {
    form.journal_mode = mode;
    const availableAccountIds = new Set(
      accounts
        .filter(
          (account) =>
            account.availability === 'both' ||
            (mode === 'internal'
              ? account.availability === 'intern'
              : account.availability === 'fiskal'),
        )
        .map((account) => account.id),
    );
    form.lines = form.lines.map((line) =>
      availableAccountIds.has(line.account_id) ? line : { ...line, account_id: '' },
    );
  }

  const blankLine = (): LineDraft => ({ account_id: '', side: 'debit', amount: '0', memo: '' });

  let loadedTenantId = $state<string | null>(null);

  async function load(tenantId: string) {
    listReturn.restore();
    loading = true;
    error = null;
    try {
      [items, accounts] = await Promise.all([
        templateApi.list(50, tenantId),
        accountApi.list('', tenantId, false),
      ]);
      loadedTenantId = tenantId;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      items = [];
      accounts = [];
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    const activeTenantId = tenant.id;
    if (activeTenantId && activeTenantId !== loadedTenantId && !loading) {
      void load(activeTenantId);
    }
  });

  onMount(async () => {
    if (!auth.user) {
      const u = await auth.refresh();
      if (!u) {
        goto('/login', { replaceState: true });
        return;
      }
    }
  });

  function openCreate() {
    goto('/journals/new?as_template=1');
  }

  async function openEdit(s: JournalTemplateSummary) {
    listReturn.remember(s.id);
    goto(`/journals/new?as_template=1&template_id=${encodeURIComponent(s.id)}`);
  }

  function closeForm() {
    editing = null;
    creating = false;
    formErrors = null;
  }

  function addLine() {
    form.lines = [...form.lines, blankLine()];
  }
  function removeLine(i: number) {
    form.lines = form.lines.filter((_, idx) => idx !== i);
  }

  async function save() {
    saving = true;
    formErrors = null;
    const payload: JournalTemplateInput = {
      code: form.code,
      name: form.name,
      description: form.description || null,
      journal_mode: form.journal_mode,
      lines: form.lines
        .filter((l) => l.account_id)
        .map((l) => ({
          account_id: l.account_id,
          side: l.side,
          amount: l.amount || '0',
          memo: l.memo || null,
        })),
    };
    try {
      if (editing) await templateApi.update(editing.id, payload);
      else await templateApi.create(payload);
      closeForm();
      if (tenant.id) await load(tenant.id);
    } catch (e) {
      if (e instanceof ApiError) {
        const body = e.body as { errors?: Record<string, string[]> } | null;
        formErrors = body?.errors ?? null;
      } else formErrors = { _: [(e as Error).message] };
    } finally {
      saving = false;
    }
  }

  async function destroy(s: JournalTemplateSummary) {
    if (
      !(await confirmDialog({
        title: 'Hapus template?',
        message: `Template ${s.name} akan dihapus.`,
        confirmLabel: 'Hapus',
        danger: true,
      }))
    )
      return;
    try {
      await templateApi.destroy(s.id);
      closeForm();
      if (tenant.id) await load(tenant.id);
    } catch (e) {
      void alertDialog(e instanceof Error ? e.message : String(e));
    }
  }

  async function toggleBookmark(event: MouseEvent, template: JournalTemplateSummary) {
    event.stopPropagation();
    if (!can('template.bookmark')) {
      notifyPermissionDenied(permissionDeniedMessage('mengubah bookmark template'));
      return;
    }
    if (bookmarking) return;
    const isBookmarked = !template.is_bookmarked;
    bookmarking = template.id;
    items = items.map((item) =>
      item.id === template.id ? { ...item, is_bookmarked: isBookmarked } : item,
    );
    try {
      const updated = await templateApi.bookmark(template.id, isBookmarked);
      items = items.map((item) => (item.id === updated.id ? updated : item));
    } catch (e) {
      items = items.map((item) =>
        item.id === template.id ? { ...item, is_bookmarked: !isBookmarked } : item,
      );
      error = e instanceof Error ? e.message : String(e);
    } finally {
      bookmarking = null;
    }
  }

  function fieldErr(name: string): string | null {
    return formErrors?.[name]?.[0] ?? null;
  }
  const table = useDataTable(() => visibleItems);
  const listReturn = createListReturn<{
    activeTab: typeof activeTab;
    searchQuery: string;
    table?: TableState;
  }>(
    'templates',
    () => ({ activeTab, searchQuery, table: tableState(table) }),
    (saved) => {
      ({ activeTab, searchQuery } = saved);
      restoreTableState(table, saved.table);
    },
    () => !loading,
  );
</script>

<div class="px-6 py-6">
  <header class="mb-5 flex items-center justify-between">
    <div>
      <h1 class="text-2xl font-bold">Template Jurnal</h1>
      <p class="mt-1 text-sm text-text-muted">{items.length} template</p>
    </div>
    {#if can('template.create')}
      <button
        type="button"
        class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-active"
        onclick={openCreate}
      >
        + Template Baru
      </button>
    {/if}
  </header>

  {#if loading}
    <div class="text-text-muted">Memuat…</div>
  {:else if error}
    <div class="rounded-md border border-danger bg-danger-light p-3 text-sm text-danger">
      {error}
    </div>
  {:else}
    <div class="mb-4 flex items-end gap-3 border-b border-border-default">
      <div class="min-w-0 flex-1 overflow-x-auto">
        <Tabs.Root value={activeTab} onValueChange={(tab) => (activeTab = tab as TemplateTab)}>
          <Tabs.List class="flex min-w-max gap-1" aria-label="Filter mode template jurnal">
            {#each templateTabs as tab}
              <Tabs.Trigger
                value={tab.key}
                class="inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors {activeTab ===
                tab.key
                  ? 'border-primary text-primary'
                  : 'border-transparent text-text-muted hover:border-border-default hover:text-text-default'}"
              >
                <span>{tab.label}</span>
                <span
                  class="rounded-full px-2 py-0.5 text-xs {activeTab === tab.key
                    ? 'bg-primary-light text-primary'
                    : 'bg-page-bg text-text-muted'}"
                >
                  {templateCounts[tab.key]}
                </span>
              </Tabs.Trigger>
            {/each}
          </Tabs.List>
        </Tabs.Root>
      </div>
      <label class="mb-2 flex shrink-0 items-center gap-2 text-sm">
        <span class="sr-only">Cari template jurnal</span>
        <input
          type="search"
          class="w-56 rounded-md border border-border-default bg-card-bg px-3 py-1.5 text-sm focus:border-primary focus:outline-none"
          placeholder="Cari template..."
          aria-label="Cari template jurnal"
          bind:value={searchQuery}
        />
      </label>
    </div>
    <div class="overflow-x-auto rounded-lg border border-border-default bg-card-bg shadow-xs">
      <table class="w-full text-sm">
        <thead class="bg-page-bg text-xs uppercase tracking-wider text-text-muted">
          <tr>
            <th class="w-12 px-4 py-3 text-center">#</th>
            <SortTh {table} field="name" class="px-4 py-3 text-left">Nama</SortTh>
            <SortTh
              {table}
              field="journal_mode"
              class="w-44 min-w-[10rem] whitespace-nowrap px-4 py-3 text-center">Mode</SortTh
            >
            <SortTh {table} field="description" class="px-4 py-3 text-left">Deskripsi</SortTh>
            <SortTh {table} field="lines_count" class="px-4 py-3 text-center">Baris</SortTh>
            <SortTh {table} field="is_active" class="px-4 py-3 text-center">Aktif</SortTh>
          </tr>
        </thead>
        <tbody>
          {#each table.rows as t, i (t.id)}
            <tr
              class="border-t border-border-soft hover:bg-page-bg cursor-pointer"
              data-return-row={`templates:${t.id}`}
              onclick={() => openEdit(t)}
            >
              <td class="px-4 py-2 text-center text-text-muted">{table.rowCount.start + i}</td>
              <td class="px-4 py-2 font-medium">
                <span class="flex items-center gap-2">
                  <Toggle.Root
                    class="shrink-0 rounded p-1 transition-colors aria-disabled:cursor-not-allowed aria-disabled:opacity-60 {t.is_bookmarked
                      ? 'text-primary'
                      : 'text-text-muted hover:text-primary'}"
                    aria-label={t.is_bookmarked ? `Hapus bookmark ${t.name}` : `Bookmark ${t.name}`}
                    bind:pressed={() => t.is_bookmarked === true, () => {}}
                    aria-disabled={!can('template.bookmark')}
                    title={!can('template.bookmark')
                      ? 'Anda belum memiliki izin mengubah bookmark'
                      : t.is_bookmarked
                        ? 'Hapus bookmark'
                        : 'Bookmark template'}
                    onclick={(event) => toggleBookmark(event, t)}
                    disabled={bookmarking === t.id}
                    data-testid={`template-bookmark-${t.id}`}
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill={t.is_bookmarked ? 'currentColor' : 'none'}
                      stroke="currentColor"
                      stroke-width="2"
                      aria-hidden="true"
                    >
                      <path
                        d="M6 4.75A1.75 1.75 0 0 1 7.75 3h8.5A1.75 1.75 0 0 1 18 4.75V21l-6-3.5L6 21V4.75Z"
                        stroke-linejoin="round"
                      />
                    </svg>
                  </Toggle.Root>
                  <span>{t.name}</span>
                </span>
              </td>
              <td class="w-44 min-w-[10rem] whitespace-nowrap px-4 py-2 text-center">
                <span
                  class="rounded-full px-2 py-1 text-[0.7125rem] font-semibold whitespace-nowrap {t.journal_mode ===
                  'fiscal'
                    ? 'bg-[#facc15] text-[#5a4300]'
                    : t.journal_mode === 'both'
                      ? 'bg-gradient-to-r from-[#22c55e] to-[#facc15] text-white'
                      : 'bg-[#22c55e] text-white'}"
                >
                  {t.journal_mode === 'fiscal'
                    ? 'Fiskal'
                    : t.journal_mode === 'both'
                      ? 'Intern & Fiskal'
                      : 'Intern'}
                </span>
              </td>
              <td class="px-4 py-2 text-text-muted">{t.description ?? '—'}</td>
              <td class="px-4 py-2 text-center">{t.lines_count}</td>
              <td class="px-4 py-2 text-center"
                >{#if t.is_active}<Check class="mx-auto h-3.5 w-3.5" aria-hidden="true" /><span
                    class="sr-only">Ya</span
                  >{:else}—{/if}</td
              >
            </tr>
          {:else}
            <tr
              ><td colspan="6" class="px-4 py-10 text-center text-text-muted"
                >{searchQuery.trim() ? 'Template tidak ditemukan.' : 'Belum ada template.'}</td
              ></tr
            >
          {/each}
        </tbody>
      </table>
      <TablePager {table} label="Navigasi halaman template" testid="template-per-page" />
    </div>
  {/if}
</div>

{#if creating || editing}
  <Dialog
    open
    title={editing ? `Edit ${editing.name}` : 'Template Baru'}
    size="xl"
    onClose={closeForm}
  >
    {#snippet actions()}
      <Toggle.Root
        class="inline-flex items-center gap-2 rounded-full border border-border-default bg-card-bg p-1 text-sm shadow-xs"
        bind:pressed={
          () => form.journal_mode === 'fiscal',
          (fiscal) => changeMode(fiscal ? 'fiscal' : 'internal')
        }
        aria-label="Ubah mode template jurnal"
        data-testid="template-journal-mode-toggle"
      >
        <span
          class="rounded-full px-3 py-1 font-medium {form.journal_mode === 'internal'
            ? 'bg-primary text-white'
            : 'text-text-muted'}">Intern</span
        >
        <span
          class="rounded-full px-3 py-1 font-medium {form.journal_mode === 'fiscal'
            ? 'bg-warning text-white'
            : 'text-text-muted'}">Fiskal</span
        >
      </Toggle.Root>
    {/snippet}

    <div class="grid grid-cols-3 gap-3 text-sm">
      <label class="col-span-1">
        <span class="block font-medium mb-1">Kode <span class="text-danger">*</span></span>
        <input
          class="w-full rounded-md border border-border-default px-2 py-1.5"
          bind:value={form.code}
        />
        {#if fieldErr('code')}<span class="text-xs text-danger">{fieldErr('code')}</span>{/if}
      </label>
      <label class="col-span-2">
        <span class="block font-medium mb-1">Nama <span class="text-danger">*</span></span>
        <input
          class="w-full rounded-md border border-border-default px-2 py-1.5"
          bind:value={form.name}
        />
        {#if fieldErr('name')}<span class="text-xs text-danger">{fieldErr('name')}</span>{/if}
      </label>
      <label class="col-span-3">
        <span class="block font-medium mb-1">Deskripsi</span>
        <textarea
          class="w-full rounded-md border border-border-default px-2 py-1.5"
          rows="2"
          bind:value={form.description}
        ></textarea>
      </label>
    </div>

    <h3 class="mt-5 mb-2 text-sm font-bold uppercase tracking-wider text-text-muted">
      Baris Template
    </h3>
    <div class="space-y-2">
      {#each form.lines as line, i (i)}
        <div class="grid grid-cols-[1.5rem_5fr_2fr_3fr_3fr_2rem] items-center gap-2 text-sm">
          <span class="text-xs text-text-muted text-center">{i + 1}</span>
          <AccountCombobox
            accounts={visibleAccounts}
            value={line.account_id}
            onSelect={(id) => (line.account_id = id)}
          />
          <Select
            bind:value={line.side}
            options={[
              { value: 'debit', label: 'Debit' },
              { value: 'credit', label: 'Credit' },
            ]}
            size="sm"
            ariaLabel="Sisi"
          />
          <input
            class="rounded-md border border-border-default px-2 py-1.5 text-right font-mono tabnum"
            type="number"
            min="0"
            step="0.01"
            bind:value={line.amount}
            placeholder="0"
          />
          <input
            class="rounded-md border border-border-default px-2 py-1.5"
            placeholder="Memo (opsional)"
            bind:value={line.memo}
          />
          <button
            type="button"
            class="text-text-muted hover:text-danger"
            onclick={() => removeLine(i)}
            title="Hapus">×</button
          >
        </div>
      {/each}
      <button
        type="button"
        class="mt-2 rounded-md border border-dashed border-border-default w-full py-2 text-sm font-semibold text-text-muted hover:border-primary hover:text-primary"
        onclick={addLine}
      >
        + Tambah baris
      </button>
    </div>

    {#snippet footer()}
      <div class="flex w-full items-center justify-between gap-2">
        <div>
          {#if editing}
            <button
              type="button"
              class="rounded-md border border-danger/40 bg-danger-light px-3 py-2 text-sm font-semibold text-danger hover:bg-danger hover:text-white"
              onclick={() =>
                destroy({ id: editing!.id, name: editing!.name } as JournalTemplateSummary)}
            >
              Hapus
            </button>
          {/if}
        </div>
        <div class="flex gap-2">
          <button
            type="button"
            class="text-sm text-text-muted hover:text-text-default"
            onclick={closeForm}>Batal</button
          >
          <button
            type="button"
            class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-active disabled:opacity-50"
            onclick={save}
            disabled={saving}
          >
            {saving ? 'Menyimpan…' : 'Simpan'}
          </button>
        </div>
      </div>
    {/snippet}
  </Dialog>
{/if}
