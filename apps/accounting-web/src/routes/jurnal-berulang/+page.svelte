<script lang="ts">
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import Select from '$lib/components/ui/Select.svelte';
  import Checkbox from '$lib/components/ui/Checkbox.svelte';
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

  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { auth } from '$lib/stores/auth.svelte.js';
  import { can } from '$lib/stores/permissions.svelte.js';
  import {
    recurringApi,
    type RecurringJournal,
    type RecurringInput,
    type Frequency,
  } from '$lib/api/recurring.js';
  import { templateApi, type JournalTemplateSummary } from '$lib/api/template.js';
  import { ApiError } from '$lib/api/client.js';
  import Combobox from '$lib/components/ui/Combobox.svelte';
  import DateInput from '$lib/components/ui/DateInput.svelte';
  import { formatDate, getTodayIso } from '$lib/utils/date.js';
  import PermissionNotice from '$lib/components/ui/PermissionNotice.svelte';
  import { notifyPermissionDenied, readOnlyNotice } from '$lib/utils/permission-feedback.js';
  import { alertDialog, confirmDialog } from '$lib/stores/dialogs.svelte.js';

  const AUTO_POST_DENIED =
    'Jadwal ini memakai posting otomatis. Menjalankan, melanjutkan, atau menyimpannya memerlukan izin menyetujui dan menyimpan jurnal. Hubungi admin workspace untuk meminta akses.';

  let items = $state<RecurringJournal[]>([]);
  let templates = $state<JournalTemplateSummary[]>([]);
  let loading = $state(true);
  let error = $state<string | null>(null);

  let editing = $state<RecurringJournal | null>(null);
  let creating = $state(false);
  let form = $state<RecurringInput>({
    template_id: '',
    name: '',
    frequency: 'monthly',
    day: 1,
    start_date: getTodayIso(),
  });
  let formErrors = $state<Record<string, string[]> | null>(null);
  let saving = $state(false);
  const canSaveSchedule = $derived(can(editing ? 'recurring.update' : 'recurring.create'));

  /** Auto-post schedules post journals, so they also need the posting permission. */
  function lacksPostPermission(autoPost: boolean | null | undefined): boolean {
    return Boolean(autoPost) && !can('journal.post');
  }

  function withPostPermission(autoPost: boolean | null | undefined, action: () => void) {
    if (lacksPostPermission(autoPost)) notifyPermissionDenied(AUTO_POST_DENIED);
    else action();
  }

  async function load() {
    loading = true;
    error = null;
    try {
      [items, templates] = await Promise.all([recurringApi.list(), templateApi.list(50)]);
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
  });

  function openCreate() {
    creating = true;
    editing = null;
    form = {
      template_id: templates[0]?.id ?? '',
      name: '',
      frequency: 'monthly',
      day: 1,
      start_date: getTodayIso(),
    };
    formErrors = null;
  }

  function openEdit(r: RecurringJournal) {
    listReturn.remember(r.id);
    creating = false;
    editing = r;
    form = {
      template_id: r.template_id,
      name: r.name,
      frequency: r.frequency,
      day: r.day,
      month: r.month,
      start_date: r.start_date,
      end_date: r.end_date,
      next_run_at: r.next_run_at,
      auto_post: r.auto_post,
    };
    formErrors = null;
  }

  function closeForm() {
    listReturn.resume();
    editing = null;
    creating = false;
    formErrors = null;
  }

  async function save() {
    saving = true;
    formErrors = null;
    try {
      if (editing) await recurringApi.update(editing.id, form);
      else await recurringApi.create(form);
      closeForm();
      await load();
    } catch (e) {
      if (e instanceof ApiError) {
        const body = e.body as { errors?: Record<string, string[]> } | null;
        formErrors = body?.errors ?? null;
      } else formErrors = { _: [(e as Error).message] };
    } finally {
      saving = false;
    }
  }

  async function pause(r: RecurringJournal) {
    try {
      await recurringApi.pause(r.id);
      closeForm();
      await load();
    } catch (e) {
      void alertDialog(e instanceof Error ? e.message : String(e));
    }
  }
  async function resume(r: RecurringJournal) {
    try {
      await recurringApi.resume(r.id);
      closeForm();
      await load();
    } catch (e) {
      void alertDialog(e instanceof Error ? e.message : String(e));
    }
  }
  async function run(r: RecurringJournal) {
    if (
      !(await confirmDialog({
        title: 'Jalankan jurnal berulang?',
        message: `${r.name} akan dijalankan sekarang.`,
        confirmLabel: 'Jalankan',
      }))
    )
      return;
    try {
      const res = await recurringApi.run(r.id);
      closeForm();
      await load();
      if (res.journal_id && can('journal.read')) {
        listReturn.remember(r.id);
        void goto(
          `/journals/${res.journal_id}?return_to=${encodeURIComponent('/jurnal-berulang')}`,
        );
      } else if (!res.journal_id)
        void alertDialog('Cek tanggal next_run.', 'Tidak ada jurnal yang dibuat');
    } catch (e) {
      void alertDialog(e instanceof Error ? e.message : String(e));
    }
  }
  async function destroy(r: RecurringJournal) {
    if (
      !(await confirmDialog({
        title: 'Hapus jurnal berulang?',
        message: `${r.name} akan dihapus.`,
        confirmLabel: 'Hapus',
        danger: true,
      }))
    )
      return;
    try {
      await recurringApi.destroy(r.id);
      closeForm();
      await load();
    } catch (e) {
      void alertDialog(e instanceof Error ? e.message : String(e));
    }
  }

  function statusColor(s: RecurringJournal['status']): string {
    return s === 'active'
      ? 'bg-paid-light text-paid'
      : s === 'paused'
        ? 'bg-warning-light text-warning'
        : 'bg-page-bg text-text-muted';
  }

  function fieldErr(name: string): string | null {
    return formErrors?.[name]?.[0] ?? null;
  }
  const table = useDataTable(() => items);
  const listReturn = createListReturn<{ table?: TableState }>(
    'recurring',
    () => ({ table: tableState(table) }),
    (saved) => restoreTableState(table, saved.table),
    () => !loading && !(editing || creating),
  );
