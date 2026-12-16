<script lang="ts">
  import SortTh from '$lib/components/datatable/SortTh.svelte';
  import TablePager from '$lib/components/datatable/TablePager.svelte';
  import {
    restoreTableState,
    tableState,
    useDataTable,
    type TableState,
  } from '$lib/components/datatable/table.svelte';
  import { createListReturn } from '$lib/utils/list-return.svelte.js';

  import { onMount, tick } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/stores';
  import { auth } from '$lib/stores/auth.svelte.js';
  import { can } from '$lib/stores/permissions.svelte.js';
  import { accountApi, type Account, type AccountInput } from '$lib/api/account.js';
  import { coaTemplateApi } from '$lib/api/coa-templates.js';
  import { ApiError } from '$lib/api/client.js';
  import type { AccountDeletionContext } from '$lib/api/journal.js';
  import CoaTreeNode from '$lib/components/coa/CoaTreeNode.svelte';
  import AccountDescriptionTooltip from '$lib/components/coa/AccountDescriptionTooltip.svelte';
  import Combobox, { type ComboOption } from '$lib/components/ui/Combobox.svelte';
  import PermissionNotice from '$lib/components/ui/PermissionNotice.svelte';
  import { readOnlyNotice } from '$lib/utils/permission-feedback.js';

  type ViewMode = 'list' | 'tree' | 'tview';

  interface TreeNode {
    account: Account;
    children: TreeNode[];
  }

  let items = $state<Account[]>([]);
  // "Simpan sebagai template": snapshot of this workspace's Chart of Accounts for the organisation.
  let templateFormOpen = $state(false);
  let templateName = $state('');
  let templateBusy = $state(false);
  let templateMessage = $state<string | null>(null);
  let templateError = $state<string | null>(null);

  async function saveAsTemplate() {
    if (!templateName.trim() || templateBusy) return;
    templateBusy = true;
    templateError = null;
    templateMessage = null;
    try {
      const created = await coaTemplateApi.create({ name: templateName.trim(), source: 'entity' });
      templateMessage = `Template "${created.name}" tersimpan (${created.accounts_count} akun).`;
      templateName = '';
      templateFormOpen = false;
    } catch (caught) {
      templateError = caught instanceof Error ? caught.message : String(caught);
    } finally {
      templateBusy = false;
    }
  }
  let viewMode = $state<ViewMode>('list');
  let treeSearch = $state('');
  let collapsedAccounts = $state<string[]>([]);
  function toggleAccount(id: string) {
    collapsedAccounts = collapsedAccounts.includes(id)
      ? collapsedAccounts.filter((item) => item !== id)
      : [...collapsedAccounts, id];
  }
  let listSearch = $state('');
  let filterOpen = $state(false);
  let filterType = $state('');
  let filterNormalBalance = $state('');
  let filterAvailability = $state('');
  let filterStatus = $state('');
  let filterPostable = $state('');
  let filterFake = $state('');
  let loading = $state(true);
  let error = $state<string | null>(null);
  let deletionError = $state<string | null>(null);
  let deletionUsage = $state<AccountDeletionContext | null>(null);
  let deletionAlert = $state<HTMLDivElement>();

  const TYPE_LABEL: Record<string, string> = {
    asset: 'Aktiva',
    liability: 'Kewajiban',
    equity: 'Ekuitas',
    revenue: 'Pendapatan',
    expense: 'Biaya',
    cogs: 'HPP',
    contra_asset: 'Kontra Aktiva',
    contra_liability: 'Kontra Kewajiban',
    contra_equity: 'Kontra Ekuitas',
    contra_revenue: 'Kontra Pendapatan',
  };

  const AVAILABILITY_LABEL: Record<string, string> = {
    intern: 'Intern',
    fiskal: 'Fiskal',
    both: 'Intern & Fiskal',
  };

  const filtered = $derived.by(() => {
    const q = treeSearch.trim().toLowerCase();
    return items.filter(
      (a) =>
        (!filterStatus || (filterStatus === 'active' ? a.is_active : !a.is_active)) &&
        (!q ||
          a.code.toLowerCase().includes(q) ||
          a.name.toLowerCase().includes(q) ||
          (a.description?.toLowerCase().includes(q) ?? false)),
    );
  });

  const listFiltered = $derived.by(() => {
    const q = listSearch.trim().toLowerCase();

    return items.filter((account) => {
      const matchesSearch =
        !q ||
        account.code.toLowerCase().includes(q) ||
        account.name.toLowerCase().includes(q) ||
        (account.description?.toLowerCase().includes(q) ?? false);

      return (
        matchesSearch &&
        (!filterType || account.type === filterType) &&
        (!filterNormalBalance || account.normal_balance === filterNormalBalance) &&
        (!filterAvailability || account.availability === filterAvailability) &&
        (!filterStatus || (filterStatus === 'active' ? account.is_active : !account.is_active)) &&
        (!filterPostable ||
          (filterPostable === 'postable' ? account.is_postable : !account.is_postable)) &&
        (!filterFake || (filterFake === 'fake' ? account.is_fake : !account.is_fake))
      );
    });
  });

  const activeFilterCount = $derived(
    [
      filterType,
      filterNormalBalance,
      filterAvailability,
      filterStatus,
      filterPostable,
      filterFake,
    ].filter(Boolean).length,
  );

  function buildTree(rows: Account[]): TreeNode[] {
    const ids = new Set(rows.map((a) => a.id));
    const byParent = new Map<string, Account[]>();
    for (const a of rows) {
      const k =
        a.parent_account_id && ids.has(a.parent_account_id) ? a.parent_account_id : '__root__';
      if (!byParent.has(k)) byParent.set(k, []);
      byParent.get(k)!.push(a);
    }
    const build = (parent: string | null): TreeNode[] =>
      (byParent.get(parent ?? '__root__') ?? [])
        .sort((a, b) => a.code.localeCompare(b.code))
        .map((a) => ({ account: a, children: build(a.id) }));
    return build(null);
  }

  function buildSideTree(rows: Account[], side: 'debit' | 'credit'): TreeNode[] {
    const subset = rows.filter((a) => a.normal_balance === side);
    const ids = new Set(subset.map((a) => a.id));
    const byParent = new Map<string, Account[]>();
    for (const a of subset) {
      const parentKey =
        a.parent_account_id && ids.has(a.parent_account_id) ? a.parent_account_id : '__root__';
      if (!byParent.has(parentKey)) byParent.set(parentKey, []);
      byParent.get(parentKey)!.push(a);
    }
    const build = (parent: string | null): TreeNode[] =>
      (byParent.get(parent ?? '__root__') ?? [])
        .sort((a, b) => a.code.localeCompare(b.code))
        .map((a) => ({ account: a, children: build(a.id) }));
    return build(null);
  }

  const treeData = $derived(buildTree(filtered));
  const debitTree = $derived(buildSideTree(filtered, 'debit'));
  const creditTree = $derived(buildSideTree(filtered, 'credit'));

  let editing = $state<Account | null>(null);
  let creating = $state(false);
  const canEditStructure = $derived(creating ? can('account.create') : can('account.update'));
  const canRename = $derived(creating ? can('account.create') : can('account.rename'));
  const canActivate = $derived(creating ? can('account.create') : can('account.activate'));
  const canSaveAccount = $derived(canEditStructure || canRename || canActivate);
  const partialAccountEdit = $derived(
    canSaveAccount && !(canEditStructure && canRename && canActivate),
  );
  let form = $state<AccountInput>({
    code: '',
    name: '',
    description: '',
    type: 'asset',
    normal_balance: 'debit',
    parent_account_id: null,
    is_postable: true,
    is_active: true,
    availability: 'intern',
    legal_basis: '',
  });
  let formErrors = $state<Record<string, string[]> | null>(null);
  let saving = $state(false);
  let codeAutoGenerated = $state(true);
  const editingId = $derived(editing?.id);
  const editingIsSystem = $derived(Boolean(editing?.is_system));
  const editingHasChildren = $derived(
    editingId ? items.some((account) => account.parent_account_id === editingId) : false,
  );

  function isDescendant(accountId: string, ancestorId: string): boolean {
    let current = items.find((account) => account.id === accountId);
    const visited = new Set<string>();
    while (current?.parent_account_id && !visited.has(current.id)) {
      if (current.parent_account_id === ancestorId) return true;
      visited.add(current.id);
      current = items.find((account) => account.id === current!.parent_account_id);
    }
    return false;
  }

  const parentOptions = $derived<ComboOption[]>([
    { id: '', label: 'Akun utama (tanpa parent)' },
    ...items
      .filter(
        (account) =>
          account.id !== editing?.id && (!editing || !isDescendant(account.id, editing.id)),
      )
      .map((account) => ({
        id: account.id,
        label: account.name,
        code: account.code,
        tag: account.is_postable === false ? 'PARENT' : null,
        isFake: account.is_fake,
      })),
  ]);

  function nextAccountCode(parentId: string | null, excludeId?: string): string {
    const siblings = items.filter(
      (account) => (account.parent_account_id ?? null) === parentId && account.id !== excludeId,
    );
    const numericCodes = siblings
      .map((account) => account.code.trim())
      .filter((code) => /^\d+$/.test(code));
    if (numericCodes.length > 0) {
      const lastCode = numericCodes.reduce((max, code) =>
        Number(code) > Number(max) ? code : max,
      );
      return String(Number(lastCode) + 1).padStart(lastCode.length, '0');
    }

    const parent = parentId ? items.find((account) => account.id === parentId) : null;
    if (parent && /^\d+$/.test(parent.code)) return String(Number(parent.code) + 1);

    const rootCodes = items
      .filter((account) => !account.parent_account_id && account.id !== excludeId)
      .map((account) => account.code.trim())
      .filter((code) => /^\d+$/.test(code));
    if (rootCodes.length === 0) return '1000';
    const lastRootCode = rootCodes.reduce((max, code) => (Number(code) > Number(max) ? code : max));
    return String(Number(lastRootCode) + 1).padStart(lastRootCode.length, '0');
  }

  function changeParent(value: string) {
    form.parent_account_id = value || null;
    const parent = value ? items.find((account) => account.id === value) : null;
    if (parent) form.type = parent.type;
    if (creating && codeAutoGenerated) form.code = nextAccountCode(form.parent_account_id);
  }

  async function load() {
    loading = true;
    error = null;
    try {
      items = await accountApi.list('', null, false, undefined, false);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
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
    listReturn.restore();
    await load();
    const accountId = $page.url.searchParams.get('review_account_id');
    const account = items.find((item) => item.id === accountId);
    if (account) openEdit(account);
  });

  function openCreate() {
    creating = true;
    editing = null;
    codeAutoGenerated = true;
    form = {
      code: nextAccountCode(null),
      name: '',
      description: '',
      type: 'asset',
      normal_balance: 'debit',
      parent_account_id: null,
      is_postable: true,
      is_active: true,
      availability: 'intern',
      legal_basis: '',
    };
    formErrors = null;
  }

  function openEdit(a: Account) {
    listReturn.remember(a.id);
    creating = false;
    editing = a;
    codeAutoGenerated = false;
    const hasChildren = items.some((account) => account.parent_account_id === a.id);
    form = {
      code: a.code,
      name: a.name,
      description: a.description ?? '',
      type: a.parent_account_id
        ? (items.find((account) => account.id === a.parent_account_id)?.type ?? a.type)
        : a.type,
      normal_balance: a.normal_balance,
      parent_account_id: a.parent_account_id,
      is_postable: hasChildren ? false : a.is_postable,
      is_active: a.is_active,
      availability: a.availability,
      legal_basis: a.legal_basis ?? '',
    };
    formErrors = null;
  }

  function closeForm() {
    listReturn.resume();
    deletionError = null;
    deletionUsage = null;
    editing = null;
    creating = false;
    formErrors = null;
    codeAutoGenerated = true;
  }

  async function save() {
    formErrors = null;
    if (form.availability !== 'intern' && !form.legal_basis?.trim()) {
      formErrors = {
        legal_basis: ['Dasar hukum wajib diisi untuk akun Fiskal atau Intern & Fiskal.'],
      };
      return;
    }

    saving = true;
    try {
      if (editing) {
        await accountApi.update(editing.id, form);
      } else {
        await accountApi.create(form);
      }
      closeForm();
      await load();
    } catch (e) {
      if (e instanceof ApiError) {
        const body = e.body as { errors?: Record<string, string[]> } | null;
        formErrors = body?.errors ?? null;
      } else {
        formErrors = { _: [(e as Error).message] };
      }
    } finally {
      saving = false;
    }
  }

  async function destroy(a: Account, confirmInactiveUsage = false) {
    if (
      !confirm(
        confirmInactiveUsage
          ? `Hapus akun ${a.code} — ${a.name}? Referensi jurnal pada periode nonaktif atau ditutup tetap tersimpan. Akun tidak lagi tampil di pilihan debit/kredit.`
          : `Hapus akun ${a.code} — ${a.name}? Penggunaan akun pada jurnal akan diperiksa terlebih dahulu.`,
      )
    )
      return;
    deletionError = null;
    deletionUsage = null;
    try {
      await accountApi.destroy(a.id, undefined, confirmInactiveUsage);
      closeForm();
      await load();
    } catch (e) {
      deletionError = e instanceof Error ? e.message : String(e);
      if (e instanceof ApiError && e.body && typeof e.body === 'object' && 'usage' in e.body) {
        deletionUsage = (e.body as { usage: AccountDeletionContext }).usage;
      }
      await tick();
      deletionAlert?.focus({ preventScroll: true });
      deletionAlert?.scrollIntoView({ block: 'nearest' });
    }
  }

  function fieldErr(name: string): string | null {
    return formErrors?.[name]?.[0] ?? null;
  }

  function clearAccountFilters() {
    filterType = '';
    filterNormalBalance = '';
    filterAvailability = '';
    filterStatus = '';
    filterPostable = '';
    filterFake = '';
  }
  const table = useDataTable(() => listFiltered);
  const listReturn = createListReturn<{
    collapsedAccounts: typeof collapsedAccounts;
    viewMode: typeof viewMode;
    treeSearch: string;
    listSearch: string;
    filterType: typeof filterType;
    filterNormalBalance: typeof filterNormalBalance;
    filterAvailability: typeof filterAvailability;
    filterStatus: typeof filterStatus;
    filterPostable: typeof filterPostable;
    filterFake: typeof filterFake;
    table?: TableState;
  }>(
    'accounts',
    () => ({
      collapsedAccounts,
      viewMode,
      treeSearch,
      listSearch,
      filterType,
      filterNormalBalance,
      filterAvailability,
      filterStatus,
      filterPostable,
      filterFake,
      table: tableState(table),
    }),
    (saved) => {
      ({
        collapsedAccounts,
        viewMode,
        treeSearch,
        listSearch,
        filterType,
        filterNormalBalance,
        filterAvailability,
        filterStatus,
        filterPostable,
        filterFake,
      } = saved);
      restoreTableState(table, saved.table);
    },
    () => !loading && !(editing || creating),
  );
