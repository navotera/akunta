<script lang="ts">
  import { Collapsible } from 'bits-ui';
  import Select from '$lib/components/ui/Select.svelte';
  import Checkbox from '$lib/components/ui/Checkbox.svelte';
  import { onDestroy, onMount, tick } from 'svelte';
  import { goto, replaceState } from '$app/navigation';
  import { page } from '$app/stores';
  import { TableHandler } from '@vincjo/datatables/server';
  import { auth } from '$lib/stores/auth.svelte.js';
  import { journalAttachmentView } from '$lib/stores/journal-attachment-view.svelte.js';
  import { tenant } from '$lib/stores/tenant.svelte.js';
  import { isFiscalInspector } from '$lib/stores/permissions.svelte.js';
  import { can, activeRoles, canManagePermissions } from '$lib/stores/permissions.svelte.js';
  import {
    journalApi,
    type JournalSummary,
    type JournalSelection,
    type AccountDeletionContext,
    type AccountReplacementPreview,
  } from '$lib/api/journal.js';
  import { accountApi, type AccountOption } from '$lib/api/account.js';
  import { attachmentApi, type Attachment } from '$lib/api/attachment.js';
  import { periodApi, type Period } from '$lib/api/period.js';
  import Combobox, { type ComboOption } from '$lib/components/ui/Combobox.svelte';
  import AccountCombobox from '$lib/components/ui/AccountCombobox.svelte';
  import AttachmentPreview from '$lib/components/journal/AttachmentPreview.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import { formatRupiah } from '@akunta/ui';
  import { formatDate } from '$lib/utils/date.js';
  import {
    notifyPermissionDenied,
    permissionDeniedMessage,
  } from '$lib/utils/permission-feedback.js';
  import { confirmDialog } from '$lib/stores/dialogs.svelte.js';
  import DateInput from '$lib/components/ui/DateInput.svelte';

  const table = new TableHandler<JournalSummary>([], { rowsPerPage: 50 });
  const sort = $derived(table.getState().sort);
  const headers = [
    { field: 'number', label: 'Kode Jurnal' },
    { field: 'reference', label: 'No. Bukti' },
    { field: 'journal_mode', label: 'Mode' },
    { field: 'date', label: 'Tanggal' },
    { field: 'memo', label: 'Keterangan' },
    { field: 'total', label: 'Total' },
    { field: 'status', label: 'Status' },
  ] as const;
  const sortableHeaders = headers.map((header) => ({
    ...header,
    builder: table.createSort(header.field),
  }));
  let loading = $state(true);
  // While sorting, the current rows stay on screen until the new order arrives.
  let sorting = $state(false);
  let loadRequest = 0;
  let total = $state(0);
  let statusCounts = $state<Record<JournalStatusTab, number>>({
    draft: 0,
    submitted: 0,
    posted: 0,
    rejected: 0,
    reversed: 0,
  });
  let lastPage = $state(1);
  let highlightJournalId = $state<string | null>(null);
  let tableScrollElement = $state<HTMLDivElement>();
  let highlightBounds = $state<{ top: number; height: number; width: number } | null>(null);
  let horizontalScroll = 0;
  let scrollToHighlight = false;
  let highlightTimer: ReturnType<typeof setTimeout> | null = null;
  onDestroy(() => {
    if (highlightTimer) clearTimeout(highlightTimer);
  });
  let accountDeletion = $state<AccountDeletionContext | null>(null);
  const deletionAccountId = $derived($page.url.searchParams.get('delete_account_id'));
  let periodStatus = $state<'active' | 'inactive'>('active');
  let trashedCount = $state(0);
  let restoringId = $state<string | null>(null);
  let error = $state<string | null>(null);
  let previewAttachment = $state<Attachment | null>(null);
  let previewAttachments = $state<Attachment[]>([]);
  let previewJournalId = $state<string | null>(null);
  let previewError = $state<string | null>(null);
  let periods = $state<Period[]>([]);
  let accounts = $state<AccountOption[]>([]);
  let filtersOpen = $state(false);
  let isInspector = $derived(isFiscalInspector());
  let selectedJournals = $state<JournalSelection[]>([]);
  let selectingAll = $state(false);
  let allMatchingSelected = $state(false);
  let selectionSkipped = $state(0);
  let selectionError = $state<string | null>(null);
  let selectionRequest = 0;
  let batchOpen = $state(false);
  let replacementAccountId = $state('');
  let batchPreview = $state<AccountReplacementPreview | null>(null);
  let batchBusy = $state(false);
  let batchError = $state<string | null>(null);
  let batchMessage = $state<string | null>(null);
  let approvalSelection = $state<JournalSelection[]>([]);
  let approvalSelecting = $state(false);
  let approvalAllMatching = $state(false);
  let approvalSkipped = $state(0);
  let approvalBusy = $state(false);
  let approvalError = $state<string | null>(null);
  let approvalMessage = $state<string | null>(null);
  let approvalRequest = 0;
  const approvalIds = $derived(new Set(approvalSelection.map((journal) => journal.id)));
  const approvalPage = $derived(
    table.rows.filter(
      (journal) =>
        journal.status === 'submitted' &&
        !journal.deleted_at &&
        periods.some((period) => period.id === journal.period_id && period.status === 'open'),
    ),
  );
  const approvalPageSelected = $derived(
    approvalPage.length > 0 && approvalPage.every((journal) => approvalIds.has(journal.id)),
  );
  const selectedIds = $derived(new Set(selectedJournals.map((journal) => journal.id)));
  const isSupervisor = $derived(
    canManagePermissions() ||
      activeRoles().some((role) =>
        ['admin', 'super_admin', 'supervisor'].includes(role.toLowerCase()),
      ),
  );
  const canBatchReplace = $derived(
    Boolean(
      deletionAccountId &&
      accountDeletion &&
      can('journal.update') &&
      can('account.read') &&
      !isInspector,
    ),
  );
  const selectablePage = $derived(table.rows.filter((journal) => !batchSelectionReason(journal)));
  const unavailableOnPage = $derived(table.rows.length - selectablePage.length);
  const allPageSelected = $derived(
    selectablePage.length > 0 && selectablePage.every((journal) => selectedIds.has(journal.id)),
  );
  const selectedModes = $derived([
    ...new Set(selectedJournals.map((journal) => journal.journal_mode)),
  ]);
  const replacementAccounts = $derived(
    accounts.filter(
      (account) =>
        account.id !== deletionAccountId &&
        account.is_active &&
        account.is_postable &&
        selectedModes.every(
          (mode) =>
            account.availability === 'both' ||
            account.availability === (mode === 'fiscal' ? 'fiskal' : 'intern'),
        ),
    ),
  );
  type JournalFilters = {
    period_id: string;
    account_id: string;
    type: string;
    date_from: string;
    date_to: string;
    search: string;
  };
  const emptyFilters = (): JournalFilters => ({
    period_id: '',
    account_id: '',
    type: '',
    date_from: '',
    date_to: '',
    search: '',
  });
  type JournalListContext = {
    status: JournalListTab;
    journalMode: 'internal' | 'fiscal' | 'all';
    periodStatus: 'active' | 'inactive';
    filters: JournalFilters;
    page: number;
    perPage: number;
    sort?: typeof sort;
    scrollLeft: number;
    lastOpenedId: string | null;
  };
  function contextKey(): string {
    return `akunta.journal-list.${auth.user?.id ?? 'anonymous'}.${tenant.id ?? 'unknown'}`;
  }

  function saveListContext(): void {
    const context: JournalListContext = {
      status: statusTab,
      journalMode,
      periodStatus,
      filters: { ...appliedFilters },
      page: table.currentPage,
      perPage: table.rowsPerPage,
      sort,
      scrollLeft: horizontalScroll,
      lastOpenedId: highlightJournalId,
    };
    sessionStorage.setItem(contextKey(), JSON.stringify(context));
  }

  function readListContext(): JournalListContext | null {
    try {
      const stored = sessionStorage.getItem(contextKey());
      return stored ? (JSON.parse(stored) as JournalListContext) : null;
    } catch {
      return null;
    }
  }
  let appliedFilters = $state<JournalFilters>(emptyFilters());
  let draftFilters = $state<JournalFilters>(emptyFilters());
  let journalMode = $state<'internal' | 'fiscal' | 'all'>('internal');
  const activeFilterCount = $derived(Object.values(appliedFilters).filter(Boolean).length);
  const periodOptions = $derived<ComboOption[]>(
    periods.map((period) => ({
      id: period.id,
      label: period.name,
      sublabel: `${period.start_date} – ${period.end_date}`,
      trailing: period.journals_count === undefined ? null : `(${period.journals_count})`,
    })),
  );
  type JournalStatusTab = 'draft' | 'submitted' | 'posted' | 'rejected' | 'reversed';
  type JournalListTab = JournalStatusTab | 'trashed' | 'all';
  let statusTab = $state<JournalListTab>('draft');
  const canApproveBatch = $derived(
    !deletionAccountId &&
      !isInspector &&
      can('journal.read') &&
      can('journal.review') &&
      can('journal.post') &&
      statusTab === 'submitted',
  );
  const statusTabs = $derived<{ value: JournalListTab; label: string }[]>([
    ...(deletionAccountId ? [{ value: 'all' as const, label: 'Semua status' }] : []),
    { value: 'draft', label: 'Diajukan' },
    { value: 'submitted', label: 'Di review' },
    { value: 'rejected', label: 'Perlu Revisi' },
    { value: 'posted', label: 'Tersimpan' },
    ...(deletionAccountId ? [{ value: 'reversed' as const, label: 'Dibalik' }] : []),
    { value: 'trashed', label: 'Terhapus' },
  ]);
  const filteredJournalCount = $derived(
    Object.values(statusCounts).reduce((sum, count) => sum + count, 0) + trashedCount,
  );
  function listParams() {
    return {
      journal_mode: journalMode === 'all' ? undefined : journalMode,
      status: statusTab === 'all' ? undefined : statusTab,
      deletion_account_id: deletionAccountId || undefined,
      period_status: deletionAccountId ? periodStatus : undefined,
      period_id: appliedFilters.period_id || undefined,
      account_id: appliedFilters.account_id || undefined,
      type: appliedFilters.type || undefined,
      date_from: appliedFilters.date_from || undefined,
      date_to: appliedFilters.date_to || undefined,
      search: appliedFilters.search || undefined,
    };
  }

  function clearSelection() {
    selectionRequest += 1;
    selectingAll = false;
    selectedJournals = [];
    allMatchingSelected = false;
    selectionSkipped = 0;
    selectionError = null;
  }

  function clearApprovalSelection() {
    approvalRequest += 1;
    approvalSelection = [];
    approvalAllMatching = false;
    approvalSkipped = 0;
    approvalError = null;
    approvalSelecting = false;
  }

  function selectApproval(journal: JournalSelection, checked: boolean) {
    if (approvalSelecting || approvalBusy) return;
    approvalAllMatching = false;
    approvalSkipped = 0;
    approvalMessage = null;
    if (
      checked &&
      approvalPage.some((item) => item.id === journal.id) &&
      !approvalIds.has(journal.id)
    )
      approvalSelection = [...approvalSelection, journal];
    if (!checked) approvalSelection = approvalSelection.filter((item) => item.id !== journal.id);
  }

  async function selectAllForApproval() {
    if (!canApproveBatch || approvalSelecting || approvalBusy || loading) return;
    const requestId = ++approvalRequest;
    approvalSelecting = true;
    approvalError = null;
    approvalMessage = null;
    try {
      const result = await journalApi.selectForApproval(listParams());
      if (requestId !== approvalRequest) return;
      approvalSelection = result.data;
      approvalSkipped = result.meta.skipped_count;
      approvalAllMatching = true;
    } catch (error) {
      if (requestId === approvalRequest)
        approvalError = error instanceof Error ? error.message : String(error);
    } finally {
      if (requestId === approvalRequest) approvalSelecting = false;
    }
  }

  async function approveSelected() {
    if (!canApproveBatch || approvalBusy || approvalSelection.length === 0) return;
    const ids = approvalSelection.map((journal) => journal.id);
    if (
      !(await confirmDialog({
        title: 'Setujui dan posting jurnal?',
        message: `${ids.length} jurnal yang dipilih akan disetujui dan diposting.`,
        confirmLabel: 'Setujui & Posting',
      }))
    )
      return;
    approvalBusy = true;
    approvalError = null;
    try {
      const result = await journalApi.approveBatch(ids);
      approvalMessage = `${result.approved_count} jurnal berhasil disetujui dan diposting.`;
      await load();
    } catch (error) {
      approvalError = error instanceof Error ? error.message : String(error);
    } finally {
      approvalBusy = false;
    }
  }

  async function load(pageNumber = 1, keepSelection = false, forSort = false) {
    const requestId = ++loadRequest;
    horizontalScroll = tableScrollElement?.scrollLeft ?? horizontalScroll;
    if (!keepSelection) {
      clearSelection();
      clearApprovalSelection();
    }
    loading = true;
    sorting = forSort;
    if (forSort) highlightBounds = null;
    error = null;
    let scrollAfterLoad = false;
    try {
      const res = await journalApi.list({
        ...listParams(),
        per_page: table.rowsPerPage,
        page: pageNumber,
        sort: sort?.field,
        direction: sort?.direction,
      });
      if (requestId !== loadRequest) return;
      table.rows = res.data;
      total = res.meta.total;
      table.currentPage = res.meta.current_page;
      lastPage = res.meta.last_page;
      accountDeletion = res.meta.account_deletion ?? null;
      statusCounts = {
        draft: res.meta.status_counts?.draft ?? 0,
        submitted: res.meta.status_counts?.submitted ?? 0,
        posted: res.meta.status_counts?.posted ?? 0,
        rejected: res.meta.status_counts?.rejected ?? 0,
        reversed: res.meta.status_counts?.reversed ?? 0,
      };
      trashedCount = res.meta.trashed_count ?? 0;
      saveListContext();
      syncListUrl();
      if (scrollToHighlight && table.rows.some((item) => item.id === highlightJournalId)) {
        scrollToHighlight = false;
        scrollAfterLoad = true;
      } else if (scrollToHighlight) {
        scrollToHighlight = false;
        highlightJournalId = null;
        saveListContext();
      }
    } catch (e) {
      if (requestId === loadRequest) error = e instanceof Error ? e.message : String(e);
    } finally {
      if (requestId === loadRequest) {
        loading = false;
        sorting = false;
      }
      await tick();
      if (tableScrollElement) tableScrollElement.scrollLeft = horizontalScroll;
      if (scrollAfterLoad) {
        const row = document.getElementById(`journal-row-${highlightJournalId}`);
        if (row && tableScrollElement) {
          const bounds = row.getBoundingClientRect();
          const containerBounds = tableScrollElement.getBoundingClientRect();
          highlightBounds = {
            top:
              bounds.top -
              containerBounds.top +
              tableScrollElement.scrollTop -
              tableScrollElement.clientTop,
            height: bounds.height,
            width: bounds.width,
          };
          const top = window.scrollY + bounds.top - (window.innerHeight - bounds.height) / 2;
          window.scrollTo(window.scrollX, Math.max(0, top));
        }
        const focusedId = highlightJournalId;
        highlightTimer = setTimeout(() => {
          if (highlightJournalId !== focusedId) return;
          highlightJournalId = null;
          highlightBounds = null;
          saveListContext();
          highlightTimer = null;
        }, 1300);
      }
    }
  }

  async function loadFilterOptions() {
    const mode = journalMode === 'all' ? undefined : journalMode;
    periods = await periodApi.list(undefined, undefined, mode).catch(() => []);
    accounts = await accountApi.list('', undefined, true, mode, false).catch(() => []);
  }

  function applyFilters() {
    appliedFilters = { ...draftFilters };
    filtersOpen = false;
    void load();
  }

  function clearFilters() {
    draftFilters = emptyFilters();
    appliedFilters = emptyFilters();
    if (deletionAccountId) {
      draftFilters.account_id = deletionAccountId;
      appliedFilters.account_id = deletionAccountId;
    }
    void load();
  }

  onMount(async () => {
    if (!auth.user) {
      const u = await auth.refresh();
      if (!u) {
        goto('/login', { replaceState: true });
        return;
      }
    }
    journalAttachmentView.hydrate(auth.user?.id ?? null);
    if (isInspector) journalMode = 'fiscal';
    if (deletionAccountId) {
      journalMode = isInspector ? 'fiscal' : 'all';
      periodStatus =
        $page.url.searchParams.get('period_status') === 'inactive' ? 'inactive' : 'active';
      statusTab = 'all';
      appliedFilters.account_id = deletionAccountId;
      draftFilters.account_id = deletionAccountId;
    }
    const params = $page.url.searchParams;
    const storedContext = readListContext();
    if (storedContext && Number.isFinite(storedContext.scrollLeft)) {
      horizontalScroll = Math.max(0, storedContext.scrollLeft);
    }
    const hasListQuery = [
      'delete_account_id',
      'status',
      'journal_mode',
      'page',
      'period_id',
      'account_id',
      'type',
      'date_from',
      'date_to',
      'search',
      'sort',
      'direction',
    ].some((key) => params.has(key));
    if (!hasListQuery && storedContext) {
      if (statusTabs.some((tab) => tab.value === storedContext.status))
        statusTab = storedContext.status;
      if (!isInspector && ['internal', 'fiscal', 'all'].includes(storedContext.journalMode)) {
        journalMode = storedContext.journalMode;
      }
      appliedFilters = { ...emptyFilters(), ...storedContext.filters };
    }
    const requestedPerPage = Number(params.get('per_page') ?? storedContext?.perPage);
    if ([10, 25, 50, 100].includes(requestedPerPage)) table.rowsPerPage = requestedPerPage;
    const requestedSort = hasListQuery ? params.get('sort') : storedContext?.sort?.field;
    const requestedDirection = hasListQuery
      ? params.get('direction')
      : storedContext?.sort?.direction;
    if (requestedDirection === 'asc' || requestedDirection === 'desc') {
      sortableHeaders.find(({ field }) => field === requestedSort)?.builder[requestedDirection]();
    }
    highlightJournalId = params.get('focus_journal') ?? storedContext?.lastOpenedId ?? null;
    scrollToHighlight = Boolean(highlightJournalId);
    const requestedStatus = params.get('status');
    if (!deletionAccountId && statusTabs.some((tab) => tab.value === requestedStatus)) {
      statusTab = requestedStatus as JournalListTab;
    }
    const requestedMode = params.get('journal_mode');
    if (
      !deletionAccountId &&
      !isInspector &&
      ['internal', 'fiscal', 'all'].includes(requestedMode ?? '')
    ) {
      journalMode = requestedMode as typeof journalMode;
    }
    if (hasListQuery)
      for (const key of Object.keys(appliedFilters) as (keyof JournalFilters)[]) {
        if (key === 'account_id' && deletionAccountId) continue;
        appliedFilters[key] = params.get(key) ?? '';
      }
    draftFilters = { ...appliedFilters };
    const requestedPage = Number(params.get('page'));
    const restoredPage = !hasListQuery && storedContext ? storedContext.page : 1;
    await Promise.all([
      load(Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : restoredPage),
      loadFilterOptions(),
    ]);
    if (table.currentPage > lastPage && total > 0) await load(lastPage);
  });

  function statusColor(s: JournalSummary['status']): string {
    return s === 'posted'
      ? 'bg-paid-light text-paid'
      : s === 'rejected'
        ? 'bg-danger-light text-danger'
        : s === 'submitted'
          ? 'bg-warning-light text-warning'
          : s === 'draft'
            ? 'bg-[#f1df9a] text-[#b38c00]'
            : 'bg-info-light text-info';
  }

  function statusLabel(s: JournalSummary['status']): string {
    return statusTabs.find((tab) => tab.value === s)?.label ?? s;
  }

  async function restoreJournal(journal: JournalSummary) {
    restoringId = journal.id;
    error = null;
    try {
      await journalApi.restore(journal.id);
      await load();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      restoringId = null;
    }
  }

  function listSearchParams(): URLSearchParams {
    const params = new URLSearchParams();
    if (deletionAccountId) {
      params.set('delete_account_id', deletionAccountId);
      if (periodStatus === 'inactive') params.set('period_status', periodStatus);
    }
    params.set('status', statusTab);
    params.set('journal_mode', journalMode);
    for (const [key, value] of Object.entries(appliedFilters)) {
      if (value) params.set(key, value);
    }
    if (table.currentPage > 1) params.set('page', String(table.currentPage));
    if (table.rowsPerPage !== 50) params.set('per_page', String(table.rowsPerPage));
    if (sort?.field && sort.direction) {
      params.set('sort', sort.field);
      params.set('direction', sort.direction);
    }
    return params;
  }

  function syncListUrl(): void {
    const target = `/journals?${listSearchParams().toString()}`;
    if (`${window.location.pathname}${window.location.search}` === target) return;
    // Keep the mounted list and SvelteKit history state while its filters and
    // page become the browser's Back destination.
    replaceState(target, $page.state);
  }

  function journalUrl(id: string): string {
    const params = listSearchParams();
    params.set('focus_journal', id);
    return `/journals/${id}?${params.toString()}`;
  }

  function rememberOpenedJournal(id: string): void {
    if (highlightTimer) clearTimeout(highlightTimer);
    horizontalScroll = tableScrollElement?.scrollLeft ?? horizontalScroll;
    highlightJournalId = id;
    saveListContext();
  }

  async function previewJournalAttachment(journalId: string): Promise<void> {
    if (!can('attachment.read')) {
      notifyPermissionDenied(permissionDeniedMessage('melihat lampiran jurnal'));
      return;
    }
    if (previewJournalId) return;
    previewJournalId = journalId;
    previewError = null;
    try {
      const attachments = await attachmentApi.listFor('App\\Models\\Journal', journalId);
      const attachment =
        attachments.find((item) => item.mime_type?.startsWith('image/')) ?? attachments[0];
      if (!attachment) throw new Error('Lampiran tidak ditemukan.');
      previewAttachments = attachments;
      previewAttachment = attachment;
    } catch (caught) {
      previewError = caught instanceof Error ? caught.message : 'Lampiran gagal dibuka.';
    } finally {
      previewJournalId = null;
    }
  }

  function batchSelectionReason(journal: JournalSummary): string {
    if (!canBatchReplace) return 'Anda tidak memiliki izin penggantian akun jurnal.';
    if (journal.deleted_at) return 'Pulihkan jurnal dari Trashed terlebih dahulu.';
    if (journal.status === 'reversed') return 'Jurnal Dibalik tidak dapat diubah.';
    const period = periods.find((period) => period.id === journal.period_id);
    if (!period) return 'Informasi periode belum tersedia. Muat ulang daftar jurnal.';
    if (period.status !== 'open')
      return period.status === 'closed'
        ? `Periode ${period.name} sudah ditutup.`
        : `Periode ${period.name} nonaktif. Aktifkan kembali sebelum mengubah jurnal.`;
    if (journal.status === 'posted' && !isSupervisor)
      return 'Jurnal Tersimpan memerlukan Supervisor/admin.';
    if (journal.status === 'submitted' && !can('journal.review'))
      return 'Jurnal Di review memerlukan izin review dan edit.';
    return '';
  }

  function selectJournal(journal: JournalSummary, checked: boolean) {
    if (selectingAll) return;
    batchMessage = null;
    allMatchingSelected = false;
    selectionSkipped = 0;
    selectionError = null;
    if (!checked) {
      selectedJournals = selectedJournals.filter((item) => item.id !== journal.id);
    } else if (!selectedIds.has(journal.id) && !batchSelectionReason(journal)) {
      selectedJournals = [...selectedJournals, journal];
    }
  }

  function batchDisabledReason(journal: JournalSummary): string {
    return batchSelectionReason(journal);
  }

  async function selectAllMatching() {
    if (!canBatchReplace || selectingAll || loading) return;
    const requestId = ++selectionRequest;
    const params = listParams();
    selectingAll = true;
    selectionError = null;
    batchMessage = null;
    try {
      // Reuse the scoped list API; submit the exact IDs reviewed by the user.
      // Never expand the selection to newly matching journals during save.
      const selection = await journalApi.selectForAccountReplacement(params);
      if (requestId !== selectionRequest) return;
      selectedJournals = selection.data;
      selectionSkipped = selection.meta.skipped_count;
      allMatchingSelected = true;
    } catch (error) {
      if (requestId === selectionRequest)
        selectionError = error instanceof Error ? error.message : String(error);
    } finally {
      if (requestId === selectionRequest) selectingAll = false;
    }
  }

  function selectPage(checked: boolean) {
    for (const journal of selectablePage) selectJournal(journal, checked);
  }

  function openBatchDialog() {
    if (!canBatchReplace || selectingAll || selectedJournals.length === 0) return;
    replacementAccountId = '';
    batchPreview = null;
    batchError = null;
    batchOpen = true;
  }

  function batchInput() {
    return {
      source_account_id: deletionAccountId!,
      replacement_account_id: replacementAccountId,
      journal_ids: selectedJournals.map((journal) => journal.id),
    };
  }

  async function previewBatch() {
    if (batchBusy || !replacementAccountId) return;
    batchBusy = true;
    batchError = null;
    batchPreview = null;
    try {
      batchPreview = await journalApi.previewAccountReplacement(batchInput());
    } catch (error) {
      batchError = error instanceof Error ? error.message : String(error);
    } finally {
      batchBusy = false;
    }
  }

  async function saveBatch() {
    if (batchBusy || !batchPreview) return;
    batchBusy = true;
    batchError = null;
    try {
      const result = await journalApi.replaceAccountsBatch({
        ...batchInput(),
        preview_token: batchPreview.preview_token,
      });
      batchMessage = `${result.entries_count} baris pada ${result.journal_count} jurnal berhasil diganti ke akun ${result.replacement_account.code} — ${result.replacement_account.name}. Perubahan tercatat di audit trail.`;
      batchOpen = false;
      batchPreview = null;
      await load();
    } catch (error) {
      batchError = error instanceof Error ? error.message : String(error);
      batchPreview = null;
    } finally {
      batchBusy = false;
    }
  }