</script>

<div class="px-6 py-6">
  <header class="mb-5 flex items-center justify-between">
    <div>
      <h1 class="text-2xl font-bold">Jurnal Berulang</h1>
      <p class="mt-1 text-sm text-text-muted">{items.length} schedule</p>
    </div>
    <TableSearch {table} placeholder="Cari jadwal…" />
    {#if can('recurring.create')}
      <button
        type="button"
        class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-active disabled:cursor-not-allowed disabled:opacity-50"
        onclick={openCreate}
        disabled={templates.length === 0}
        title={templates.length === 0 ? 'Buat template jurnal dulu' : undefined}
      >
        + Schedule Baru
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
    <div class="overflow-x-auto rounded-lg border border-border-default bg-card-bg shadow-xs">
      <table class="w-full text-sm">
        <thead class="bg-page-bg text-xs uppercase tracking-wider text-text-muted">
          <tr>
            <SortTh {table} field="name" class="px-4 py-3 text-left">Nama</SortTh>
            <SortTh
              {table}
              field={(row) => row.template_code ?? row.template_id.slice(0, 8)}
              name="template_code"
              class="px-4 py-3 text-left">Template</SortTh
            >
            <SortTh {table} field="frequency" class="px-4 py-3 text-left">Frekuensi</SortTh>
            <SortTh {table} field="start_date" class="px-4 py-3 text-left">Mulai</SortTh>
            <SortTh {table} field="next_run_at" class="px-4 py-3 text-left">Next Run</SortTh>
            <SortTh {table} field="status" class="px-4 py-3 text-left">Status</SortTh>
          </tr>
        </thead>
        <tbody>
          {#each table.rows as r (r.id)}
            <tr
              class="border-t border-border-soft hover:bg-page-bg cursor-pointer"
              data-return-row={`recurring:${r.id}`}
              onclick={() => openEdit(r)}
            >
              <td class="px-4 py-2 font-medium">{r.name}</td>
              <td class="px-4 py-2 font-mono text-xs"
                >{r.template_code ?? r.template_id.slice(0, 8)}</td
              >
              <td class="px-4 py-2 capitalize">{r.frequency}</td>
              <td class="px-4 py-2">{formatDate(r.start_date)}</td>
              <td class="px-4 py-2">{r.next_run_at ?? '—'}</td>
              <td class="px-4 py-2">
                <span
                  class="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold {statusColor(
                    r.status,
                  )}"
                >
                  {r.status}
                </span>
              </td>
            </tr>
          {:else}
            <tr
              ><td colspan="6" class="px-4 py-10 text-center text-text-muted"
                >Belum ada schedule.</td
              ></tr
            >
          {/each}
        </tbody>
      </table>
      <TablePager {table} label="Navigasi halaman jadwal" />
    </div>
  {/if}
</div>