</script>

<div class="px-6 py-6">
  <header class="mb-5 flex items-center justify-between">
    <div>
      <p class="text-xs font-medium text-text-muted">Master / Akun</p>
      <h1 class="text-2xl font-bold">Bagan Akun</h1>
      <p class="mt-1 text-sm text-text-muted">{items.length} akun</p>
    </div>
    <div class="flex items-center gap-2">
      {#if can('settings.coa_template.manage')}
        <button
          type="button"
          class="rounded-md border border-border-default px-4 py-2 text-sm font-semibold hover:border-primary hover:text-primary"
          onclick={() => (templateFormOpen = !templateFormOpen)}
          data-testid="coa-save-template"
        >
          Simpan sebagai template
        </button>
      {/if}
      {#if can('account.create')}
        <button
          type="button"
          class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-active"
          onclick={openCreate}
          data-testid="account-create"
        >
          + Akun Baru
        </button>
      {/if}
    </div>
  </header>

  {#if templateFormOpen}
    <form
      class="mb-4 flex flex-wrap items-end gap-3 rounded-md border border-border-default bg-card-bg p-4"
      onsubmit={(event) => {
        event.preventDefault();
        void saveAsTemplate();
      }}
    >
      <label class="min-w-64 flex-1">
        <span class="mb-1 block text-xs font-semibold">Nama template organisasi</span>
        <input
          class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
          bind:value={templateName}
          maxlength="120"
          required
          data-testid="coa-template-name"
        />
      </label>
      <button
        type="submit"
        class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-active disabled:opacity-60"
        disabled={templateBusy || !templateName.trim()}
        data-testid="coa-template-submit"
      >
        {templateBusy ? 'Menyimpan…' : 'Simpan'}
      </button>
      <p class="w-full text-xs text-text-muted">
        Menyimpan salinan seluruh akun workspace ini sebagai template organisasi. Hanya organisasi
        Anda yang dapat memakainya.
      </p>
    </form>
  {/if}
  {#if templateError}
    <p
      class="mb-3 rounded-md border border-danger bg-danger-light p-3 text-sm text-danger"
      role="alert"
    >
      {templateError}
    </p>
  {/if}
  {#if templateMessage}
    <p class="mb-3 text-sm text-paid" role="status">{templateMessage}</p>
  {/if}

  <!-- Tabs + list controls -->
  <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
    <div class="inline-flex rounded-md border border-border-default bg-card-bg p-0.5 text-sm">
      {#each [{ id: 'list', label: 'List' }, { id: 'tree', label: 'Tree' }, { id: 'tview', label: 'T-view' }] as t}
        <button
          type="button"
          class="rounded px-3 py-1.5 font-medium transition-colors {viewMode === t.id
            ? 'bg-primary-light text-primary-active'
            : 'text-text-muted hover:text-text-default'}"
          onclick={() => (viewMode = t.id as ViewMode)}
          data-testid="coa-tab-{t.id}"
        >
          {t.label}
        </button>
      {/each}
    </div>
    <div
      class="flex w-full min-w-0 flex-wrap items-center gap-2 sm:ml-4 sm:w-auto sm:flex-1 sm:justify-end"
    >
      {#if viewMode === 'list'}
        <label class="relative min-w-0 flex-1 sm:max-w-md">
          <span class="sr-only">Cari akun</span>
          <svg
            class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7"></circle>
            <path d="m20 20-4-4"></path>
          </svg>
          <input
            type="search"
            placeholder="Cari kode, nama, atau deskripsi akun…"
            class="w-full rounded-md border border-border-default bg-card-bg py-1.5 pl-9 pr-3 text-sm focus:border-primary focus:outline-none"
            bind:value={listSearch}
            data-testid="account-list-search"
          />
        </label>
        <button
          type="button"
          class="relative inline-flex shrink-0 items-center gap-2 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary {filterOpen ||
          activeFilterCount > 0
            ? 'border-primary/40 bg-primary-light text-primary'
            : 'border-border-default bg-card-bg text-text-default hover:border-primary hover:text-primary'}"
          onclick={() => (filterOpen = true)}
          aria-label={activeFilterCount > 0
            ? `Filter, ${activeFilterCount} aktif`
            : 'Buka filter akun'}
          data-testid="account-filter-button"
        >
          <svg
            class="h-4 w-4"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            aria-hidden="true"
          >
            <path d="M4 6h16M7 12h10M10 18h4"></path>
          </svg>
          <span class="hidden sm:inline">Filter</span>
          {#if activeFilterCount > 0}
            <span
              class="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-card-bg bg-danger"
              aria-hidden="true"
              data-testid="account-filter-active-dot"
            ></span>
          {/if}
        </button>
      {:else}
        <input
          type="search"
          placeholder="Cari kode, nama, atau deskripsi akun…"
          class="w-full rounded-md border border-border-default bg-card-bg px-3 py-1.5 text-sm focus:border-primary focus:outline-none sm:w-72"
          bind:value={treeSearch}
        />
      {/if}
    </div>
  </div>

  {#if loading}
    <div class="text-text-muted">Memuat…</div>
  {:else if error}
    <div class="rounded-md border border-danger bg-danger-light p-3 text-sm text-danger">
      {error}
    </div>
  {:else if viewMode === 'list'}
    <div
      class="max-h-[calc(100vh-14rem)] overflow-auto overscroll-contain rounded-lg border border-border-default bg-card-bg shadow-xs"
    >
      <table class="ak-table">
        <thead>
          <tr>
            <SortTh {table} field="code">Kode</SortTh>
            <SortTh {table} field="name">Nama</SortTh>
            <SortTh {table} field="type">Tipe</SortTh>
            <SortTh {table} field="normal_balance">Normal</SortTh>
            <SortTh {table} field="is_postable" class="text-center">Postable</SortTh>
            <SortTh {table} field="is_active" class="text-center">Status</SortTh>
            <SortTh {table} field="availability" class="text-center">Ketersediaan</SortTh>
          </tr>
        </thead>
        <tbody>
          {#each table.rows as a (a.id)}
            {@const isParent = items.some((child) => child.parent_account_id === a.id)}
            <tr
              data-return-row={`accounts:${a.id}`}
              class="group/account cursor-pointer"
              onclick={() => openEdit(a)}
              aria-label={`${a.code} ${a.name}. ${a.description ?? 'Deskripsi akun belum diisi.'}`}
              aria-describedby={`account-description-${a.id}`}
            >
              <td class="font-mono {a.is_active ? '' : 'text-text-muted'}">
                <span class="inline-flex items-center gap-2">
                  {#if a.is_fake}
                    <span
                      class="h-1.5 w-1.5 shrink-0 rounded-full bg-text-muted/60"
                      title="Akun hasil import fake data"
                      aria-label="Akun fake"
                    ></span>
                  {:else}
                    <span class="h-1.5 w-1.5 shrink-0" aria-hidden="true"></span>
                  {/if}
                  {a.code}
                  {#if a.is_system}
                    <span
                      class="text-xs text-info"
                      title="Akun wajib sistem"
                      aria-label="Akun wajib sistem">🔒</span
                    >
                  {/if}
                </span>
              </td>
              <td>
                <span class="relative inline-block max-w-full align-bottom">
                  <span
                    class="block truncate {a.is_active
                      ? isParent
                        ? 'font-semibold text-text-strong'
                        : ''
                      : 'text-text-muted'}">{a.name}</span
                  >
                  <AccountDescriptionTooltip
                    id={`account-description-${a.id}`}
                    description={a.description}
                  />
                </span>
              </td>
              <td class="capitalize">{TYPE_LABEL[a.type] ?? a.type}</td>
              <td>
                <span
                  class="ak-pill {a.normal_balance === 'debit'
                    ? 'bg-info-light text-info'
                    : 'bg-warning-light text-warning'}"
                >
                  {a.normal_balance}
                </span>
              </td>
              <td class="text-center">{a.is_postable ? '✓' : '—'}</td>
              <td class="text-center whitespace-nowrap {a.is_active ? '' : 'text-text-muted'}"
                >{a.is_active ? 'Aktif' : 'Tidak aktif'}</td
              >
              <td class="text-center">
                <span
                  class="inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold {a.availability ===
                  'both'
                    ? 'bg-gradient-to-r from-[#22c55e] to-[#facc15] text-white'
                    : a.availability === 'intern'
                      ? 'bg-paid-light text-paid'
                      : 'bg-[#fff0b8] text-[#8a5a00]'}"
                >
                  {AVAILABILITY_LABEL[a.availability] ?? a.availability}
                </span>
              </td>
            </tr>
          {:else}
            <tr
              ><td colspan="7" class="px-4 py-10 text-center text-text-muted"
                >{listSearch || activeFilterCount > 0
                  ? 'Tidak ada akun yang sesuai dengan filter.'
                  : 'Belum ada akun.'}</td
              ></tr
            >
          {/each}
        </tbody>
      </table>
      <TablePager {table} label="Navigasi halaman akun" />
    </div>
  {:else if viewMode === 'tree'}
    <div class="rounded-lg border border-border-default bg-card-bg shadow-xs">
      <div
        class="grid grid-cols-[1fr_8rem_5rem_3.5rem_3.5rem_6rem] gap-2 border-b border-border-default bg-page-bg px-3 py-2 text-[0.6875rem] font-semibold uppercase tracking-wider text-text-muted"
      >
        <span>Akun</span>
        <span>Tipe</span>
        <span>Normal</span>
        <span class="text-center">Post</span>
        <span class="text-center">Aktif</span>
        <span class="text-center">Mode</span>
      </div>
      {#each treeData as node (node.account.id)}
        <CoaTreeNode {node} onSelect={openEdit} {collapsedAccounts} onToggle={toggleAccount} />
      {:else}
        <div class="px-4 py-10 text-center text-sm text-text-muted">Belum ada akun.</div>
      {/each}
    </div>
  {:else if viewMode === 'tview'}
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <section class="rounded-lg border border-border-default bg-card-bg shadow-xs">
        <header
          class="flex items-center justify-between border-b border-border-default bg-info-light px-4 py-2"
        >
          <strong class="text-info">Debit-normal</strong>
          <span class="ak-pill bg-card-bg text-info"
            >{filtered.filter((a) => a.normal_balance === 'debit').length}</span
          >
        </header>
        <div
          class="grid grid-cols-[1fr_8rem_5rem_3.5rem_3.5rem_6rem] gap-2 border-b border-border-soft bg-page-bg px-3 py-2 text-[0.625rem] font-semibold uppercase tracking-wider text-text-muted"
        >
          <span>Akun</span>
          <span>Tipe</span>
          <span>Normal</span>
          <span class="text-center">Post</span>
          <span class="text-center">Aktif</span>
          <span class="text-center">Mode</span>
        </div>
        {#each debitTree as node (node.account.id)}
          <CoaTreeNode {node} onSelect={openEdit} {collapsedAccounts} onToggle={toggleAccount} />
        {:else}
          <div class="px-4 py-10 text-center text-sm text-text-muted">Tidak ada.</div>
        {/each}
      </section>

      <section class="rounded-lg border border-border-default bg-card-bg shadow-xs">
        <header
          class="flex items-center justify-between border-b border-border-default bg-warning-light px-4 py-2"
        >
          <strong class="text-warning">Credit-normal</strong>
          <span class="ak-pill bg-card-bg text-warning"
            >{filtered.filter((a) => a.normal_balance === 'credit').length}</span
          >
        </header>
        <div
          class="grid grid-cols-[1fr_8rem_5rem_3.5rem_3.5rem_6rem] gap-2 border-b border-border-soft bg-page-bg px-3 py-2 text-[0.625rem] font-semibold uppercase tracking-wider text-text-muted"
        >
          <span>Akun</span>
          <span>Tipe</span>
          <span>Normal</span>
          <span class="text-center">Post</span>
          <span class="text-center">Aktif</span>
          <span class="text-center">Mode</span>
        </div>
        {#each creditTree as node (node.account.id)}
          <CoaTreeNode {node} onSelect={openEdit} {collapsedAccounts} onToggle={toggleAccount} />
        {:else}
          <div class="px-4 py-10 text-center text-sm text-text-muted">Tidak ada.</div>
        {/each}
      </section>
    </div>
  {/if}
</div>

{#if filterOpen}
  <div
    class="fixed inset-0 z-40 flex items-center justify-center bg-black/30 p-4"
    onclick={() => (filterOpen = false)}
    onkeydown={(event) => event.key === 'Escape' && (filterOpen = false)}
    role="presentation"
  >
    <div
      class="w-full max-w-lg rounded-lg bg-card-bg p-5 shadow-lg"
      onclick={(event) => event.stopPropagation()}
      onkeydown={(event) => event.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-filter-title"
      tabindex="-1"
    >
      <div class="mb-4 flex items-start justify-between gap-4">
        <div>
          <h2 id="account-filter-title" class="text-lg font-bold">Filter Akun</h2>
          <p class="mt-1 text-xs text-text-muted">Persempit daftar akun berdasarkan atributnya.</p>
        </div>
        <button
          type="button"
          class="rounded-md p-1 text-xl leading-none text-text-muted hover:bg-page-bg hover:text-text-default"
          onclick={() => (filterOpen = false)}
          aria-label="Tutup filter akun"
        >
          ×
        </button>
      </div>

      <div class="grid gap-3 text-sm sm:grid-cols-2">
        <label>
          <span class="mb-1 block font-medium">Tipe akun</span>
          <select
            class="w-full rounded-md border border-border-default bg-card-bg px-2 py-1.5"
            bind:value={filterType}
          >
            <option value="">Semua tipe</option>
            {#each Object.entries(TYPE_LABEL) as [value, label]}
              <option {value}>{label}</option>
            {/each}
          </select>
        </label>
        <label>
          <span class="mb-1 block font-medium">Saldo normal</span>
          <select
            class="w-full rounded-md border border-border-default bg-card-bg px-2 py-1.5"
            bind:value={filterNormalBalance}
          >
            <option value="">Semua saldo</option>
            <option value="debit">Debit</option>
            <option value="credit">Credit</option>
          </select>
        </label>
        <label>
          <span class="mb-1 block font-medium">Ketersediaan</span>
          <select
            class="w-full rounded-md border border-border-default bg-card-bg px-2 py-1.5"
            bind:value={filterAvailability}
          >
            <option value="">Semua ketersediaan</option>
            <option value="intern">Intern</option>
            <option value="fiskal">Fiskal</option>
            <option value="both">Intern &amp; Fiskal</option>
          </select>
        </label>
        <label>
          <span class="mb-1 block font-medium">Status</span>
          <select
            class="w-full rounded-md border border-border-default bg-card-bg px-2 py-1.5"
            bind:value={filterStatus}
          >
            <option value="">Semua status</option>
            <option value="active">Aktif</option>
            <option value="inactive">Tidak aktif</option>
          </select>
        </label>
        <label>
          <span class="mb-1 block font-medium">Penggunaan</span>
          <select
            class="w-full rounded-md border border-border-default bg-card-bg px-2 py-1.5"
            bind:value={filterPostable}
          >
            <option value="">Semua akun</option>
            <option value="postable">Postable</option>
            <option value="non_postable">Parent / non-postable</option>
          </select>
        </label>
        <label>
          <span class="mb-1 block font-medium">Sumber akun</span>
          <select
            class="w-full rounded-md border border-border-default bg-card-bg px-2 py-1.5"
            bind:value={filterFake}
          >
            <option value="">Semua sumber</option>
            <option value="manual">Manual</option>
            <option value="fake">Import fake data</option>
          </select>
        </label>
      </div>

      <div class="mt-5 flex items-center justify-between gap-3 border-t border-border-default pt-4">
        <button
          type="button"
          class="text-sm font-medium text-text-muted hover:text-text-default"
          onclick={clearAccountFilters}
        >
          Reset filter
        </button>
        <button
          type="button"
          class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-active"
          onclick={() => (filterOpen = false)}
        >
          Terapkan
        </button>
      </div>
    </div>
  </div>
{/if}

{#if creating || editing}
  <div
    class="fixed inset-0 z-30 flex items-center justify-center bg-black/30 p-4"
    onclick={closeForm}
    onkeydown={(event) => event.key === 'Escape' && closeForm()}
    role="presentation"
  >
    <div
      class="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-lg bg-card-bg p-6 shadow-lg"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-form-title"
      tabindex="-1"
    >
      <div class="mb-4 flex items-start justify-between gap-4">
        <h2 id="account-form-title" class="text-lg font-bold">
          {editing ? `${canSaveAccount ? 'Edit' : 'Detail'} Akun ${editing.code}` : 'Akun Baru'}
        </h2>
        <button
          type="button"
          class="rounded-md p-1 text-xl leading-none text-text-muted hover:bg-page-bg hover:text-text-default"
          onclick={closeForm}
          aria-label="Tutup editor akun"
          title="Tutup"
        >
          ×
        </button>
      </div>
      {#if !canSaveAccount}
        <PermissionNotice
          class="mb-4"
          testId="account-read-only-notice"
          message={readOnlyNotice('mengubah akun')}
        />
      {:else if partialAccountEdit}
        <PermissionNotice
          class="mb-4"
          testId="account-partial-edit-notice"
          message="Sebagian isian terkunci karena izin Anda terbatas. Hubungi admin workspace bila perlu mengubah isian lainnya."
        />
      {/if}
      {#if editingIsSystem}
        <div
          class="mb-4 rounded-md border border-info/30 bg-info-light px-3 py-2 text-sm text-info"
        >
          Akun wajib sistem. Struktur akun dikunci agar perhitungan dan jurnal koreksi fiskal selalu
          tersedia; deskripsi dan dasar hukum tetap dapat diperbarui.
        </div>
      {/if}
      {#if editing && !editingIsSystem && !deletionError}
        <div class="mb-4 rounded-md border border-border-default bg-page-bg p-3 text-sm">
          <p>
            Akun yang dipakai jurnal pada periode aktif harus diganti terlebih dahulu. Referensi
            pada periode nonaktif atau ditutup dapat dipertahankan melalui soft delete akun.
          </p>
          {#if can('journal.read')}
            <a
              class="mt-2 inline-flex font-semibold text-primary hover:underline"
              data-testid="account-review-journals"
              href={`/journals?delete_account_id=${encodeURIComponent(editing.id)}`}
              >Lihat Jurnal yang Menggunakan Akun</a
            >
          {/if}
        </div>
      {/if}
      {#if deletionError}
        <div
          class="mb-4 rounded-md border border-border-default bg-page-bg p-3 text-sm text-text-default"
          role="alert"
          tabindex="-1"
          bind:this={deletionAlert}
          data-testid="account-delete-blocked"
        >
          <p>{deletionError}</p>
          {#if deletionUsage && editing}
            {#if can('journal.read') && deletionUsage.journal_count > 0}
              <a
                class="mt-3 inline-flex font-semibold text-primary hover:underline"
                data-testid="account-related-journals"
                href={`/journals?delete_account_id=${encodeURIComponent(editing.id)}`}
                >Lihat {deletionUsage.journal_count} Jurnal yang Menggunakan Akun</a
              >
            {/if}
            {#if deletionUsage.can_soft_delete && can('account.delete')}
              <button
                type="button"
                class="mt-3 block rounded-md border border-danger/40 px-3 py-2 font-semibold text-danger hover:bg-danger-light"
                data-testid="account-soft-delete-inactive"
                onclick={() => destroy(editing!, true)}>Hapus Akun, Pertahankan Histori</button
              >
            {/if}
          {/if}
        </div>
      {/if}
      <div class="grid grid-cols-2 gap-3 text-sm">
        <label class="col-span-1">
          <span class="block font-medium mb-1">Tipe</span>
          <select
            class="w-full rounded-md border border-border-default px-2 py-1.5 disabled:cursor-not-allowed disabled:bg-page-bg disabled:text-text-muted"
            bind:value={form.type}
            disabled={editingIsSystem || !!form.parent_account_id || !canEditStructure}
          >
            <option value="asset">Asset</option>
            <option value="liability">Liability</option>
            <option value="equity">Equity</option>
            <option value="revenue">Revenue</option>
            <option value="cogs">COGS</option>
            <option value="expense">Expense</option>
          </select>
          {#if form.parent_account_id}
            <span class="mt-1 block text-xs text-text-muted">
              Tipe mengikuti akun parent ({TYPE_LABEL[form.type] ?? form.type}).
            </span>
          {:else}
            <span class="mt-1 block text-xs text-text-muted">Pilih tipe untuk akun utama.</span>
          {/if}
        </label>
        <label class="col-span-1">
          <span class="block font-medium mb-1">Akun Parent</span>
          {#if editingIsSystem || !canEditStructure}
            <div
              class="rounded-md border border-border-default bg-page-bg px-2 py-1.5 text-text-muted"
            >
              {form.parent_account_id
                ? (items.find((account) => account.id === form.parent_account_id)?.name ??
                  'Akun parent')
                : 'Akun utama (tanpa parent)'}
            </div>
          {:else}
            <Combobox
              options={parentOptions}
              value={form.parent_account_id ?? ''}
              placeholder="Cari kode atau nama akun parent…"
              emptyText="Akun parent tidak ditemukan."
              testId="account-parent"
              onSelect={changeParent}
            />
          {/if}
          <span class="mt-1 block text-xs text-text-muted"
            >Menentukan akun ini berada di bawah kelompok mana.</span
          >
        </label>
        <div
          class="col-span-2 grid grid-cols-[92px_minmax(0,1fr)_auto] items-start gap-x-1 gap-y-2"
        >
          <label>
            <span class="block font-medium mb-1">Kode <span class="text-danger">*</span></span>
            <input
              id="account-code-input"
              class="w-[87px] rounded-md border border-border-default py-1.5 text-left font-mono"
              style="padding-left: 8px !important; padding-right: 0 !important; text-indent: 0;"
              bind:value={form.code}
              oninput={() => (codeAutoGenerated = false)}
              disabled={editingIsSystem || !canEditStructure}
            />
            <span class="mt-1 block text-xs text-text-muted">Otomatis</span>
            {#if fieldErr('code')}<span class="text-xs text-danger">{fieldErr('code')}</span>{/if}
          </label>
          <label>
            <span class="block font-medium mb-1">Nama <span class="text-danger">*</span></span>
            <input
              class="w-full rounded-md border border-border-default px-2 py-1.5"
              bind:value={form.name}
              disabled={editingIsSystem || !canRename}
            />
            {#if fieldErr('name')}<span class="text-xs text-danger">{fieldErr('name')}</span>{/if}
          </label>
          <label class="ml-4">
            <span class="block font-medium mb-1">Normal Balance</span>
            <div
              class="flex min-h-[34px] items-center gap-1"
              role="radiogroup"
              aria-label="Normal Balance"
            >
              <button
                type="button"
                role="radio"
                aria-checked={form.normal_balance === 'debit'}
                disabled={editingIsSystem || !canEditStructure}
                class="ak-pill inline-flex items-center justify-center border-0 px-3 py-1.5 font-semibold uppercase transition {form.normal_balance ===
                'debit'
                  ? 'bg-info-light text-info'
                  : 'bg-page-bg text-text-muted'}"
                onclick={() => (form.normal_balance = 'debit')}
              >
                debit
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={form.normal_balance === 'credit'}
                disabled={editingIsSystem || !canEditStructure}
                class="ak-pill inline-flex items-center justify-center border-0 px-3 py-1.5 font-semibold uppercase transition {form.normal_balance ===
                'credit'
                  ? 'bg-warning-light text-warning'
                  : 'bg-page-bg text-text-muted'}"
                onclick={() => (form.normal_balance = 'credit')}
              >
                credit
              </button>
            </div>
          </label>
        </div>
        <label class="col-span-2">
          <span class="block font-medium mb-1">Deskripsi akun</span>
          <textarea
            class="min-h-40 w-full resize-y rounded-md border border-border-default px-3 py-2 leading-6"
            bind:value={form.description}
            disabled={!canEditStructure}
            maxlength="2000"
            placeholder="Definisi akun, kapan digunakan, dan contoh peristiwa ekonominya."
          ></textarea>
          <span class="mt-1 block text-xs text-text-muted">
            Gunakan informasi faktual yang membantu operator memilih akun dengan tepat. Deskripsi
            ini tampil sebagai tooltip pada bagan akun.
          </span>
          {#if fieldErr('description')}<span class="text-xs text-danger"
              >{fieldErr('description')}</span
            >{/if}
        </label>
        <div
          class="col-span-2 grid gap-3 rounded-md border border-border-soft bg-page-bg/40 p-3 md:grid-cols-2"
        >
          <div>
            <span class="block font-medium">Ketersediaan akun</span>
            <span class="mt-0.5 block text-xs text-text-muted">
              Tentukan mode jurnal yang boleh memakai akun ini.
            </span>
            <div class="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Ketersediaan akun">
              <button
                type="button"
                role="radio"
                aria-checked={form.availability === 'intern'}
                disabled={editingIsSystem || !canEditStructure}
                class="rounded-full border px-3 py-1.5 text-xs font-semibold transition {form.availability ===
                'intern'
                  ? 'border-paid bg-paid-light text-paid ring-2 ring-paid/20'
                  : 'border-border-default bg-page-bg text-text-muted hover:border-text-muted hover:bg-page-bg'}"
                onclick={() => (form.availability = 'intern')}
              >
                Intern
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={form.availability === 'both'}
                disabled={editingIsSystem || !canEditStructure}
                class="rounded-full border px-3 py-1.5 text-xs font-semibold transition {form.availability ===
                'both'
                  ? 'border-[#8fbd35] bg-gradient-to-r from-[#22c55e] to-[#facc15] text-white ring-2 ring-[#8fbd35]/25'
                  : 'border-border-default bg-page-bg text-text-muted hover:border-text-muted hover:bg-page-bg'}"
                onclick={() => (form.availability = 'both')}
              >
                Intern &amp; Fiskal
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={form.availability === 'fiskal'}
                disabled={editingIsSystem || !canEditStructure}
                class="rounded-full border px-3 py-1.5 text-xs font-semibold transition {form.availability ===
                'fiskal'
                  ? 'border-[#e7b818] bg-[#fff0b8] text-[#8a5a00] ring-2 ring-[#e7b818]/25'
                  : 'border-border-default bg-page-bg text-text-muted hover:border-text-muted hover:bg-page-bg'}"
                onclick={() => (form.availability = 'fiskal')}
              >
                Fiskal
              </button>
            </div>
            {#if form.availability === 'intern'}
              <span class="mt-1 block text-xs text-text-muted"
                >Hanya muncul pada jurnal intern.</span
              >
            {:else if form.availability === 'fiskal'}
              <span class="mt-1 block text-xs text-text-muted"
                >Hanya muncul pada jurnal fiskal.</span
              >
            {:else}
              <span class="mt-1 block text-xs text-text-muted">Muncul pada kedua jenis jurnal.</span
              >
            {/if}
          </div>
          <div class="grid content-start gap-2">
            <div
              class="flex items-center gap-2 rounded-md border border-border-soft bg-page-bg p-3"
            >
              <button
                type="button"
                class="ak-toggle ak-toggle--primary"
                class:ak-toggle--on={form.is_active}
                role="switch"
                aria-checked={form.is_active}
                aria-label="Aktif"
                disabled={editingIsSystem || !canActivate}
                onclick={() => (form.is_active = !form.is_active)}
              ></button>
              <span>
                <span class="block font-medium">Aktif</span>
                <span class="block text-xs text-text-muted">Tersedia untuk transaksi baru</span>
              </span>
            </div>
            <div
              class="flex items-center gap-2 rounded-md border border-border-soft bg-page-bg p-3 {editingHasChildren
                ? 'cursor-not-allowed opacity-60'
                : ''}"
            >
              <button
                type="button"
                class="ak-toggle ak-toggle--primary"
                class:ak-toggle--on={form.is_postable}
                role="switch"
                aria-checked={form.is_postable}
                aria-label="Postable"
                disabled={editingIsSystem || editingHasChildren || !canEditStructure}
                onclick={() => (form.is_postable = !form.is_postable)}
              ></button>
              <span>
                <span class="block font-medium">Postable</span>
                <span class="block text-xs text-text-muted"
                  >{editingHasChildren
                    ? 'Parent tidak dapat dipakai pada baris jurnal'
                    : 'Bisa dipakai pada baris jurnal'}</span
                >
              </span>
            </div>
          </div>
        </div>
      </div>

      {#if form.availability !== 'intern'}
        <label class="mt-3 block text-sm">
          <span class="mb-1 block font-medium">
            Dasar hukum <span class="text-danger">*</span>
          </span>
          <textarea
            class="min-h-24 w-full resize-y rounded-md border border-border-default px-3 py-2 leading-6"
            bind:value={form.legal_basis}
            disabled={!canEditStructure}
            maxlength="2000"
            required
            aria-invalid={!!fieldErr('legal_basis')}
            placeholder="Contoh: UU PPh Pasal 6 ayat (1)"
          ></textarea>
          <span class="mt-1 block text-xs text-text-muted">
            Cantumkan regulasi atau ketentuan pajak yang menjadi dasar penggunaan akun ini.
          </span>
          {#if fieldErr('legal_basis')}
            <span class="text-xs text-danger">{fieldErr('legal_basis')}</span>
          {/if}
        </label>
      {/if}

      <div class="mt-5 flex items-center justify-between gap-2">
        <div>
          {#if editing && !editingIsSystem && can('account.delete')}
            <button
              type="button"
              class="rounded-md border border-danger/40 bg-danger-light px-3 py-2 text-sm font-semibold text-danger hover:bg-danger hover:text-white disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-danger-light disabled:hover:text-danger"
              onclick={() => destroy(editing!)}
              disabled={editingHasChildren}
              title={editingHasChildren
                ? 'Parent tidak dapat dihapus selama masih memiliki sub-akun'
                : 'Hapus akun'}
            >
              {editingHasChildren ? 'Parent tidak dapat dihapus' : 'Hapus'}
            </button>
            {#if editingHasChildren}
              <p class="mt-1 max-w-xs text-xs text-text-muted">
                Hapus atau pindahkan semua sub-akun terlebih dahulu.
              </p>
            {/if}
          {:else if editingIsSystem}
            <p class="max-w-xs text-xs text-text-muted">Akun wajib sistem tidak dapat dihapus.</p>
          {/if}
        </div>
        <div class="flex gap-2">
          <button
            type="button"
            class="text-sm text-text-muted hover:text-text-default"
            onclick={closeForm}>{canSaveAccount ? 'Batal' : 'Tutup'}</button
          >
          {#if canSaveAccount}
            <button
              type="button"
              class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-active disabled:opacity-50"
              onclick={save}
              disabled={saving}
            >
              {saving ? 'Menyimpan…' : 'Simpan'}
            </button>
          {/if}
        </div>
      </div>
    </div>
  </div>
{/if}