</script>

<div class="px-6 py-6">
  <Collapsible.Root bind:open={filtersOpen} class="contents">
    <header class="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 class="text-2xl font-bold">Jurnal</h1>
        <p class="mt-1 text-sm text-text-muted">{total} jurnal terdaftar</p>
      </div>
      <div class="flex flex-wrap items-center gap-2 sm:gap-3">
        {#if !isInspector}
          <div
            class="inline-flex items-center gap-1 rounded-full border border-border-default bg-card-bg p-1 text-sm shadow-xs"
            role="group"
            aria-label="Mode jurnal"
          >
            {#if !isInspector}
              <button
                type="button"
                class="rounded-full px-3 py-1 font-medium {journalMode === 'all'
                  ? 'bg-primary text-white'
                  : 'text-text-muted'}"
                onclick={() => {
                  journalMode = 'all';
                  void loadFilterOptions();
                  void load();
                }}>Semua buku</button
              >
            {/if}
            <button
              type="button"
              class="rounded-full px-3 py-1 font-medium {journalMode === 'internal'
                ? 'bg-[#22c55e] text-white'
                : 'text-text-muted'}"
              onclick={() => {
                journalMode = 'internal';
                void loadFilterOptions();
                void load();
              }}>Intern</button
            >
            <button
              type="button"
              class="rounded-full px-3 py-1 font-medium {journalMode === 'fiscal'
                ? 'bg-[#facc15] text-[#5a4300]'
                : 'text-text-muted'}"
              onclick={() => {
                journalMode = 'fiscal';
                void loadFilterOptions();
                void load();
              }}>Fiskal</button
            >
          </div>
          {#if can('journal.create')}
            <a
              href="/journals/new"
              class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-active"
              data-testid="create-journal">+ Buat Jurnal</a
            >
          {/if}
        {/if}
        <Collapsible.Trigger
          class="relative inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-semibold shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary {filtersOpen ||
          activeFilterCount > 0
            ? 'border-primary/40 bg-primary-light text-primary'
            : 'border-border-default bg-card-bg text-text-default hover:bg-page-bg'}"
          aria-label={activeFilterCount > 0
            ? `Filter, ${activeFilterCount} aktif`
            : 'Filter jurnal'}
          onclick={() => (draftFilters = { ...appliedFilters })}
          data-testid="journal-filter-button"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="none"
            class="h-4 w-4"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M3 4.5h14l-5.5 6v4.2l-3 1.3v-5.5L3 4.5Z" />
          </svg>
          Filter
          {#if activeFilterCount > 0}
            <span
              class="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-card-bg bg-danger"
              aria-hidden="true"
              data-testid="journal-filter-active-dot"
            ></span>
          {/if}
        </Collapsible.Trigger>
      </div>
    </header>

    {#if deletionAccountId && accountDeletion}
      <div
        class="mb-4 rounded-lg border border-border-default bg-page-bg p-4 text-sm text-text-default"
        role="status"
        data-testid="account-deletion-guidance"
      >
        <p class="font-semibold">
          Penghapusan akun {accountDeletion.account.code} — {accountDeletion.account.name}
        </p>
        {#if accountDeletion.journal_count > 0}
          <p class="mt-1">
            Terdapat {accountDeletion.journal_count} jurnal yang menggunakan akun ini. Ganti akun pada
            jurnal di periode aktif, satu per satu atau sekaligus. Soft delete hanya tersedia setelah
            seluruh referensi yang tersisa berada pada periode nonaktif atau ditutup.
          </p>
          {#if accountDeletion.unresolved_period_count > 0}
            <p class="mt-2 text-xs text-danger">
              Periode untuk {accountDeletion.unresolved_period_count} jurnal belum dapat diverifikasi.
              Periksa datanya sebelum menghapus akun.
            </p>
          {/if}
          <p class="mt-2 text-xs text-text-muted">
            {accountDeletion.fiscal_only
              ? 'Jumlah hanya mencakup buku Fiskal sesuai hak akses Anda.'
              : 'Jumlah mencakup buku Intern dan Fiskal serta seluruh status jurnal.'} Gunakan tab status
            dan halaman berikutnya untuk meninjau seluruh jurnal. Perubahan jurnal tetap mengikuti izin
            pengguna dan aturan periode. Periode nonaktif atau ditutup harus diaktifkan kembali sebelum
            edit.
          </p>
          {#if accountDeletion.trashed_count > 0}
            <p class="mt-2 text-xs text-text-muted">
              Termasuk {accountDeletion.trashed_count} jurnal di Trashed. Pulihkan jurnal tersebut sebagai
              draft sebelum mengganti akunnya; memindahkan jurnal ke Trashed belum menghapus referensi
              akun.
            </p>
          {/if}
        {:else}
          <p class="mt-1">
            Tidak ada lagi jurnal{accountDeletion.fiscal_only ? ' Fiskal' : ''} yang menggunakan akun
            ini. Kembali ke Bagan Akun untuk melakukan soft delete. Riwayat jurnal dan laporan tetap tersimpan.
          </p>
        {/if}
        {#if accountDeletion.other_blockers.length > 0}
          <p class="mt-2 text-xs text-text-muted">
            Referensi lain yang tetap tersimpan: {accountDeletion.other_blockers
              .map((blocker) => `${blocker.count} ${blocker.label}`)
              .join(', ')}.
          </p>
        {/if}
        {#if accountDeletion.is_system}<p class="mt-2 text-xs text-text-muted">
            Akun wajib sistem tidak dapat dihapus.
          </p>{/if}
        <a
          href={`/akun?review_account_id=${encodeURIComponent(accountDeletion.account.id)}`}
          class="mt-3 inline-flex rounded-md border border-border-default bg-card-bg px-3 py-2 font-semibold text-primary hover:bg-primary-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >Kembali ke Bagan Akun</a
        >
      </div>
    {/if}

    {#if deletionAccountId && accountDeletion}
      <nav
        aria-label="Kategori periode jurnal"
        class="mb-4 flex gap-1 overflow-x-auto rounded-lg border border-border-default bg-card-bg p-1"
      >
        {#each [{ value: 'active' as const, label: 'Periode aktif', count: accountDeletion.active_period_count }, { value: 'inactive' as const, label: 'Periode tidak aktif', count: accountDeletion.inactive_period_count + accountDeletion.unresolved_period_count }] as tab}
          <button
            type="button"
            class="whitespace-nowrap rounded-md px-4 py-2 text-sm font-semibold {periodStatus ===
            tab.value
              ? 'bg-primary-light text-primary'
              : 'text-text-muted hover:text-primary'}"
            aria-current={periodStatus === tab.value ? 'page' : undefined}
            onclick={async () => {
              periodStatus = tab.value;
              appliedFilters.period_id = '';
              draftFilters.period_id = '';
              statusTab = 'all';
              await goto(
                `/journals?delete_account_id=${encodeURIComponent(deletionAccountId!)}&period_status=${periodStatus}`,
                { replaceState: true, noScroll: true, keepFocus: true },
              );
              await load();
            }}>{tab.label} <span class="ml-1 text-xs">({tab.count})</span></button
          >
        {/each}
      </nav>
      {#if periodStatus === 'inactive'}
        <p class="mb-4 text-sm text-text-muted">
          Termasuk periode yang ditutup. Jurnal hanya dapat diubah setelah periodenya diaktifkan
          kembali. Referensi ini dapat dipertahankan melalui soft delete akun jika tidak ada
          referensi periode aktif.
        </p>
      {/if}
    {/if}

    <nav
      class="mb-4 flex gap-1 overflow-x-auto rounded-lg border border-border-default bg-card-bg p-1"
    >
      {#each statusTabs as tab}
        <button
          type="button"
          class="whitespace-nowrap rounded-md px-4 py-2 text-sm font-semibold {tab.value ===
          'trashed'
            ? 'ml-auto'
            : ''} {statusTab === tab.value ? 'text-primary' : 'text-text-muted hover:text-primary'}"
          aria-current={statusTab === tab.value ? 'page' : undefined}
          onclick={() => {
            statusTab = tab.value;
            void load();
          }}
        >
          {tab.label}
          {#if (tab.value === 'all' ? filteredJournalCount : tab.value === 'trashed' ? trashedCount : statusCounts[tab.value]) > 0}
            <span
              class="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-border-soft bg-page-bg px-1.5 text-[11px] font-semibold leading-none text-text-muted"
              >{tab.value === 'all'
                ? filteredJournalCount
                : tab.value === 'trashed'
                  ? trashedCount
                  : statusCounts[tab.value]}</span
            >
          {/if}
        </button>
      {/each}
    </nav>

    {#if canApproveBatch}
      <div
        class="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-border-default bg-card-bg p-3 text-sm"
        data-testid="bulk-approval-toolbar"
      >
        <div>
          <p class="font-semibold" aria-live="polite">
            {#if approvalSelecting}Memeriksa jurnal lintas halaman…
            {:else if approvalAllMatching}Semua {approvalSelection.length} jurnal yang dapat disetujui
              dipilih.
            {:else}{approvalSelection.length} jurnal dipilih untuk approval.{/if}
          </p>
          <p class="mt-1 text-xs text-text-muted">
            Pilihan mengikuti buku dan filter saat ini. Hanya jurnal Di review pada periode terbuka
            yang dapat disetujui.
          </p>
          {#if approvalAllMatching && approvalSkipped > 0}
            <p class="mt-1 text-xs text-text-muted">
              {approvalSkipped} jurnal dilewati karena tidak memenuhi syarat.
            </p>
          {/if}
          <div class="mt-2 flex gap-4">
            <button
              type="button"
              class="font-semibold text-primary hover:underline disabled:opacity-50"
              disabled={loading || approvalSelecting || approvalBusy || total === 0}
              onclick={selectAllForApproval}
              data-testid="bulk-approval-select-all">Pilih semua yang dapat disetujui</button
            >
            {#if approvalSelection.length > 0}
              <button
                type="button"
                class="text-text-muted hover:underline"
                disabled={approvalBusy}
                onclick={clearApprovalSelection}>Batalkan pilihan</button
              >
            {/if}
          </div>
        </div>
        <button
          type="button"
          class="rounded-md bg-primary px-3 py-2 font-semibold text-white disabled:opacity-50"
          disabled={approvalSelection.length === 0 || approvalSelecting || approvalBusy || loading}
          onclick={approveSelected}
          data-testid="bulk-approval-submit"
        >
          {approvalBusy ? 'Memproses…' : `Setujui dan Posting (${approvalSelection.length})`}
        </button>
      </div>
    {/if}
    {#if approvalError}<p
        class="mb-4 rounded-md border border-danger/30 bg-danger-light p-3 text-sm text-danger"
        role="alert"
        data-testid="bulk-approval-error"
      >
        {approvalError}
      </p>{/if}
    {#if approvalMessage}<p
        class="mb-4 rounded-md border border-border-default bg-page-bg p-3 text-sm"
        role="status"
        data-testid="bulk-approval-result"
      >
        {approvalMessage}
      </p>{/if}

    {#if canBatchReplace && accountDeletion && accountDeletion.journal_count > 0}
      <div
        class="mb-4 flex flex-col items-stretch gap-3 rounded-md border border-border-default bg-card-bg p-3 text-sm sm:flex-row sm:items-center sm:justify-between"
        data-testid="batch-account-toolbar"
      >
        <div class="min-w-0 flex-1" aria-live="polite">
          <p class="font-semibold text-text-default" data-testid="batch-selection-summary">
            {#if selectingAll}Memeriksa jurnal lintas halaman…
            {:else if allMatchingSelected && selectedJournals.length > 0}
              Semua {selectedJournals.length} jurnal yang bisa diedit telah dipilih.
            {:else if allMatchingSelected}Tidak ada jurnal yang bisa diedit pada daftar ini.
            {:else}{selectedJournals.length} jurnal dipilih.{/if}
          </p>
          <p class="mt-1 text-xs text-text-muted">
            Pilihan mengikuti tab dan filter saat ini. Tampilan daftar tetap per halaman.
          </p>
          {#if allMatchingSelected && selectionSkipped > 0}
            <p class="mt-1 text-xs text-text-muted" data-testid="batch-selection-skipped">
              {selectionSkipped} jurnal dilewati karena status, periode, atau hak akses tidak mengizinkan
              edit.
            </p>
          {/if}
          <div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
            {#if !allMatchingSelected}
              <button
                type="button"
                class="text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
                disabled={loading || selectingAll || total === 0}
                onclick={selectAllMatching}
                data-testid="batch-select-all-matching">Pilih semua yang bisa diedit</button
              >
            {/if}
            {#if selectedJournals.length > 0 || selectingAll || allMatchingSelected}
              <button
                type="button"
                class="text-sm text-text-muted underline-offset-4 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                onclick={clearSelection}
                data-testid="batch-clear-selection">Batalkan pilihan</button
              >
            {/if}
          </div>
          {#if !allMatchingSelected && unavailableOnPage > 0}<p
              class="mt-2 text-xs text-text-muted"
              data-testid="batch-unavailable-summary"
            >
              {unavailableOnPage} jurnal di halaman ini tidak dapat dipilih. Alasan tercantum di bawah
              kode setiap jurnal.
            </p>{/if}
        </div>
        <button
          type="button"
          class="rounded-md bg-primary px-3 py-2 font-semibold text-white hover:bg-primary-active disabled:opacity-50"
          disabled={selectedJournals.length === 0 || loading || selectingAll}
          onclick={openBatchDialog}
          data-testid="batch-account-open">Ganti Akun Sekaligus</button
        >
      </div>
    {/if}
    {#if selectionError}
      <p
        class="mb-4 rounded-md border border-danger/30 bg-danger-light p-3 text-sm text-danger"
        role="alert"
        data-testid="batch-selection-error"
      >
        {selectionError} Coba pilih semua kembali.
      </p>
    {/if}
    {#if batchMessage}
      <p
        class="mb-4 rounded-md border border-border-default bg-page-bg p-3 text-sm text-text-default"
        role="status"
        data-testid="batch-account-result"
      >
        {batchMessage}
      </p>
    {/if}

    <Collapsible.Content id="journal-filter-panel">
      {#snippet child({ props, open })}
        {#if open}
          <section
            {...props}
            class="mb-4 rounded-lg border border-border-default bg-card-bg p-4 shadow-xs"
            aria-label="Filter daftar jurnal"
            data-testid="journal-filter-panel"
          >
            <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <label class="block text-xs font-semibold text-text-muted">
                Periode
                <div class="mt-1.5">
                  <Combobox
                    options={periodOptions}
                    value={draftFilters.period_id}
                    onSelect={(id) => (draftFilters.period_id = id)}
                    placeholder="Semua periode"
                    emptyText="Periode tidak ditemukan."
                    testId="journal-filter-period"
                  />
                </div>
              </label>

              <label class="block text-xs font-semibold text-text-muted">
                Akun
                <Select
                  bind:value={draftFilters.account_id}
                  options={[
                    { value: '', label: 'Semua akun' },
                    ...accounts.map((account) => ({
                      value: account.id,
                      label: `${account.code} – ${account.name}`,
                    })),
                  ]}
                  disabled={Boolean(deletionAccountId)}
                  class="mt-1.5 w-full font-normal"
                  ariaLabel="Akun"
                  testId="journal-filter-account"
                />
              </label>

              <label class="block text-xs font-semibold text-text-muted">
                Jenis jurnal
                <Select
                  bind:value={draftFilters.type}
                  options={[
                    { value: '', label: 'Semua jenis' },
                    { value: 'general', label: 'Umum' },
                    { value: 'adjustment', label: 'Penyesuaian' },
                    { value: 'reversing', label: 'Pembalik' },
                    { value: 'closing', label: 'Penutup' },
                    { value: 'opening', label: 'Pembukaan' },
                  ]}
                  class="mt-1.5 w-full font-normal"
                  ariaLabel="Jenis jurnal"
                  testId="journal-filter-type"
                />
              </label>

              <label class="block text-xs font-semibold text-text-muted">
                Tanggal mulai
                <DateInput
                  value={draftFilters.date_from}
                  onChange={(iso) => (draftFilters.date_from = iso)}
                  clearable
                  class="mt-1.5"
                  testId="journal-filter-date-from"
                />
              </label>

              <label class="block text-xs font-semibold text-text-muted">
                Tanggal akhir
                <DateInput
                  value={draftFilters.date_to}
                  onChange={(iso) => (draftFilters.date_to = iso)}
                  clearable
                  class="mt-1.5"
                  testId="journal-filter-date-to"
                />
              </label>

              <label class="block text-xs font-semibold text-text-muted">
                Kata kunci
                <input
                  type="search"
                  bind:value={draftFilters.search}
                  placeholder="Nomor, kode, bukti, atau keterangan"
                  class="mt-1.5 block w-full rounded-md border border-border-default bg-card-bg px-3 py-2 text-sm font-normal text-text-default placeholder:text-text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  data-testid="journal-filter-search"
                />
              </label>
            </div>
            <div class="mt-4 flex flex-wrap justify-end gap-2 border-t border-border-soft pt-3">
              <button
                type="button"
                class="rounded-md px-3 py-2 text-sm font-semibold text-text-muted hover:bg-page-bg hover:text-text-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                onclick={clearFilters}
                data-testid="journal-filter-clear"
              >
                Hapus filter
              </button>
              <button
                type="button"
                class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-active focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                onclick={applyFilters}
                data-testid="journal-filter-apply"
              >
                Terapkan filter
              </button>
            </div>
          </section>
        {/if}
      {/snippet}
    </Collapsible.Content>
  </Collapsible.Root>

  {#if previewError}
    <p class="mb-3 text-sm text-danger" role="alert" data-testid="journal-attachment-preview-error">
      {previewError}
    </p>
  {/if}

  {#if loading && !sorting}
    <div class="text-text-muted">Memuat…</div>
  {:else if error}
    <div class="rounded-md border border-danger bg-danger-light p-3 text-sm text-danger">
      {error}
    </div>
  {:else}
    {#if statusTab === 'trashed'}
      <div
        class="mb-4 rounded-lg border border-warning bg-card-bg px-4 py-3 text-sm text-text-default"
        role="alert"
      >
        Jurnal yang masuk status Trashed akan dihapus per 30 hari
      </div>
    {/if}
    <div
      bind:this={tableScrollElement}
      class="relative overflow-x-auto rounded-lg border border-border-default bg-card-bg shadow-xs transition-opacity {sorting
        ? 'opacity-60 delay-200'
        : ''}"
      aria-busy={sorting}
      data-testid="journal-table-scroll"
    >
      <table class="w-full text-sm">
        <thead class="bg-page-bg text-xs uppercase tracking-wider text-text-muted">
          <tr>
            {#if canBatchReplace || canApproveBatch}
              <th class="w-12 px-3 py-3 text-left"
                ><Checkbox
                  checked={canApproveBatch ? approvalPageSelected : allPageSelected}
                  indeterminate={canApproveBatch
                    ? !approvalPageSelected &&
                      approvalPage.some((journal) => approvalIds.has(journal.id))
                    : !allPageSelected &&
                      selectablePage.some((journal) => selectedIds.has(journal.id))}
                  disabled={canApproveBatch
                    ? approvalPage.length === 0 || approvalSelecting || approvalBusy
                    : selectablePage.length === 0 || selectingAll}
                  onCheckedChange={(checked) =>
                    canApproveBatch
                      ? approvalPage.forEach((journal) => selectApproval(journal, checked))
                      : selectPage(checked)}
                  ariaLabel={canApproveBatch
                    ? 'Pilih jurnal di halaman ini untuk approval'
                    : 'Pilih semua jurnal yang dapat diedit di halaman ini'}
                  testId={canApproveBatch ? 'bulk-approval-select-page' : 'batch-select-page'}
                /></th
              >
            {/if}
            {#each sortableHeaders as { field, label, builder } (field)}
              <th
                class="px-4 py-3 {field === 'total' ? 'text-right' : 'text-left'}"
                aria-sort={builder.direction === 'asc'
                  ? 'ascending'
                  : builder.direction === 'desc'
                    ? 'descending'
                    : 'none'}
              >
                <button
                  type="button"
                  class="relative w-full [text-align:inherit] [text-transform:inherit] tracking-[inherit] hover:text-text-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  onclick={() => {
                    // Ascending, descending, then back to the default order (newest date first).
                    if (builder.direction === 'desc') table['sort'] = {} as never;
                    else builder.set();
                    void load(1, true, true);
                  }}
                >
                  {label}
                  <svg
                    width="10"
                    height="10"
                    viewBox="0 0 10 10"
                    aria-hidden="true"
                    class="absolute top-1/2 -translate-y-1/2 {field === 'total'
                      ? '-right-3'
                      : '-left-3'} {builder.isActive ? 'opacity-100' : 'opacity-30'}"
                  >
                    <path
                      d="M5 1 8 4H2z"
                      fill="currentColor"
                      opacity={builder.direction === 'desc' ? 0.3 : 1}
                    />
                    <path
                      d="M5 9 2 6h6z"
                      fill="currentColor"
                      opacity={builder.direction === 'asc' ? 0.3 : 1}
                    />
                  </svg>
                </button>
              </th>
            {/each}
            <th class="px-4 py-3 text-left">Aksi</th>
          </tr>
        </thead>
        <tbody>
          {#each table.rows as j (j.id)}
            {@const selectionReason = canBatchReplace ? batchDisabledReason(j) : ''}
            <tr
              id={`journal-row-${j.id}`}
              class="border-t border-border-soft hover:bg-page-bg {j.deleted_at
                ? ''
                : 'cursor-pointer'}"
              data-testid={`journal-row-${j.id}`}
              onclick={() => {
                if (j.deleted_at) return;
                rememberOpenedJournal(j.id);
                void goto(journalUrl(j.id));
              }}
            >
              {#if canBatchReplace || canApproveBatch}
                <td class="px-3 py-3">
                  <Checkbox
                    checked={canApproveBatch ? approvalIds.has(j.id) : selectedIds.has(j.id)}
                    disabled={canApproveBatch
                      ? !approvalPage.some((item) => item.id === j.id) ||
                        approvalSelecting ||
                        approvalBusy
                      : Boolean(selectionReason) || selectingAll}
                    title={canApproveBatch
                      ? 'Pilih jurnal untuk approval'
                      : selectionReason || 'Pilih jurnal untuk penggantian akun'}
                    ariaLabel={`Pilih jurnal ${j.number}`}
                    aria-describedby={selectionReason ? `batch-reason-${j.id}` : undefined}
                    onclick={(event) => event.stopPropagation()}
                    onCheckedChange={(checked) =>
                      canApproveBatch ? selectApproval(j, checked) : selectJournal(j, checked)}
                    testId={canApproveBatch
                      ? `bulk-approval-select-${j.id}`
                      : `batch-select-${j.id}`}
                  />
                </td>
              {/if}
              <td class="px-4 py-3 {canBatchReplace ? 'min-w-56' : ''}"
                ><span class="font-mono">{j.number}</span>
                {#if selectionReason}<p
                    id={`batch-reason-${j.id}`}
                    class="mt-1 max-w-64 whitespace-normal text-xs leading-5 text-text-muted"
                    data-testid={`batch-reason-${j.id}`}
                  >
                    Tidak dapat dipilih: {selectionReason}
                  </p>{/if}
              </td>
              <td class="px-4 py-3">{j.reference ?? '—'}</td>
              <td class="px-4 py-3">
                <span
                  class="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold {j.journal_mode ===
                  'fiscal'
                    ? 'bg-[#fff0b8] text-[#8a5a00]'
                    : 'bg-paid-light text-paid'}"
                >
                  {j.journal_mode === 'fiscal' ? 'Fiskal' : 'Intern'}
                </span>
              </td>
              <td class="px-4 py-3">{formatDate(j.date)}</td>
              <td class="px-4 py-3">
                <div class="flex items-center gap-2">
                  <span class="min-w-0">{j.memo ?? '—'}</span>
                  {#if j.attachment_count === 1 && j.attachment_thumbnail_url && journalAttachmentView.value === 'thumbnail'}
                    <button
                      type="button"
                      class="h-7 w-7 shrink-0 overflow-hidden rounded border border-border-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      aria-label={`Lihat lampiran jurnal ${j.number}`}
                      title="Lihat lampiran"
                      disabled={previewJournalId !== null}
                      onclick={(event) => {
                        event.stopPropagation();
                        void previewJournalAttachment(j.id);
                      }}
                      data-testid={`journal-attachment-thumbnail-${j.id}`}
                      ><img
                        src={j.attachment_thumbnail_url}
                        alt=""
                        class="h-full w-full object-cover"
                      /></button
                    >
                  {:else if (j.attachment_count ?? 0) > 0}
                    <button
                      type="button"
                      class="inline-flex shrink-0 items-center gap-1 text-xs text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      title={`${j.attachment_count} lampiran`}
                      aria-label={`Lihat ${j.attachment_count} lampiran jurnal ${j.number}`}
                      disabled={previewJournalId !== null}
                      onclick={(event) => {
                        event.stopPropagation();
                        void previewJournalAttachment(j.id);
                      }}
                      data-testid={`journal-attachment-indicator-${j.id}`}
                    >
                      <svg
                        class="h-4 w-4"
                        viewBox="0 0 20 20"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.7"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                        ><path
                          d="m7 10.5 5.2-5.2a3 3 0 0 1 4.2 4.2L9 16.9a4.5 4.5 0 0 1-6.4-6.4l7.5-7.5"
                        /></svg
                      >
                      {#if (j.attachment_count ?? 0) > 1}{j.attachment_count} Lampiran{/if}
                    </button>
                  {/if}
                </div>
              </td>
              <td class="px-4 py-3 text-right font-mono tabnum">{formatRupiah(j.total)}</td>
              <td class="px-4 py-3">
                <span
                  class="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold {j.deleted_at
                    ? 'bg-danger-light text-danger'
                    : statusColor(j.status)}"
                >
                  {j.deleted_at ? 'Terhapus' : statusLabel(j.status)}
                </span>
              </td>
              <td class="px-4 py-3">
                {#if j.deleted_at && can('journal.delete')}
                  <button
                    type="button"
                    class="rounded-md border border-primary/40 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary-light disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={restoringId === j.id}
                    data-testid="restore-journal-{j.id}"
                    onclick={(event) => {
                      event.stopPropagation();
                      void restoreJournal(j);
                    }}
                  >
                    {restoringId === j.id ? 'Memulihkan…' : 'Restore as Draft'}
                  </button>
                {:else if deletionAccountId && !j.deleted_at}
                  <a
                    href={journalUrl(j.id)}
                    class="font-semibold text-primary hover:underline"
                    onclick={(event) => {
                      event.stopPropagation();
                      rememberOpenedJournal(j.id);
                    }}>Buka jurnal</a
                  >
                {:else}
                  <span class="text-text-muted">—</span>
                {/if}
              </td>
            </tr>
          {:else}
            <tr
              ><td
                colspan={canBatchReplace || canApproveBatch ? 9 : 8}
                class="px-4 py-10 text-center text-text-muted"
                >{statusTab === 'trashed'
                  ? 'Belum ada jurnal di Trashed.'
                  : 'Belum ada jurnal.'}</td
              ></tr
            >
          {/each}
        </tbody>
      </table>
      {#if highlightBounds}
        <div
          class="journalReturnHighlight"
          style:top={`${highlightBounds.top}px`}
          style:height={`${highlightBounds.height}px`}
          style:width={`${highlightBounds.width}px`}
          aria-hidden="true"
          data-testid="journal-return-highlight"
        ></div>
      {/if}
    </div>
    <div class="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
      <label class="flex items-center gap-2 text-text-muted">
        Per Page
        <Select
          value={table.rowsPerPage}
          options={[10, 25, 50, 100].map((size) => ({ value: size, label: String(size) }))}
          size="sm"
          class="w-20"
          ariaLabel="Per Page"
          testId="journal-per-page"
          onValueChange={(size) => {
            table.rowsPerPage = size;
            void load(1);
          }}
        />
      </label>
      {#if lastPage > 1}
        <div class="flex items-center gap-3">
          <span class="text-text-muted"
            >Halaman {table.currentPage} dari {lastPage} · {total} jurnal</span
          >
          <div class="flex gap-2">
            <button
              type="button"
              class="rounded-md border border-border-default px-3 py-2 disabled:opacity-50"
              disabled={table.currentPage <= 1 || loading}
              onclick={() => void load(table.currentPage - 1, true)}>Sebelumnya</button
            >
            <button
              type="button"
              class="rounded-md border border-border-default px-3 py-2 disabled:opacity-50"
              disabled={table.currentPage >= lastPage || loading}
              onclick={() => void load(table.currentPage + 1, true)}>Berikutnya</button
            >
          </div>
        </div>
      {/if}
    </div>
  {/if}

  {#if canBatchReplace && accountDeletion}
    <Dialog
      open={batchOpen}
      title="Ganti Akun Sekaligus"
      closeOnOutsideClick={false}
      description={`Akun sumber: ${accountDeletion.account.code} — ${accountDeletion.account.name}`}
      size="lg"
      dismissible={!batchBusy}
      testId="batch-account-dialog"
      class="max-h-[85vh]"
      onClose={() => (batchOpen = false)}
    >
      {#snippet actions()}
        <button
          type="button"
          class="rounded-md p-2 hover:bg-page-bg disabled:opacity-50"
          disabled={batchBusy}
          onclick={() => (batchOpen = false)}
          aria-label="Tutup penggantian akun"
          ><svg
            class="h-4 w-4"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg
          ></button
        >
      {/snippet}
      <div class="space-y-4">
        <p class="text-sm">
          Semua baris debit/kredit yang memakai akun sumber pada jurnal terpilih akan diganti.
          Nominal, status, dan buku jurnal tetap dipertahankan.
        </p>
        <fieldset disabled={batchBusy}>
          <label class="block text-sm font-semibold"
            >Akun pengganti
            <div class="mt-2">
              <AccountCombobox
                accounts={replacementAccounts}
                value={replacementAccountId}
                onSelect={(id) => {
                  replacementAccountId = id;
                  batchPreview = null;
                  batchError = null;
                }}
                testId="batch-replacement-account"
              />
            </div>
          </label>
          <p class="mt-2 text-xs text-text-muted">
            Pilih akun aktif yang dapat digunakan untuk transaksi dan tersedia pada semua buku
            jurnal terpilih.
          </p>
        </fieldset>
        <div class="rounded-md border border-border-default p-3 text-sm">
          <p class="font-semibold">
            {batchPreview
              ? `${batchPreview.journal_count} jurnal · ${batchPreview.entries_count} baris akan diganti`
              : `${selectedJournals.length} jurnal dipilih`}
          </p>
          <ul class="mt-2 max-h-48 overflow-y-auto divide-y divide-border-soft">
            {#each selectedJournals.slice(0, 20) as journal (journal.id)}<li
                class="flex justify-between gap-3 py-2"
              >
                <span>{journal.number}</span><span class="shrink-0 text-text-muted"
                  >{journal.journal_mode === 'fiscal' ? 'Fiskal' : 'Intern'}</span
                >
              </li>{/each}
          </ul>
          {#if selectedJournals.length > 20}
            <p class="mt-2 text-xs text-text-muted">
              Menampilkan 20 dari {selectedJournals.length} jurnal terpilih. Seluruh pilihan akan diproses
              saat disimpan.
            </p>
          {/if}
        </div>
        {#if batchPreview}<p
            class="rounded-md bg-page-bg p-3 text-sm"
            role="status"
            data-testid="batch-account-preview"
          >
            Ganti akun {batchPreview.source_account.code} — {batchPreview.source_account.name} menjadi
            {batchPreview.replacement_account.code} — {batchPreview.replacement_account.name} pada {batchPreview.journal_count}
            jurnal ({batchPreview.entries_count} baris). Perubahan akan dicatat di audit trail.
          </p>{/if}
        {#if batchError}<p
            class="rounded-md border border-danger/30 bg-danger-light p-3 text-sm text-danger"
            role="alert"
            data-testid="batch-account-error"
          >
            {batchError} Tinjau ulang ringkasan atau muat ulang daftar sebelum melanjutkan.
          </p>{/if}
      </div>
      {#snippet footer()}
        <button
          type="button"
          class="rounded-md border border-border-default px-3 py-2 text-sm font-semibold disabled:opacity-50"
          disabled={batchBusy}
          onclick={() => (batchOpen = false)}>Batal</button
        >
        {#if batchPreview}<button
            type="button"
            class="rounded-md bg-primary px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
            disabled={batchBusy}
            onclick={saveBatch}
            data-testid="batch-account-save"
            >{batchBusy ? 'Menyimpan…' : 'Simpan Penggantian'}</button
          >
        {:else}<button
            type="button"
            class="rounded-md bg-primary px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
            disabled={batchBusy || !replacementAccountId}
            onclick={previewBatch}
            data-testid="batch-account-review"
            >{batchBusy ? 'Menyiapkan…' : 'Tinjau Perubahan'}</button
          >{/if}
      {/snippet}
    </Dialog>
  {/if}
</div>

{#if previewAttachment}
  <AttachmentPreview
    attachment={previewAttachment}
    attachments={previewAttachments}
    onClose={() => {
      previewAttachment = null;
      previewAttachments = [];
    }}
  />
{/if}

<style>
  .journalReturnHighlight {
    position: absolute;
    left: 0;
    pointer-events: none;
    background:
      radial-gradient(
        ellipse 65% 160% at 18% 45%,
        rgba(27, 132, 255, 0.2) 0%,
        rgba(27, 132, 255, 0.08) 48%,
        transparent 80%
      ),
      radial-gradient(ellipse 50% 140% at 72% 60%, rgba(0, 190, 255, 0.14) 0%, transparent 75%);
    animation: journalReturnGlow 1.3s ease-out forwards;
  }

  @keyframes journalReturnGlow {
    0% {
      opacity: 0;
    }
    12%,
    60% {
      opacity: 1;
    }
    100% {
      opacity: 0;
    }
  }
</style>