{#if creating || editing}
  <Dialog
    open
    title={editing ? `${canSaveSchedule ? 'Edit' : 'Detail'} ${editing.name}` : 'Schedule Baru'}
    onClose={closeForm}
  >
    {#if !canSaveSchedule}
      <PermissionNotice
        class="mb-4"
        testId="recurring-read-only-notice"
        message={readOnlyNotice('mengedit jadwal jurnal berulang')}
      />
    {/if}
    <fieldset
      disabled={!can(editing ? 'recurring.update' : 'recurring.create')}
      class="grid grid-cols-2 gap-3 text-sm"
    >
      <label class="col-span-2">
        <span class="block font-medium mb-1">Template <span class="text-danger">*</span></span>
        <Combobox
          options={templates.map((t) => ({
            id: t.id,
            label: t.name,
            code: t.code,
            sublabel: t.description ?? null,
          }))}
          value={form.template_id}
          placeholder="Cari template (kode atau nama)…"
          onSelect={(id) => (form.template_id = id)}
        />
        {#if fieldErr('template_id')}<span class="text-xs text-danger"
            >{fieldErr('template_id')}</span
          >{/if}
      </label>
      <label class="col-span-2">
        <span class="block font-medium mb-1">Nama <span class="text-danger">*</span></span>
        <input
          class="w-full rounded-md border border-border-default px-2 py-1.5"
          bind:value={form.name}
        />
        {#if fieldErr('name')}<span class="text-xs text-danger">{fieldErr('name')}</span>{/if}
      </label>
      <label>
        <span class="block font-medium mb-1">Frekuensi</span>
        <Select
          bind:value={form.frequency}
          options={[
            { value: 'daily', label: 'Harian' },
            { value: 'weekly', label: 'Mingguan' },
            { value: 'monthly', label: 'Bulanan' },
            { value: 'quarterly', label: 'Triwulan' },
            { value: 'yearly', label: 'Tahunan' },
          ]}
          ariaLabel="Frekuensi"
        />
      </label>
      <label>
        <span class="block font-medium mb-1">Tgl/Hari</span>
        <input
          type="number"
          min="1"
          max="31"
          class="w-full rounded-md border border-border-default px-2 py-1.5"
          bind:value={form.day}
        />
      </label>
      <label>
        <span class="block font-medium mb-1">Mulai <span class="text-danger">*</span></span>
        <DateInput value={form.start_date} onChange={(iso) => (form.start_date = iso)} />
      </label>
      <label>
        <span class="block font-medium mb-1">Selesai (opsional)</span>
        <DateInput
          value={form.end_date ?? ''}
          clearable
          onChange={(iso) => (form.end_date = iso || null)}
        />
      </label>
      <label class="col-span-2 flex items-center gap-2">
        <Checkbox bind:checked={form.auto_post} disabled={!can('journal.post')} />
        <span>Auto-post setelah jalankan</span>
      </label>
      {#if canSaveSchedule && !can('journal.post')}
        <p class="col-span-2 -mt-2 text-xs text-text-muted" data-testid="recurring-auto-post-hint">
          Pilihan auto-post memerlukan izin menyetujui dan menyimpan jurnal.
        </p>
      {/if}
    </fieldset>

    {#snippet footer()}
      <div class="flex w-full flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap gap-2">
          {#if editing}
            {#if editing.status === 'active' && can('recurring.update')}
              <button
                type="button"
                class="rounded-md border border-warning/40 bg-warning-light px-3 py-2 text-sm font-semibold text-warning hover:bg-warning hover:text-white"
                onclick={() => pause(editing!)}
              >
                Pause
              </button>
            {:else if editing.status === 'paused' && can('recurring.update')}
              <button
                type="button"
                class="rounded-md border border-paid/40 bg-paid-light px-3 py-2 text-sm font-semibold text-paid hover:bg-paid hover:text-white aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                onclick={() => withPostPermission(editing!.auto_post, () => resume(editing!))}
                aria-disabled={lacksPostPermission(editing.auto_post)}
              >
                Resume
              </button>
            {/if}
            {#if can('recurring.run')}
              <button
                type="button"
                class="rounded-md border border-primary/40 bg-primary-light px-3 py-2 text-sm font-semibold text-primary hover:bg-primary hover:text-white aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                onclick={() => withPostPermission(editing!.auto_post, () => run(editing!))}
                aria-disabled={lacksPostPermission(editing.auto_post)}
              >
                Run Sekarang
              </button>
            {/if}
            {#if can('recurring.delete')}
              <button
                type="button"
                class="rounded-md border border-danger/40 bg-danger-light px-3 py-2 text-sm font-semibold text-danger hover:bg-danger hover:text-white"
                onclick={() => destroy(editing!)}
              >
                Hapus
              </button>
            {/if}
          {/if}
        </div>
        <div class="flex gap-2">
          <button
            type="button"
            class="text-sm text-text-muted hover:text-text-default"
            onclick={closeForm}>{canSaveSchedule ? 'Batal' : 'Tutup'}</button
          >
          {#if canSaveSchedule}
            <button
              type="button"
              class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-active disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
              onclick={() => withPostPermission(form.auto_post, save)}
              disabled={saving}
              aria-disabled={lacksPostPermission(form.auto_post)}
            >
              {saving ? 'Menyimpan…' : 'Simpan'}
            </button>
          {/if}
        </div>
      </div>
    {/snippet}
  </Dialog>
{/if}
