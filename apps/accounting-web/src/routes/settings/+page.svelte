<script lang="ts">
  import SortTh from '$lib/components/datatable/SortTh.svelte';
  import TablePager from '$lib/components/datatable/TablePager.svelte';
  import TableSearch from '$lib/components/datatable/TableSearch.svelte';
  import { useDataTable } from '$lib/components/datatable/table.svelte';
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/stores';
  import { ApiError } from '$lib/api/client.js';
  import PermissionManagement from '$lib/components/settings/RoleManagement.svelte';
  import BrandingSettings from '$lib/components/settings/BrandingSettings.svelte';
  import OrganizationCoaTemplates from '$lib/components/settings/OrganizationCoaTemplates.svelte';
  import { onboardingApi, type CoaTemplate } from '$lib/api/onboarding.js';
  import {
    can,
    canManagePermissions,
    isFiscalInspector,
    isPlatformOwner,
  } from '$lib/stores/permissions.svelte.js';
  import {
    ecopaIntegrationApi,
    type EcopaIntegrationStatus,
    type EcopaWebhookEventDefinition,
    type EcopaWebhookLog,
  } from '$lib/api/ecopa-integration.js';
  import {
    roleManagementApi,
    type RoleManagementData,
    type UnassignedUser,
  } from '$lib/api/role-management.js';
  import {
    DEFAULT_DATE_FORMAT,
    formatDate,
    formatDateTime,
    formatRelativeDateTime,
    getDateFormat,
    setDateFormat,
  } from '$lib/utils/date.js';
  import PlatformUsagePanel from '$lib/components/settings/PlatformUsagePanel.svelte';
  import { tenant } from '$lib/stores/tenant.svelte.js';
  import { period } from '$lib/stores/period.svelte.js';
  import { auth } from '$lib/stores/auth.svelte.js';
  import { journalAttachmentView } from '$lib/stores/journal-attachment-view.svelte.js';
  import { workspaceApi, type WorkspaceRecord } from '$lib/api/workspace.js';
  import FormatTokenInput from '$lib/components/ui/FormatTokenInput.svelte';
  import PermissionNotice from '$lib/components/ui/PermissionNotice.svelte';
  import {
    fakeDataApi,
    type FakeDataGroup,
    type FakeDatasetInfo,
    type FakeDatasetResetPreview,
  } from '$lib/api/fake-data.js';
  import {
    getWorkspaceTheme,
    applyWorkspaceTheme,
    workspaceThemes,
  } from '$lib/stores/theme.svelte.js';
  import {
    schedulerApi,
    type SchedulerHealth,
    type SchedulerTaskStatus,
  } from '$lib/api/scheduler.js';

  type SettingSection =
    | 'general'
    | 'appearance'
    | 'workspace'
    | 'number-formats'
    | 'entity-profile'
    | 'notification'
    | 'cron'
    | 'fake-data'
    | 'users'
    | 'permissions'
    | 'integration'
    | 'branding'
    | 'coa-templates';

  const sections: Array<{ id: SettingSection; label: string; description: string; icon: string }> =
    [
      { id: 'general', label: 'General', description: 'Preferensi dasar aplikasi', icon: '⚙' },
      {
        id: 'appearance',
        label: 'Tampilan',
        description: 'Preferensi tampilan pribadi',
        icon: '◐',
      },
      { id: 'notification', label: 'Notification', description: 'Atur pemberitahuan', icon: '♢' },
      { id: 'cron', label: 'Cron & Scheduler', description: 'Status job otomatis', icon: '⚡' },
      { id: 'users', label: 'User & Roles', description: 'Pengguna dan hak akses', icon: '♙' },
      {
        id: 'permissions',
        label: 'Role Management',
        description: 'Role, izin, dan anggota',
        icon: '✓',
      },
      { id: 'integration', label: 'Integration', description: 'Koneksi dengan Ecopa', icon: '↔' },
      { id: 'branding', label: 'Branding', description: 'Nama dan logo aplikasi', icon: 'B' },
      {
        id: 'coa-templates',
        label: 'Template Bagan Akun',
        description: 'Template COA organisasi',
        icon: 'T',
      },
      {
        id: 'fake-data',
        label: 'Fake Data & Pemulihan',
        description: 'Pulihkan data latihan bawaan',
        icon: 'F',
      },
    ];

  sections.splice(1, 0, {
    id: 'workspace',
    label: 'Workspace',
    description: 'Entitas dan ruang kerja',
    icon: 'W',
  });
  sections.splice(2, 0, {
    id: 'entity-profile',
    label: 'Entity Profile',
    description: 'Profil legal dan kontak entitas',
    icon: 'E',
  });
  sections.splice(2, 0, {
    id: 'number-formats',
    label: 'Format Kode',
    description: 'Nomor jurnal dan transaksi',
    icon: '#',
  });

  const DEFAULT_JOURNAL_NUMBER_FORMATS: Record<string, string> = {
    general: 'JU/{tahun}/{bulan}/{numbering}',
    adjustment: 'JP/{tahun}/{bulan}/{numbering}',
    reversing: 'JK/{tahun}/{bulan}/{numbering}',
    closing: 'JP/{tahun}/{bulan}/{numbering}',
  };
  const DEFAULT_JOURNAL_NUMBER_STARTS: Record<string, number> = {
    general: 1,
    adjustment: 1,
    reversing: 1,
    closing: 1,
  };

  let activeSection = $state<SettingSection>('general');
  let ecopaEnabled = $state(true);
  let ecopaIntegration = $state<EcopaIntegrationStatus | null>(null);
  let ecopaIntegrationLoading = $state(false);
  let ecopaWebhookLogs = $state<EcopaWebhookLog[]>([]);
  let ecopaWebhookEvents = $state<EcopaWebhookEventDefinition[]>([
    {
      event: 'app.registration.approved',
      purpose: 'Aktifkan integrasi dan credential SSO Akunta.',
    },
    {
      event: 'app.registration.rejected',
      purpose: 'Catat penolakan registrasi agar wizard dapat diulang.',
    },
    {
      event: 'user.assigned',
      purpose: 'Buat/aktifkan shadow user dengan role Akunta yang masih kosong.',
    },
    { event: 'user.updated', purpose: 'Perbarui nama dan email shadow user lokal.' },
    { event: 'user.revoked', purpose: 'Cabut assignment, sesi, dan token user dari Akunta.' },
    {
      event: 'user.deleted',
      purpose: 'Nonaktifkan user tanpa menghapus histori akuntansi.',
    },
  ]);
  let ecopaWebhookLogsLoading = $state(false);
  let ecopaWebhookLogsError = $state<string | null>(null);
  let ecopaWebhookLogTotal = $state(0);
  let ecopaWebhookRetentionMonths = $state(12);
  let roleManagement = $state<RoleManagementData | null>(null);
  let roleManagementLoading = $state(false);
  let roleManagementSaving = $state<string | null>(null);
  let roleManagementMessage = $state<string | null>(null);
  let userManagementTab = $state<'assigned' | 'available'>('assigned');
  let userAssignmentFormOpen = $state(false);
  let selectedUnassignedUserId = $state('');
  let selectedAssignmentRoleId = $state('');
  let selectedAvailableUser = $derived(
    roleManagement?.unassigned_users.find((user) => user.user_id === selectedUnassignedUserId) ??
      null,
  );
  let dateFormat = $state(DEFAULT_DATE_FORMAT);
  let maxOpenTabs = $state(8);
  let themeColor = $state<string>('blue');
  let savedMessage = $state<string | null>(null);
  let workspaceRecords = $state<WorkspaceRecord[]>([]);
  let workspaceFormOpen = $state(false);
  let editingWorkspace = $state<WorkspaceRecord | null>(null);
  let workspaceName = $state('');
  let workspaceCode = $state('');
  // Optional Chart-of-Accounts template for a NEW workspace (built-in or the organisation's own).
  let coaTemplateKey = $state('');
  let coaTemplateOptions = $state<CoaTemplate[]>([]);
  let workspaceActive = $state(true);
  let workspaceTheme = $state('blue');
  let workspaceLogo = $state<File | null>(null);
  let logoPreviewUrl = $state<string | null>(null);
  let logoPreviewOpen = $state(false);
  let logoSize = $state(96);
  let journalNumberFormats = $state<Record<string, string>>({
    ...DEFAULT_JOURNAL_NUMBER_FORMATS,
  });
  let transactionNumberFormat = $state('TRX/{tahun}/{bulan}/{numbering}');
  let transactionNumberStart = $state(1);
  let journalNumberStarts = $state<Record<string, number>>({
    ...DEFAULT_JOURNAL_NUMBER_STARTS,
  });
  let workspaceSaving = $state(false);
  let workspaceToggling = $state<string | null>(null);
  let workspaceTab = $state<'active' | 'archive'>('active');
  let deletingWorkspace = $state<WorkspaceRecord | null>(null);
  let deleteConfirmation = $state('');
  let workspaceDeleting = $state(false);
  let workspaceRestoring = $state<string | null>(null);
  let purgingWorkspace = $state<WorkspaceRecord | null>(null);
  let purgeConfirmation = $state('');
  let workspacePurging = $state(false);
  let themePickerWorkspaceId = $state<string | null>(null);
  let numberFormatSaving = $state(false);
  let bookkeepingMode = $state<'independent_books' | 'internal_only'>('independent_books');
  let issueReportUrl = $state('');
  let generalSaving = $state(false);
  let workspaceError = $state<string | null>(null);
  let isAdmin = $derived(Boolean(auth.user?.is_admin || auth.user?.is_sso_admin));
  let fakeDataGroups = $state<FakeDataGroup[]>([]);
  let fakeDataMessage = $state<string | null>(null);
  let fakeDataFailed = $state(false);
  let schedulerHealth = $state<SchedulerHealth | null>(null);
  let schedulerLoading = $state(false);
  const schedulerRunsTable = useDataTable(() => schedulerHealth?.recent_runs.slice(0, 10) ?? []);
  const assignedUsersTable = useDataTable(() => roleManagement?.users ?? []);
  const availableUsersTable = useDataTable(() => roleManagement?.unassigned_users ?? []);
  const webhookLogsTable = useDataTable(() => ecopaWebhookLogs);

  let schedulerError = $state<string | null>(null);
  let schedulerCommandCopied = $state(false);
  let schedulerPoll: number | null = null;
  let fakeDataset = $state<FakeDatasetInfo | null>(null);
  let resetPreview = $state<FakeDatasetResetPreview | null>(null);
  let resetPreviewLoading = $state(false);
  let resetConfirmation = $state('');
  let resetBusy = $state(false);
  let resetPreviewEntityId = $state<string | null>(null);
  let resetPreviewExpired = $state(false);
  let fakeDataEntityId = $state<string | null>(null);
  let availableWorkspaceRecords = $derived(
    isAdmin && workspaceRecords.length > 0 ? workspaceRecords : tenant.available,
  );
  let displayedWorkspaces = $derived(
    availableWorkspaceRecords.filter((item) =>
      workspaceTab === 'archive' ? item.archived_at !== null : item.archived_at === null,
    ),
  );
  let activeWorkspaceCount = $derived(
    availableWorkspaceRecords.filter((item) => item.archived_at === null).length,
  );
  let archivedWorkspaceCount = $derived(
    availableWorkspaceRecords.filter((item) => item.archived_at !== null).length,
  );
  let currentWorkspaceIsFake = $derived(
    tenant.available.find((item) => item.id === tenant.id)?.is_fake_data ?? false,
  );
  // Installation-level sections are Platform Owner only (backend enforced).
  let platformOwner = $derived(isPlatformOwner());
  let canManageFakeData = $derived(platformOwner);
  let canManageCron = $derived(platformOwner);
  let showFakeDataSettings = $derived(currentWorkspaceIsFake && canManageFakeData);
  let visibleSections = $derived(
    sections.filter(
      (section) =>
        (section.id !== 'fake-data' || showFakeDataSettings) &&
        (section.id !== 'permissions' || canManagePermissions()) &&
        (section.id !== 'cron' || canManageCron) &&
        (section.id !== 'integration' || platformOwner) &&
        (section.id !== 'branding' || platformOwner) &&
        (section.id !== 'coa-templates' || can('settings.coa_template.manage')),
    ),
  );

  $effect(() => {
    if (fakeDataEntityId !== tenant.id) {
      fakeDataEntityId = tenant.id;
      fakeDataset = null;
      fakeDataGroups = [];
      resetPreview = null;
      resetPreviewEntityId = null;
      resetConfirmation = '';
      fakeDataMessage = null;
    }
    if (activeSection === 'fake-data' && !showFakeDataSettings) activeSection = 'general';
  });

  function selectLogo(event: Event) {
    const file = (event.currentTarget as HTMLInputElement).files?.[0] ?? null;
    if (logoPreviewUrl) URL.revokeObjectURL(logoPreviewUrl);
    workspaceLogo = file;
    logoPreviewUrl = file ? URL.createObjectURL(file) : null;
  }

  function selectSection(section: SettingSection) {
    activeSection = section;
    if (section === 'fake-data' && showFakeDataSettings) void loadFakeData();
    if (section === 'users' && isAdmin) void loadRoleManagement();
    if (section === 'integration' && platformOwner) void loadEcopaWebhookLogs();
    if (section !== 'entity-profile') return;

    const activeWorkspace = workspaceRecords.find((item) => item.id === tenant.id);
    if (activeWorkspace) {
      openWorkspaceForm(activeWorkspace, false);
      return;
    }

    if (isAdmin) {
      void loadWorkspaces().then(() => {
        const refreshedWorkspace = workspaceRecords.find((item) => item.id === tenant.id);
        if (refreshedWorkspace) openWorkspaceForm(refreshedWorkspace, false);
      });
    }
  }

  onMount(() => {
    void initializeSettings();
    return () => {
      if (schedulerPoll !== null) window.clearInterval(schedulerPoll);
    };
  });

  async function initializeSettings() {
    await auth.refresh();
    journalAttachmentView.hydrate(auth.user?.id ?? null);
    if (isFiscalInspector()) {
      await goto('/dashboard', { replaceState: true });
      return;
    }
    if ($page.url.searchParams.get('section') === 'workspace') activeSection = 'workspace';
    if ($page.url.searchParams.get('section') === 'appearance') activeSection = 'appearance';
    if ($page.url.searchParams.get('section') === 'users') activeSection = 'users';
    if ($page.url.searchParams.get('section') === 'permissions') activeSection = 'permissions';
    if ($page.url.searchParams.get('section') === 'integration') activeSection = 'integration';
    if ($page.url.searchParams.get('section') === 'cron') activeSection = 'cron';
    if ($page.url.searchParams.get('section') === 'fake-data' && showFakeDataSettings)
      activeSection = 'fake-data';
    if (platformOwner) await loadEcopaIntegration();
    dateFormat = getDateFormat(tenant.id);
    themeColor = getWorkspaceTheme(tenant.id);
    const activeWorkspace = tenant.available.find((item) => item.id === tenant.id);
    issueReportUrl = activeWorkspace?.issue_report_url ?? '';
    if (activeWorkspace?.theme_color) {
      themeColor = activeWorkspace.theme_color;
      applyWorkspaceTheme(tenant.id, themeColor);
    }
    if (isAdmin) void loadWorkspaces();
    if (isAdmin && activeSection === 'users') void loadRoleManagement();
    if (platformOwner && activeSection === 'integration') void loadEcopaWebhookLogs();
    if (activeSection === 'fake-data' && showFakeDataSettings) void loadFakeData();
    if (canManageCron) {
      void loadSchedulerHealth();
      schedulerPoll ??= window.setInterval(() => void loadSchedulerHealth(), 60_000);
    }
  }

  async function loadSchedulerHealth() {
    if (!canManageCron || schedulerLoading) return;
    schedulerLoading = true;
    schedulerError = null;
    try {
      schedulerHealth = await schedulerApi.status(tenant.id);
    } catch (error) {
      schedulerError = error instanceof Error ? error.message : 'Status scheduler gagal dimuat.';
    } finally {
      schedulerLoading = false;
    }
  }

  async function copySchedulerCommand() {
    const command = schedulerHealth?.scheduler.cron_command;
    if (!command) return;

    try {
      await navigator.clipboard.writeText(command);
      schedulerCommandCopied = true;
      window.setTimeout(() => {
        schedulerCommandCopied = false;
      }, 2000);
    } catch {
      schedulerError = 'Perintah cron tidak dapat disalin otomatis.';
    }
  }

  function schedulerTaskLabel(status: SchedulerTaskStatus): string {
    return {
      healthy: 'Sehat',
      failed: 'Gagal',
      overdue: 'Terlambat',
      never: 'Belum pernah berjalan',
      running: 'Sedang berjalan',
    }[status];
  }

  function schedulerTaskClass(status: SchedulerTaskStatus): string {
    return {
      healthy: 'bg-paid-light text-paid',
      failed: 'bg-danger-light text-danger',
      overdue: 'bg-warning-light text-warning',
      never: 'bg-warning-light text-warning',
      running: 'bg-primary-light text-primary',
    }[status];
  }

  function schedulerTime(value: string | null): string {
    return value ? formatDateTime(value) : 'Belum ada catatan';
  }

  async function loadFakeData() {
    const entityId = tenant.id;
    if (!showFakeDataSettings || !entityId) return;
    try {
      const result = await fakeDataApi.list(entityId);
      if (tenant.id !== entityId) return;
      fakeDataGroups = result.groups;
      fakeDataset = result.dataset;
    } catch (error) {
      if (tenant.id !== entityId) return;
      fakeDataFailed = true;
      fakeDataMessage = error instanceof Error ? error.message : 'Gagal memuat fake data.';
    }
  }

  async function previewDatasetReset() {
    const entityId = tenant.id;
    if (!showFakeDataSettings || !entityId) return;
    resetPreviewLoading = true;
    fakeDataMessage = null;
    fakeDataFailed = false;
    try {
      const preview = await fakeDataApi.resetPreview(entityId);
      if (tenant.id !== entityId) return;
      resetPreview = preview;
      resetPreviewEntityId = entityId;
      resetPreviewExpired = false;
      resetConfirmation = '';
    } catch (error) {
      if (tenant.id !== entityId) return;
      fakeDataFailed = true;
      fakeDataMessage = error instanceof Error ? error.message : 'Preview reset dataset gagal.';
    } finally {
      resetPreviewLoading = false;
    }
  }

  async function resetNativeDataset() {
    if (
      !showFakeDataSettings ||
      !resetPreview ||
      resetPreviewExpired ||
      resetPreviewEntityId !== tenant.id ||
      resetConfirmation !== resetPreview.confirmation_phrase
    )
      return;
    const entityId = resetPreviewEntityId;
    resetBusy = true;
    fakeDataMessage = null;
    fakeDataFailed = false;
    try {
      const result = await fakeDataApi.reset(
        {
          confirmation: resetConfirmation,
          expected_version: resetPreview.target_version,
          preview_token: resetPreview.preview_token,
        },
        entityId,
      );
      if (tenant.id !== entityId) return;
      resetPreview = null;
      resetConfirmation = '';
      fakeDataMessage = `${result.message} Pemulihan tercatat di audit trail.${result.preserved_managed > 0 ? ' Sebagian data demo dipertahankan karena terkait data tambahan atau merupakan akun wajib sistem.' : ''}`;
      period.clear();
      await Promise.all([loadFakeData(), auth.refresh()]);
      await period.refresh();
    } catch (error) {
      if (tenant.id !== entityId) return;
      fakeDataFailed = true;
      resetPreviewExpired = error instanceof ApiError && error.status === 409;
      fakeDataMessage = error instanceof Error ? error.message : 'Reset dataset gagal.';
    } finally {
      resetBusy = false;
    }
  }

  function fakeGroupLabel(key: string): string {
    const labels: Record<string, string> = {
      periods: 'Periode',
      accounts: 'Bagan Akun',
      journals: 'Jurnal',
      journal_templates: 'Template Jurnal',
      recurring_journals: 'Jurnal Berulang',
      auto_mapping: 'Auto Mapping',
      users: 'Pengguna Demo',
      native_fake_entity: 'Master Data, Integrasi & Lampiran',
    };
    return labels[key] ?? fakeDataGroups.find((group) => group.key === key)?.label ?? key;
  }

  async function loadWorkspaces() {
    try {
      workspaceRecords = await workspaceApi.list();
      const activeWorkspace = workspaceRecords.find((item) => item.id === tenant.id);
      if (activeWorkspace) {
        journalNumberFormats = {
          ...DEFAULT_JOURNAL_NUMBER_FORMATS,
          ...(activeWorkspace.journal_number_formats ?? {}),
        };
        if (
          !activeWorkspace.journal_number_formats?.general &&
          activeWorkspace.journal_number_format
        ) {
          journalNumberFormats.general = activeWorkspace.journal_number_format;
        }
        transactionNumberFormat =
          activeWorkspace.transaction_number_format ?? 'TRX/{tahun}/{bulan}/{numbering}';
        transactionNumberStart = activeWorkspace.transaction_number_start ?? 1;
        journalNumberStarts = {
          ...DEFAULT_JOURNAL_NUMBER_STARTS,
          ...(activeWorkspace.journal_number_starts ?? {}),
        };
        bookkeepingMode = activeWorkspace.bookkeeping_mode ?? 'independent_books';
        dateFormat = activeWorkspace.date_format ?? DEFAULT_DATE_FORMAT;
        maxOpenTabs = activeWorkspace.max_open_tabs ?? 8;
        setDateFormat(dateFormat, activeWorkspace.id);
        issueReportUrl = activeWorkspace.issue_report_url ?? '';
      }
    } catch (error) {
      workspaceError = error instanceof Error ? error.message : 'Gagal memuat workspace.';
    }
  }

  async function saveGeneralSettings() {
    if (generalSaving) return;
    generalSaving = true;
    workspaceError = null;
    try {
      const activeWorkspace = workspaceRecords.find((item) => item.id === tenant.id);
      if (!isAdmin || !activeWorkspace) throw new Error('Workspace aktif tidak ditemukan.');
      if (!Number.isInteger(maxOpenTabs) || maxOpenTabs < 1 || maxOpenTabs > 50)
        throw new Error('Maksimal tab terbuka harus berupa angka 1 sampai 50.');

      await workspaceApi.update(activeWorkspace.id, {
        name: activeWorkspace.name,
        bookkeeping_mode: bookkeepingMode,
        date_format: dateFormat,
        max_open_tabs: maxOpenTabs,
        issue_report_url: issueReportUrl.trim() || null,
      });
      setDateFormat(dateFormat, activeWorkspace.id);
      await Promise.all([loadWorkspaces(), auth.refresh()]);

      savedMessage = 'Pengaturan General berhasil disimpan.';
      window.setTimeout(() => (savedMessage = null), 3000);
    } catch (error) {
      workspaceError =
        error instanceof Error ? error.message : 'Pengaturan General gagal disimpan.';
    } finally {
      generalSaving = false;
    }
  }

  async function saveNumberFormats() {
    const activeWorkspace = workspaceRecords.find((item) => item.id === tenant.id);
    if (!activeWorkspace || numberFormatSaving) return;
    numberFormatSaving = true;
    workspaceError = null;
    try {
      await workspaceApi.update(activeWorkspace.id, {
        name: activeWorkspace.name,
        journal_number_formats: journalNumberFormats,
        journal_number_starts: journalNumberStarts,
        journal_number_format: journalNumberFormats.general.trim(),
        transaction_number_format: transactionNumberFormat.trim(),
        transaction_number_start: transactionNumberStart,
      });
      savedMessage = 'Format kode jurnal dan transaksi disimpan.';
      window.setTimeout(() => (savedMessage = null), 3000);
      await loadWorkspaces();
    } catch (error) {
      workspaceError = error instanceof Error ? error.message : 'Format kode gagal disimpan.';
    } finally {
      numberFormatSaving = false;
    }
  }

  async function toggleWorkspaceActive(workspaceItem: WorkspaceRecord) {
    if (!isAdmin || workspaceToggling) return;
    workspaceToggling = workspaceItem.id;
    workspaceError = null;
    try {
      const nextActive = !workspaceItem.is_active;
      const wasSelected = tenant.id === workspaceItem.id;
      const otherActiveWorkspaces = workspaceRecords.filter(
        (item) => item.id !== workspaceItem.id && item.is_active,
      );
      if (!nextActive && otherActiveWorkspaces.length === 0) {
        throw new Error('Minimal satu workspace harus tetap aktif.');
      }
      await workspaceApi.update(workspaceItem.id, {
        name: workspaceItem.name,
        is_active: nextActive,
        theme_color: workspaceItem.theme_color,
      });
      await loadWorkspaces();
      await auth.refresh();
      if (!nextActive && wasSelected) {
        window.location.reload();
      }
    } catch (error) {
      workspaceError = error instanceof Error ? error.message : 'Status workspace gagal diubah.';
    } finally {
      workspaceToggling = null;
    }
  }

  function openWorkspaceDelete(workspaceItem: WorkspaceRecord) {
    if (!isAdmin || workspaceItem.is_active || workspaceItem.is_fake_data) return;
    deletingWorkspace = workspaceItem;
    deleteConfirmation = '';
    workspaceError = null;
  }

  function closeWorkspaceDelete() {
    if (workspaceDeleting) return;
    deletingWorkspace = null;
    deleteConfirmation = '';
  }

  async function deleteWorkspace() {
    if (!deletingWorkspace || workspaceDeleting || deleteConfirmation !== deletingWorkspace.name)
      return;

    workspaceDeleting = true;
    workspaceError = null;
    try {
      await workspaceApi.delete(deletingWorkspace.id, deleteConfirmation);
      deletingWorkspace = null;
      deleteConfirmation = '';
      workspaceTab = 'archive';
      savedMessage = 'Workspace berhasil diarsipkan.';
      window.setTimeout(() => (savedMessage = null), 3000);
      await Promise.all([loadWorkspaces(), auth.refresh()]);
    } catch (error) {
      workspaceError = error instanceof Error ? error.message : 'Workspace gagal dihapus.';
    } finally {
      workspaceDeleting = false;
    }
  }

  async function restoreWorkspace(workspaceItem: WorkspaceRecord) {
    if (!isAdmin || workspaceRestoring) return;
    workspaceRestoring = workspaceItem.id;
    workspaceError = null;
    try {
      await workspaceApi.restore(workspaceItem.id);
      workspaceTab = 'active';
      savedMessage = 'Workspace berhasil di-restore dalam status nonaktif.';
      window.setTimeout(() => (savedMessage = null), 3000);
      await Promise.all([loadWorkspaces(), auth.refresh()]);
    } catch (error) {
      workspaceError = error instanceof Error ? error.message : 'Workspace gagal di-restore.';
    } finally {
      workspaceRestoring = null;
    }
  }

  function openWorkspacePurge(workspaceItem: WorkspaceRecord) {
    if (!isAdmin || workspaceItem.archived_at === null || workspaceItem.is_fake_data) return;
    purgingWorkspace = workspaceItem;
    purgeConfirmation = '';
    workspaceError = null;
  }

  function closeWorkspacePurge() {
    if (workspacePurging) return;
    purgingWorkspace = null;
    purgeConfirmation = '';
  }

  async function purgeWorkspace() {
    if (!purgingWorkspace || workspacePurging || purgeConfirmation !== purgingWorkspace.name)
      return;

    workspacePurging = true;
    workspaceError = null;
    const workspaceId = purgingWorkspace.id;
    try {
      const response = await workspaceApi.purge(workspaceId, purgeConfirmation);
      purgingWorkspace = null;
      purgeConfirmation = '';
      workspaceRecords = workspaceRecords.filter((item) => item.id !== workspaceId);
      savedMessage = response.message;
      window.setTimeout(() => (savedMessage = null), 4000);
      await auth.refresh();
    } catch (error) {
      workspaceError =
        error instanceof Error ? error.message : 'Workspace gagal masuk antrean penghapusan.';
    } finally {
      workspacePurging = false;
    }
  }

  async function chooseWorkspaceTheme(workspaceItem: WorkspaceRecord, value: string) {
    themePickerWorkspaceId = null;
    workspaceError = null;
    try {
      await workspaceApi.update(workspaceItem.id, {
        name: workspaceItem.name,
        is_active: workspaceItem.is_active,
        theme_color: value,
      });
      if (tenant.id === workspaceItem.id) applyWorkspaceTheme(workspaceItem.id, value);
      await loadWorkspaces();
      await auth.refresh();
    } catch (error) {
      workspaceError = error instanceof Error ? error.message : 'Warna workspace gagal disimpan.';
    }
  }

  function openWorkspaceForm(workspaceItem?: WorkspaceRecord, modal = true) {
    if (!isAdmin) return;
    editingWorkspace = workspaceItem ?? null;
    coaTemplateKey = '';
    if (!workspaceItem && can('settings.coa_template.manage')) {
      void onboardingApi
        .coaTemplates()
        .then((options) => (coaTemplateOptions = options))
        .catch(() => (coaTemplateOptions = []));
    }
    workspaceName = workspaceItem?.name ?? '';
    workspaceCode = workspaceItem?.workspace_code ?? '';
    workspaceActive = workspaceItem?.is_active ?? true;
    workspaceTheme = workspaceItem?.theme_color ?? 'blue';
    logoSize = workspaceItem?.logo_size ?? 96;
    workspaceLogo = null;
    if (logoPreviewUrl) URL.revokeObjectURL(logoPreviewUrl);
    logoPreviewUrl = null;
    profileLegalForm = workspaceItem?.legal_form ?? '';
    profileNpwp = workspaceItem?.npwp ?? '';
    profileNib = workspaceItem?.nib ?? '';
    profileDirector = workspaceItem?.director_name ?? '';
    profilePhone = workspaceItem?.phone ?? '';
    profileEmail = workspaceItem?.email ?? '';
    profileAddress = workspaceItem?.address ?? '';
    workspaceError = null;
    workspaceFormOpen = modal;
  }

  async function saveWorkspace() {
    if (!workspaceName.trim() || workspaceSaving) return;
    workspaceSaving = true;
    workspaceError = null;
    try {
      if (editingWorkspace) {
        const updated = await workspaceApi.update(editingWorkspace.id, {
          name: workspaceName.trim(),
          workspace_code: workspaceCode.trim() || undefined,
          is_active: workspaceActive,
          theme_color: workspaceTheme,
          logo_size: logoSize,
          legal_form: workspaceItemValue('legal_form'),
          npwp: workspaceItemValue('npwp'),
          nib: workspaceItemValue('nib'),
          director_name: workspaceItemValue('director_name'),
          phone: workspaceItemValue('phone'),
          email: workspaceItemValue('email'),
          address: workspaceItemValue('address'),
        });
        if (workspaceLogo) await workspaceApi.uploadLogo(updated.id, workspaceLogo);
      } else {
        const tenantId = tenant.available[0]?.tenant_id;
        if (!tenantId) throw new Error('Tenant induk belum tersedia untuk workspace baru.');
        const created = await workspaceApi.create({
          tenant_id: tenantId,
          name: workspaceName.trim(),
          coa_template_key: coaTemplateKey || undefined,
          workspace_code: workspaceCode.trim() || undefined,
          is_active: workspaceActive,
          theme_color: workspaceTheme,
          logo_size: logoSize,
          legal_form: workspaceItemValue('legal_form'),
          npwp: workspaceItemValue('npwp'),
          nib: workspaceItemValue('nib'),
          director_name: workspaceItemValue('director_name'),
          phone: workspaceItemValue('phone'),
          email: workspaceItemValue('email'),
          address: workspaceItemValue('address'),
        });
        if (workspaceLogo) await workspaceApi.uploadLogo(created.id, workspaceLogo);
      }
      workspaceFormOpen = false;
      applyWorkspaceTheme(tenant.id, workspaceTheme);
      await loadWorkspaces();
      await auth.refresh();
    } catch (error) {
      workspaceError = error instanceof Error ? error.message : 'Gagal menyimpan workspace.';
    } finally {
      workspaceSaving = false;
    }
  }

  let profileLegalForm = $state('');
  let profileNpwp = $state('');
  let profileNib = $state('');
  let profileDirector = $state('');
  let profilePhone = $state('');
  let profileEmail = $state('');
  let profileAddress = $state('');

  function workspaceItemValue(
    field: 'legal_form' | 'npwp' | 'nib' | 'director_name' | 'phone' | 'email' | 'address',
  ): string {
    return {
      legal_form: profileLegalForm,
      npwp: profileNpwp,
      nib: profileNib,
      director_name: profileDirector,
      phone: profilePhone,
      email: profileEmail,
      address: profileAddress,
    }[field].trim();
  }

  async function loadEcopaIntegration() {
    ecopaIntegrationLoading = true;
    try {
      ecopaIntegration = await ecopaIntegrationApi.status();
      ecopaEnabled = ecopaIntegration.integration_status === 'on';
    } catch {
      ecopaIntegration = null;
    } finally {
      ecopaIntegrationLoading = false;
    }
  }

  async function loadEcopaWebhookLogs() {
    if (!platformOwner) return;
    ecopaWebhookLogsLoading = true;
    ecopaWebhookLogsError = null;
    try {
      const result = await ecopaIntegrationApi.webhookLogs();
      ecopaWebhookLogs = result.data;
      ecopaWebhookEvents = result.events;
      ecopaWebhookLogTotal = result.meta.total;
      ecopaWebhookRetentionMonths = result.meta.retention_months;
    } catch (caught) {
      ecopaWebhookLogsError = caught instanceof Error ? caught.message : String(caught);
    } finally {
      ecopaWebhookLogsLoading = false;
    }
  }

  function ecopaWebhookOutcomeLabel(outcome: EcopaWebhookLog['outcome']): string {
    return {
      processed: 'Diproses',
      already_processed: 'Duplikat aman',
      retryable: 'Perlu retry',
      rejected: 'Ditolak',
      unauthorized: 'Signature gagal',
      error: 'Error server',
    }[outcome];
  }

  function ecopaWebhookOutcomeClass(outcome: EcopaWebhookLog['outcome']): string {
    if (outcome === 'processed' || outcome === 'already_processed') {
      return 'bg-paid-light text-paid';
    }
    if (outcome === 'retryable') return 'bg-warning-light text-warning';

    return 'bg-danger-light text-danger';
  }

  async function loadRoleManagement() {
    if (!tenant.id || !isAdmin) return;
    roleManagementLoading = true;
    roleManagementMessage = null;
    try {
      roleManagement = await roleManagementApi.list(tenant.id);
    } catch (caught) {
      roleManagementMessage = caught instanceof Error ? caught.message : String(caught);
    } finally {
      roleManagementLoading = false;
    }
  }

  function openUserAssignmentForm(user: UnassignedUser) {
    selectedUnassignedUserId = user.user_id;
    selectedAssignmentRoleId = '';
    roleManagementMessage = null;
    userAssignmentFormOpen = true;
  }

  function closeUserAssignmentForm() {
    selectedUnassignedUserId = '';
    selectedAssignmentRoleId = '';
    userAssignmentFormOpen = false;
  }

  async function assignManagedUser() {
    if (!tenant.id || !selectedUnassignedUserId || !selectedAssignmentRoleId) return;

    roleManagementSaving = 'new-assignment';
    roleManagementMessage = null;
    try {
      const result = await roleManagementApi.assign(
        selectedUnassignedUserId,
        selectedAssignmentRoleId,
        tenant.id,
      );
      await loadRoleManagement();
      closeUserAssignmentForm();
      userManagementTab = 'assigned';
      roleManagementMessage = result.message;
    } catch (caught) {
      roleManagementMessage = caught instanceof Error ? caught.message : String(caught);
    } finally {
      roleManagementSaving = null;
    }
  }

  async function updateManagedRole(assignmentId: string, roleId: string) {
    if (!tenant.id) return;
    roleManagementSaving = assignmentId;
    roleManagementMessage = null;
    try {
      const result = await roleManagementApi.update(assignmentId, roleId || null, tenant.id);
      await loadRoleManagement();
      roleManagementMessage = result.message;
    } catch (caught) {
      roleManagementMessage = caught instanceof Error ? caught.message : String(caught);
    } finally {
      roleManagementSaving = null;
    }
  }

  async function impersonateManagedUser(assignmentId: string) {
    if (!tenant.id) return;
    roleManagementSaving = assignmentId;
    roleManagementMessage = null;
    try {
      const result = await roleManagementApi.impersonate(assignmentId, tenant.id);
      await auth.refresh();
      roleManagementMessage = result.message;
    } catch (caught) {
      roleManagementMessage = caught instanceof Error ? caught.message : String(caught);
    } finally {
      roleManagementSaving = null;
    }
  }

  function updateDateFormat(event: Event) {
    dateFormat = (event.currentTarget as HTMLSelectElement).value;
  }

  function formatDatePreview(format: string): string {
    const date = new Date();
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return formatDate(`${year}-${month}-${day}`, format);
  }

  const formatTags = ['{tahun}', '{tahun_full}', '{bulan}', '{numbering}', '{tipe_jurnal}'];
  const journalTypeOptions = [
    { value: 'general', label: 'Jurnal Umum' },
    { value: 'adjustment', label: 'Jurnal Penyesuaian' },
    { value: 'reversing', label: 'Jurnal Koreksi' },
    { value: 'closing', label: 'Jurnal Penutup' },
  ];
  let activeJournalFormatType = $state('general');

  function formatNumberPreview(
    format: string,
    mode: 'internal' | 'fiscal' = 'internal',
    number = 1,
  ): string {
    return format.replace(
      /\{(?:tahun|tahun_full|bulan|thn|bln|numbering|incremented_number|tipe_jurnal|journal_type)\}/g,
      (token) =>
        ({
          '{tahun}': '26',
          '{tahun_full}': '2026',
          '{bulan}': '3',
          '{thn}': '2026',
          '{bln}': '03',
          '{numbering}': String(number),
          '{incremented_number}': String(number),
          '{tipe_jurnal}': mode === 'fiscal' ? 'F' : 'I',
          '{journal_type}': mode === 'fiscal' ? 'F' : 'I',
        })[token] ?? token,
    );
  }

  function updateJournalFormat(type: string, value: string) {
    journalNumberFormats = { ...journalNumberFormats, [type]: value };
  }

  function startFormatTagDrag(event: DragEvent, tag: string) {
    event.dataTransfer?.setData('text/plain', tag);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy';
  }
</script>

<div class="ak-settings-page px-6 py-6">
  <header class="mb-5">
    <p class="text-xs font-medium text-text-muted">Master / Setting</p>
    <h1 class="text-2xl font-bold">Setting</h1>
    <p class="mt-1 text-sm text-text-muted">Pengaturan aplikasi dan preferensi Akunta.</p>
    {#if schedulerHealth && schedulerHealth.tasks.some( (task) => ['failed', 'overdue', 'never'].includes(task.status), )}
      <div
        class="mt-4 rounded-md border border-warning/30 bg-warning-light p-3 text-sm text-warning"
        role="alert"
        data-testid="scheduler-task-alert"
      >
        <strong>Ada job otomatis yang perlu diperiksa.</strong>
        Buka menu Cron &amp; Scheduler untuk melihat job yang gagal atau belum berjalan sesuai jadwal.
      </div>
    {/if}
  </header>

  <div class="grid grid-cols-1 gap-4 lg:grid-cols-[16rem_1fr]">
    <nav class="ak-card h-fit p-2" aria-label="Kategori pengaturan">
      {#each visibleSections as section (section.id)}
        <button
          type="button"
          class="ak-settings-nav-item flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left transition-colors {activeSection ===
          section.id
            ? 'bg-primary-light text-primary-active'
            : 'text-text-muted hover:text-primary-active'}"
          onclick={() => selectSection(section.id)}
          aria-current={activeSection === section.id ? 'page' : undefined}
          data-testid={`settings-nav-${section.id}`}
        >
          <span class="w-5 text-center text-base" aria-hidden="true">{section.icon}</span>
          <span class="min-w-0">
            <strong class="block text-sm font-semibold">{section.label}</strong>
            <span class="block truncate text-xs opacity-75">{section.description}</span>
          </span>
        </button>
      {/each}
    </nav>

    <section class="ak-card min-h-[24rem] p-6">
      {#if activeSection === 'general'}
        <h2 class="text-lg font-bold">General</h2>
        <p class="mt-1 text-sm text-text-muted">
          Preferensi umum untuk pengalaman menggunakan Akunta.
        </p>
        {#if !isAdmin}
          <PermissionNotice
            class="mt-4"
            testId="general-settings-read-only-notice"
            message="Mode baca saja. Hanya Admin Aplikasi Akunta yang dapat mengubah pengaturan General."
          />
        {/if}
        <div class="mt-6 divide-y divide-border-soft">
          <div class="flex items-center justify-between gap-4 py-4">
            <div>
              <h3 class="text-sm font-semibold">Bahasa aplikasi</h3>
              <p class="mt-1 text-xs text-text-muted">
                Bahasa yang digunakan pada tampilan Akunta.
              </p>
            </div>
            <span class="rounded-md border border-border-default bg-page-bg px-3 py-2 text-sm"
              >Bahasa Indonesia</span
            >
          </div>
          <div class="flex items-center justify-between gap-4 py-4">
            <div>
              <h3 class="text-sm font-semibold">Mode pembukuan</h3>
              <p class="mt-1 max-w-xl text-xs text-text-muted">
                Intern dan Fiskal Independen membuat dua buku yang tidak saling menyinkronkan.
                Koreksi bekerja pada rekonsiliasi pajak, bukan langsung pada Debit/Kredit ledger.
              </p>
            </div>
            <div class="flex items-center gap-2">
              <select
                class="rounded-md border border-border-default bg-page-bg px-3 py-2 text-sm"
                bind:value={bookkeepingMode}
                disabled={!isAdmin || generalSaving}
              >
                <option value="independent_books">Intern dan Fiskal Independen</option>
                <option value="internal_only">Intern Saja</option>
              </select>
            </div>
          </div>
          <div class="flex items-center justify-between gap-4 py-4">
            <div>
              <h3 class="text-sm font-semibold">Zona waktu</h3>
              <p class="mt-1 text-xs text-text-muted">Zona waktu transaksi dan laporan.</p>
            </div>
            <span class="rounded-md border border-border-default bg-page-bg px-3 py-2 text-sm"
              >Asia/Makassar</span
            >
          </div>
          <div class="flex items-center justify-between gap-4 py-4">
            <div>
              <h3 class="text-sm font-semibold">Format tanggal</h3>
              <p class="mt-1 text-xs text-text-muted">
                Format tanggal yang digunakan pada tampilan aplikasi.
              </p>
            </div>
            <div class="flex items-center gap-3">
              <select
                class="rounded-md border border-border-default bg-page-bg px-3 py-2 text-sm"
                value={dateFormat}
                onchange={updateDateFormat}
                disabled={!isAdmin || generalSaving}
                aria-label="Format tanggal"
              >
                <option value="DD MMM YYYY">{formatDatePreview('DD MMM YYYY')}</option>
                <option value="DD/MM/YYYY">{formatDatePreview('DD/MM/YYYY')}</option>
                <option value="MM/DD/YYYY">{formatDatePreview('MM/DD/YYYY')}</option>
                <option value="YYYY-MM-DD">{formatDatePreview('YYYY-MM-DD')}</option>
                <option value="d F Y">{formatDatePreview('d F Y')}</option>
              </select>
            </div>
          </div>
          <div class="flex items-center justify-between gap-4 py-4">
            <div>
              <h3 class="text-sm font-semibold">Maksimal tab terbuka</h3>
              <p class="mt-1 text-xs text-text-muted">
                Batas tab halaman untuk setiap pengguna pada workspace ini. Tab lain ditutup
                otomatis saat batas terlampaui.
              </p>
            </div>
            <input
              type="number"
              min="1"
              max="50"
              step="1"
              bind:value={maxOpenTabs}
              disabled={!isAdmin || generalSaving}
              aria-label="Maksimal tab terbuka"
              class="w-24 rounded-md border border-border-default bg-page-bg px-3 py-2 text-sm"
            />
          </div>
          <div class="flex items-start justify-between gap-4 py-4">
            <div>
              <h3 class="text-sm font-semibold">Laporan Issue</h3>
              <p class="mt-1 max-w-xl text-xs text-text-muted">
                Atur URL tujuan untuk mengirim laporan issue atau kendala penggunaan Akunta.
              </p>
            </div>
            <div class="flex max-w-xl flex-1 flex-wrap items-center justify-end gap-2">
              <input
                type="url"
                bind:value={issueReportUrl}
                placeholder="https://support.example.com/akunta/issues"
                class="min-w-64 flex-1 rounded-md border border-border-default bg-page-bg px-3 py-2 text-sm"
                disabled={!isAdmin || generalSaving}
                aria-label="URL redirect Laporan Issue"
              />
              {#if issueReportUrl.trim()}
                <a
                  href={issueReportUrl.trim()}
                  target="_blank"
                  rel="noreferrer"
                  class="text-sm font-semibold text-primary hover:underline"
                >
                  Buka
                </a>
              {/if}
            </div>
          </div>
          {#if workspaceError}
            <p class="py-3 text-xs text-danger" role="alert">{workspaceError}</p>
          {/if}
          {#if savedMessage}
            <p class="py-3 text-xs text-paid" role="status">{savedMessage}</p>
          {/if}
          {#if isAdmin}
            <div class="flex justify-end py-4">
              <button
                type="button"
                class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-active disabled:cursor-wait disabled:opacity-50"
                onclick={() => void saveGeneralSettings()}
                disabled={generalSaving}
              >
                {generalSaving ? 'Menyimpan…' : 'Simpan'}
              </button>
            </div>
          {/if}
        </div>
      {:else if activeSection === 'appearance'}
        <h2 class="text-lg font-bold">Tampilan</h2>
        <p class="mt-1 text-sm text-text-muted">
          Preferensi pribadi untuk tampilan daftar jurnal di perangkat ini.
        </p>
        <div
          class="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-border-soft py-4"
        >
          <div>
            <h3 class="text-sm font-semibold">Lampiran pada daftar jurnal</h3>
            <p class="mt-1 text-xs text-text-muted">
              Pilih gambar kecil atau ikon lampiran. Klik keduanya untuk membuka preview dan galeri.
            </p>
          </div>
          <div
            class="inline-flex rounded-md border border-border-default p-1"
            role="group"
            aria-label="Tampilan lampiran daftar jurnal"
          >
            <button
              type="button"
              class="rounded px-3 py-1.5 text-sm {journalAttachmentView.value === 'thumbnail'
                ? 'bg-primary-light font-semibold text-primary'
                : 'text-text-muted hover:text-text-default'}"
              aria-pressed={journalAttachmentView.value === 'thumbnail'}
              onclick={() => journalAttachmentView.set('thumbnail')}
              data-testid="journal-attachment-view-thumbnail">Thumbnail</button
            >
            <button
              type="button"
              class="rounded px-3 py-1.5 text-sm {journalAttachmentView.value === 'icon'
                ? 'bg-primary-light font-semibold text-primary'
                : 'text-text-muted hover:text-text-default'}"
              aria-pressed={journalAttachmentView.value === 'icon'}
              onclick={() => journalAttachmentView.set('icon')}
              data-testid="journal-attachment-view-icon">Ikon saja</button
            >
          </div>
        </div>
      {:else if activeSection === 'workspace'}
        <div class="flex items-start justify-between gap-4">
          <div>
            <h2 class="text-lg font-bold">Workspace</h2>
            <p class="mt-1 text-sm text-text-muted">
              Setiap workspace memiliki laporan, jurnal, dan data entitas yang terpisah.
            </p>
          </div>
          {#if isAdmin}
            <div class="flex items-center gap-2">
              <span
                class="rounded-full bg-primary-light px-3 py-1 text-xs font-semibold text-primary-active"
                >Admin</span
              >
              <button
                type="button"
                class="rounded-md bg-primary px-3 py-2 text-sm font-semibold text-white hover:bg-primary-active"
                onclick={() => openWorkspaceForm()}
              >
                + Workspace
              </button>
            </div>
          {/if}
        </div>

        <div class="mt-6 flex items-center gap-1 border-b border-border-soft">
          <button
            type="button"
            class="border-b-2 px-4 py-2.5 text-sm font-semibold {workspaceTab === 'active'
              ? 'border-primary text-primary'
              : 'border-transparent text-text-muted hover:text-text-default'}"
            aria-current={workspaceTab === 'active' ? 'page' : undefined}
            onclick={() => (workspaceTab = 'active')}
          >
            Active <span class="ml-1 text-xs">({activeWorkspaceCount})</span>
          </button>
          <button
            type="button"
            class="border-b-2 px-4 py-2.5 text-sm font-semibold {workspaceTab === 'archive'
              ? 'border-primary text-primary'
              : 'border-transparent text-text-muted hover:text-text-default'}"
            aria-current={workspaceTab === 'archive' ? 'page' : undefined}
            onclick={() => (workspaceTab = 'archive')}
          >
            Archive <span class="ml-1 text-xs">({archivedWorkspaceCount})</span>
          </button>
        </div>

        {#if workspaceTab === 'archive'}
          <div
            class="mt-4 rounded-md border border-border-default bg-page-bg px-4 py-3 text-sm text-text-muted"
            role="note"
          >
            Data yang diarsipkan akan dihapuskan dalam waktu 1 tahun jika tidak di-restore.
          </div>
        {/if}

        <div class="mt-4 space-y-3">
          {#if displayedWorkspaces.length === 0}
            <div
              class="rounded-md border border-dashed border-border-default bg-page-bg p-5 text-sm text-text-muted"
            >
              {workspaceTab === 'archive'
                ? 'Belum ada workspace yang diarsipkan.'
                : 'Belum ada workspace aktif yang dapat diakses.'}
            </div>
          {:else}
            {#each displayedWorkspaces as workspaceItem (workspaceItem.id)}
              <div
                class="relative flex items-center justify-between gap-4 rounded-lg border border-border-soft p-4 {tenant.id ===
                workspaceItem.id
                  ? 'border-primary bg-primary-light/40'
                  : 'bg-card-bg'}"
              >
                <div class="flex min-w-0 items-center gap-3">
                  <span
                    class="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary text-sm font-bold text-white"
                  >
                    {workspaceItem.name.charAt(0).toUpperCase()}
                  </span>
                  <div class="min-w-0">
                    <div class="flex min-w-0 items-center gap-2">
                      <h3 class="truncate text-sm font-semibold">{workspaceItem.name}</h3>
                      {#if isAdmin && !workspaceItem.is_active && !workspaceItem.is_fake_data && workspaceItem.archived_at === null}
                        <button
                          type="button"
                          class="shrink-0 rounded-md p-1 text-text-muted transition hover:bg-danger-light hover:text-danger"
                          aria-label={`Hapus workspace ${workspaceItem.name}`}
                          title="Hapus workspace"
                          onclick={() => {
                            const record = workspaceRecords.find(
                              (item) => item.id === workspaceItem.id,
                            );
                            if (record) openWorkspaceDelete(record);
                          }}
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="1.8"
                            class="h-4 w-4"
                            aria-hidden="true"
                          >
                            <path d="M3 6h18" />
                            <path d="M8 6V4h8v2" />
                            <path d="M19 6l-1 14H6L5 6" />
                            <path d="M10 10v6M14 10v6" />
                          </svg>
                        </button>
                      {/if}
                      {#if workspaceItem.is_fake_data}
                        <span
                          class="shrink-0 rounded-full bg-warning-light px-2 py-0.5 text-[0.625rem] font-semibold text-warning"
                          >Fake data</span
                        >
                      {/if}
                    </div>
                    <p class="mt-1 text-xs text-text-muted">ID: {workspaceItem.id}</p>
                  </div>
                </div>
                <div class="min-w-40 shrink-0">
                  <p class="text-[0.625rem] font-semibold uppercase tracking-wider text-text-muted">
                    Last activity
                  </p>
                  <p
                    class="mt-1 text-xs font-medium text-text-default"
                    title={workspaceItem.last_activity_at
                      ? formatDateTime(workspaceItem.last_activity_at)
                      : 'Belum ada aktivitas'}
                  >
                    {workspaceItem.last_activity_at
                      ? formatRelativeDateTime(workspaceItem.last_activity_at)
                      : 'Belum ada aktivitas'}
                  </p>
                </div>
                {#if isAdmin && workspaceItem.archived_at === null}
                  {@const currentTheme = workspaceThemes().find(
                    (theme) => theme.value === workspaceItem.theme_color,
                  )}
                  <div class="relative flex shrink-0 flex-col items-center gap-1">
                    <button
                      type="button"
                      class="flex items-center gap-1.5 rounded-md border border-border-default bg-page-bg px-2 py-1 text-xs text-text-muted shadow-sm"
                      aria-label={`Pilih warna theme ${workspaceItem.name}`}
                      aria-expanded={themePickerWorkspaceId === workspaceItem.id}
                      onclick={() =>
                        (themePickerWorkspaceId =
                          themePickerWorkspaceId === workspaceItem.id ? null : workspaceItem.id)}
                    >
                      <span
                        class="h-[18px] w-[18px] shrink-0 rounded-full border border-border-default"
                        style={`background: ${currentTheme?.color ?? workspaceItem.theme_color}`}
                      ></span>
                      {currentTheme?.label ?? workspaceItem.theme_color}
                    </button>
                    {#if themePickerWorkspaceId === workspaceItem.id}
                      <div
                        class="absolute left-1/2 top-10 z-20 w-56 -translate-x-1/2 rounded-lg border border-border-default bg-card-bg p-3 shadow-lg"
                      >
                        <p class="mb-2 text-xs font-semibold text-text-muted">
                          Pilih warna workspace
                        </p>
                        <div class="flex flex-wrap gap-2">
                          {#each workspaceThemes() as theme (theme.value)}
                            <button
                              type="button"
                              class="flex items-center gap-2 rounded-md border px-2 py-1.5 text-xs {workspaceItem.theme_color ===
                              theme.value
                                ? 'border-primary bg-primary-light text-primary-active ring-2 ring-primary/20'
                                : 'border-border-default bg-page-bg text-text-muted hover:border-primary'}"
                              title={theme.label}
                              aria-label={theme.label}
                              onclick={() => {
                                const record = workspaceRecords.find(
                                  (item) => item.id === workspaceItem.id,
                                );
                                if (record) void chooseWorkspaceTheme(record, theme.value);
                              }}
                            >
                              <span
                                class="h-4 w-4 shrink-0 rounded-full border border-border-default"
                                style={`background: ${theme.color}`}
                              ></span>
                              {theme.label}
                            </button>
                          {/each}
                        </div>
                      </div>
                    {/if}
                  </div>
                {/if}
                {#if workspaceItem.archived_at !== null}
                  <span class="shrink-0 rounded-full bg-page-bg px-3 py-1 text-xs text-text-muted"
                    >Diarsipkan</span
                  >
                {:else if tenant.id === workspaceItem.id}
                  <span
                    class="shrink-0 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-white"
                    >Dipilih</span
                  >
                {:else if !workspaceItem.is_active}
                  <span class="shrink-0 rounded-full bg-page-bg px-3 py-1 text-xs text-text-muted"
                    >Nonaktif</span
                  >
                {:else}
                  <span class="shrink-0 text-xs text-text-muted">Tersedia</span>
                {/if}
                {#if isAdmin && workspaceItem.archived_at !== null}
                  <div class="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      class="rounded-md border border-primary/30 bg-primary-light px-3 py-2 text-xs font-semibold text-primary-active hover:border-primary disabled:cursor-wait disabled:opacity-60"
                      onclick={() => {
                        const record = workspaceRecords.find(
                          (item) => item.id === workspaceItem.id,
                        );
                        if (record) void restoreWorkspace(record);
                      }}
                      disabled={workspaceRestoring !== null || workspacePurging}
                    >
                      {workspaceRestoring === workspaceItem.id ? 'Memulihkan…' : 'Restore'}
                    </button>
                    {#if !workspaceItem.is_fake_data && platformOwner}
                      <button
                        type="button"
                        class="inline-flex items-center gap-1.5 rounded-md border border-danger px-3 py-2 text-xs font-semibold text-danger transition hover:bg-danger-light disabled:cursor-wait disabled:opacity-60"
                        onclick={() => {
                          const record = workspaceRecords.find(
                            (item) => item.id === workspaceItem.id,
                          );
                          if (record) openWorkspacePurge(record);
                        }}
                        disabled={workspacePurging || workspaceRestoring !== null}
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="1.8"
                          class="h-4 w-4"
                          aria-hidden="true"
                        >
                          <path d="M3 6h18" />
                          <path d="M8 6V4h8v2" />
                          <path d="M19 6l-1 14H6L5 6" />
                          <path d="M10 10v6M14 10v6" />
                        </svg>
                        Hapus Permanen
                      </button>
                    {/if}
                  </div>
                {:else if isAdmin}
                  <button
                    type="button"
                    class="relative h-6 w-11 shrink-0 overflow-hidden rounded-full transition-colors {workspaceItem.is_active
                      ? 'bg-paid'
                      : 'bg-border-default'} disabled:cursor-wait disabled:opacity-60"
                    role="switch"
                    aria-checked={workspaceItem.is_active}
                    aria-label={`${workspaceItem.is_active ? 'Nonaktifkan' : 'Aktifkan'} workspace ${workspaceItem.name}`}
                    onclick={() => {
                      const record = workspaceRecords.find((item) => item.id === workspaceItem.id);
                      if (record) void toggleWorkspaceActive(record);
                    }}
                    disabled={workspaceToggling !== null ||
                      !workspaceRecords.some((item) => item.id === workspaceItem.id)}
                  >
                    <span
                      class="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform {workspaceItem.is_active
                        ? 'translate-x-5'
                        : 'translate-x-0'}"
                    ></span>
                  </button>
                {/if}
              </div>
            {/each}
          {/if}
        </div>

        <div
          class="mt-5 rounded-md border border-border-soft bg-page-bg p-4 text-xs text-text-muted"
        >
          {#if isAdmin}
            Admin dapat mengelola workspace melalui Ecopa sebagai sumber data utama. Perubahan akan
            tersinkron ke Akunta.
          {:else}
            Daftar workspace dan aksesnya dikelola oleh admin. Anda hanya dapat menggunakan
            workspace yang ditugaskan.
          {/if}
        </div>
        {#if workspaceError}
          <p class="mt-3 text-xs text-danger" role="alert">{workspaceError}</p>
        {/if}

        {#if workspaceFormOpen}
          <div
            class="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
            role="presentation"
            onclick={(event) => event.currentTarget === event.target && (workspaceFormOpen = false)}
          >
            <form
              class="w-full max-w-md rounded-lg bg-card-bg p-6 shadow-xl"
              onsubmit={(event) => {
                event.preventDefault();
                void saveWorkspace();
              }}
            >
              <div class="flex items-center justify-between gap-4">
                <h3 class="text-lg font-bold">
                  {editingWorkspace ? 'Edit Workspace' : 'Workspace Baru'}
                </h3>
                <button
                  type="button"
                  class="text-xl text-text-muted"
                  onclick={() => (workspaceFormOpen = false)}
                  aria-label="Tutup">×</button
                >
              </div>
              <label class="mt-5 block">
                <span class="mb-1 block text-sm font-semibold">Nama workspace</span>
                <input
                  class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
                  bind:value={workspaceName}
                  required
                />
              </label>
              <label class="mt-4 block">
                <span class="mb-1 block text-sm font-semibold">Kode workspace</span>
                <input
                  class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
                  bind:value={workspaceCode}
                  placeholder="Opsional"
                />
              </label>
              {#if !editingWorkspace && coaTemplateOptions.length > 0}
                <label class="mt-4 block">
                  <span class="mb-1 block text-sm font-semibold">Template Bagan Akun</span>
                  <select
                    class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
                    bind:value={coaTemplateKey}
                    data-testid="workspace-coa-template"
                  >
                    <option value="">Tanpa template (akun dasar saja)</option>
                    {#each coaTemplateOptions as option (option.key)}
                      <option value={option.key}>
                        {option.label}{option.key.startsWith('org:') ? ' (organisasi)' : ''}
                      </option>
                    {/each}
                  </select>
                </label>
              {/if}
              <div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label class="block">
                  <span class="mb-1 block text-sm font-semibold">Theme color</span>
                  <select
                    class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
                    bind:value={workspaceTheme}
                  >
                    {#each workspaceThemes() as theme (theme.value)}
                      <option value={theme.value}>{theme.label}</option>
                    {/each}
                  </select>
                </label>
                <label class="block">
                  <span class="mb-1 block text-sm font-semibold">Custom color</span>
                  <input
                    type="color"
                    class="h-10 w-full rounded-md border border-border-default bg-card-bg p-1"
                    value={workspaceTheme.startsWith('#') ? workspaceTheme : '#1b84ff'}
                    onchange={(event) =>
                      (workspaceTheme = (event.currentTarget as HTMLInputElement).value)}
                  />
                </label>
              </div>
              <label class="mt-4 block">
                <span class="mb-1 block text-sm font-semibold">Logo perusahaan</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
                  onchange={selectLogo}
                />
              </label>
              <label class="mt-4 block">
                <span class="mb-1 block text-sm font-semibold">Ukuran logo</span>
                <div class="flex items-center gap-2">
                  <input
                    type="number"
                    min="24"
                    max="256"
                    step="1"
                    class="w-32 rounded-md border border-border-default px-3 py-2 text-sm"
                    bind:value={logoSize}
                    readonly
                  />
                  <span class="text-sm text-text-muted">px (24–256)</span>
                </div>
              </label>
              <div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label class="block"
                  ><span class="mb-1 block text-sm font-semibold">Bentuk usaha</span><input
                    class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
                    bind:value={profileLegalForm}
                    placeholder="PT, CV, Firma"
                  /></label
                >
                <label class="block"
                  ><span class="mb-1 block text-sm font-semibold">Nama direktur</span><input
                    class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
                    bind:value={profileDirector}
                  /></label
                >
                <label class="block"
                  ><span class="mb-1 block text-sm font-semibold">NPWP</span><input
                    class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
                    bind:value={profileNpwp}
                  /></label
                >
                <label class="block"
                  ><span class="mb-1 block text-sm font-semibold">NIB</span><input
                    class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
                    bind:value={profileNib}
                  /></label
                >
                <label class="block"
                  ><span class="mb-1 block text-sm font-semibold">Telepon</span><input
                    class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
                    bind:value={profilePhone}
                  /></label
                >
                <label class="block"
                  ><span class="mb-1 block text-sm font-semibold">Email perusahaan</span><input
                    type="email"
                    class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
                    bind:value={profileEmail}
                  /></label
                >
              </div>
              <label class="mt-4 block">
                <span class="mb-1 block text-sm font-semibold">Alamat perusahaan</span>
                <textarea
                  class="min-h-20 w-full rounded-md border border-border-default px-3 py-2 text-sm"
                  bind:value={profileAddress}
                ></textarea>
              </label>
              <label class="mt-4 flex items-center gap-2 text-sm">
                <input type="checkbox" bind:checked={workspaceActive} />
                Workspace aktif
              </label>
              {#if workspaceError}<p class="mt-3 text-xs text-danger">{workspaceError}</p>{/if}
              <div class="mt-6 flex justify-end gap-2">
                <button
                  type="button"
                  class="rounded-md border border-border-default px-3 py-2 text-sm"
                  onclick={() => (workspaceFormOpen = false)}>Batal</button
                >
                <button
                  type="submit"
                  class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  disabled={workspaceSaving}
                >
                  {workspaceSaving ? 'Menyimpan…' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        {/if}

        {#if deletingWorkspace}
          <div
            class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
            role="presentation"
            onclick={(event) => event.currentTarget === event.target && closeWorkspaceDelete()}
          >
            <form
              class="w-full max-w-md rounded-lg bg-card-bg p-6 shadow-xl"
              onsubmit={(event) => {
                event.preventDefault();
                void deleteWorkspace();
              }}
            >
              <div class="flex items-start gap-3">
                <span
                  class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-danger-light text-danger"
                  aria-hidden="true"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                    class="h-5 w-5"
                  >
                    <path d="M3 6h18" />
                    <path d="M8 6V4h8v2" />
                    <path d="M19 6l-1 14H6L5 6" />
                    <path d="M10 10v6M14 10v6" />
                  </svg>
                </span>
                <div>
                  <h3 class="text-lg font-bold">Arsipkan workspace?</h3>
                  <p class="mt-1 text-sm leading-6 text-text-muted">
                    Workspace dan seluruh datanya akan dipindahkan ke Archive. Data baru dihapus
                    permanen oleh background queue setelah satu tahun jika tidak di-restore.
                  </p>
                </div>
              </div>

              <label class="mt-5 block">
                <span class="mb-2 block text-sm text-text-muted">
                  Ketik <strong class="text-text-default">{deletingWorkspace.name}</strong> untuk melanjutkan.
                </span>
                <input
                  class="w-full rounded-md border border-border-default px-3 py-2 text-sm focus:border-danger focus:outline-none"
                  bind:value={deleteConfirmation}
                  autocomplete="off"
                  aria-label="Konfirmasi nama workspace"
                />
              </label>

              {#if workspaceError}
                <p class="mt-3 text-xs text-danger" role="alert">{workspaceError}</p>
              {/if}

              <div class="mt-6 flex justify-end gap-2">
                <button
                  type="button"
                  class="rounded-md border border-border-default px-3 py-2 text-sm"
                  onclick={closeWorkspaceDelete}
                  disabled={workspaceDeleting}>Batal</button
                >
                <button
                  type="submit"
                  class="rounded-md bg-danger px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={workspaceDeleting || deleteConfirmation !== deletingWorkspace.name}
                >
                  {workspaceDeleting ? 'Mengarsipkan…' : 'Arsipkan Workspace'}
                </button>
              </div>
            </form>
          </div>
        {/if}

        {#if purgingWorkspace}
          <div
            class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
            role="presentation"
            onclick={(event) => event.currentTarget === event.target && closeWorkspacePurge()}
          >
            <form
              class="w-full max-w-md rounded-lg bg-card-bg p-6 shadow-xl"
              onsubmit={(event) => {
                event.preventDefault();
                void purgeWorkspace();
              }}
            >
              <div class="flex items-start gap-3">
                <span
                  class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-danger-light text-danger"
                  aria-hidden="true"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                    class="h-5 w-5"
                  >
                    <path d="M3 6h18" />
                    <path d="M8 6V4h8v2" />
                    <path d="M19 6l-1 14H6L5 6" />
                    <path d="M10 10v6M14 10v6" />
                  </svg>
                </span>
                <div>
                  <h3 class="text-lg font-bold">Hapus workspace permanen?</h3>
                  <p class="mt-1 text-sm leading-6 text-text-muted">
                    Seluruh data workspace akan dihapus oleh background queue dan tidak dapat
                    di-restore kembali.
                  </p>
                </div>
              </div>

              <label class="mt-5 block">
                <span class="mb-2 block text-sm text-text-muted">
                  Ketik <strong class="text-text-default">{purgingWorkspace.name}</strong> untuk melanjutkan.
                </span>
                <input
                  class="w-full rounded-md border border-border-default px-3 py-2 text-sm focus:border-danger focus:outline-none"
                  bind:value={purgeConfirmation}
                  autocomplete="off"
                  aria-label="Konfirmasi nama workspace untuk penghapusan permanen"
                />
              </label>

              {#if workspaceError}
                <p class="mt-3 text-xs text-danger" role="alert">{workspaceError}</p>
              {/if}

              <div class="mt-6 flex justify-end gap-2">
                <button
                  type="button"
                  class="rounded-md border border-border-default px-3 py-2 text-sm"
                  onclick={closeWorkspacePurge}
                  disabled={workspacePurging}>Batal</button
                >
                <button
                  type="submit"
                  class="rounded-md bg-danger px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={workspacePurging || purgeConfirmation !== purgingWorkspace.name}
                >
                  {workspacePurging ? 'Mengantrekan…' : 'Hapus Permanen'}
                </button>
              </div>
            </form>
          </div>
        {/if}
      {:else if activeSection === 'number-formats'}
        <h2 class="text-lg font-bold">Format Kode Jurnal & Transaksi</h2>
        <p class="mt-1 text-sm text-text-muted">
          Atur format nomor otomatis untuk workspace aktif.
        </p>

        {#if !isAdmin}
          <div
            class="mt-6 rounded-md border border-border-soft bg-page-bg p-4 text-sm text-text-muted"
          >
            Anda tidak memiliki izin untuk mengubah format kode workspace.
          </div>
        {:else if !workspaceRecords.some((item) => item.id === tenant.id)}
          <div
            class="mt-6 rounded-md border border-dashed border-border-default bg-page-bg p-5 text-sm text-text-muted"
          >
            Workspace aktif belum tersedia. Pilih workspace terlebih dahulu.
          </div>
        {:else}
          <div class="mt-6 rounded-lg border border-border-soft bg-page-bg p-4">
            <p class="text-xs text-text-muted">
              Gunakan token <code>{'{tahun}'}</code>, <code>{'{bulan}'}</code>,
              <code>{'{numbering}'}</code>, dan <code>{'{tipe_jurnal}'}</code>.
            </p>
            <div class="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
              <div class="block">
                <span class="mb-1 block text-sm font-semibold">Kode transaksi — Input</span>
                <FormatTokenInput
                  value={transactionNumberFormat}
                  onChange={(value) => (transactionNumberFormat = value)}
                  placeholder={'TRX/{tahun}/{bulan}/{numbering}'}
                />
                <span class="mt-2 block text-xs text-text-muted">Tag tersedia:</span>
                <div class="mt-1 flex flex-wrap gap-1.5">
                  {#each formatTags as tag}
                    <button
                      type="button"
                      draggable="true"
                      class="rounded border border-primary/30 bg-primary-light px-2 py-1 font-mono text-xs text-primary-active hover:border-primary"
                      ondragstart={(event) => startFormatTagDrag(event, tag)}>{tag}</button
                    >
                  {/each}
                </div>
                <div class="mt-4 block max-w-56">
                  <span class="mb-1 block text-xs font-semibold text-text-muted"
                    >Nilai awal increment</span
                  >
                  <input
                    type="number"
                    min="1"
                    step="1"
                    bind:value={transactionNumberStart}
                    aria-label="Nilai awal increment transaksi"
                    class="w-full rounded-md border border-border-default bg-card-bg px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div class="block">
                <span class="mb-1 block text-sm font-semibold">Kode transaksi — Preview</span>
                <div
                  class="rounded-md border border-border-default bg-card-bg px-3 py-2 font-mono text-sm text-primary-active"
                >
                  {formatNumberPreview(transactionNumberFormat, 'internal', transactionNumberStart)}
                </div>
              </div>
            </div>

            <div class="mt-6 border-b border-border-default">
              <div class="flex flex-wrap gap-1" role="tablist" aria-label="Tipe jurnal">
                {#each journalTypeOptions as journalTypeOption (journalTypeOption.value)}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeJournalFormatType === journalTypeOption.value}
                    class="rounded-t-md px-3 py-2 text-sm font-semibold {activeJournalFormatType ===
                    journalTypeOption.value
                      ? 'border border-b-0 border-border-default bg-card-bg text-primary-active'
                      : 'text-text-muted hover:bg-card-bg hover:text-primary-active'}"
                    onclick={() => (activeJournalFormatType = journalTypeOption.value)}
                  >
                    {journalTypeOption.label}
                  </button>
                {/each}
              </div>
            </div>

            <div class="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
              <div class="block">
                <span class="mb-1 block text-sm font-semibold"
                  >{journalTypeOptions.find((item) => item.value === activeJournalFormatType)
                    ?.label} — Input</span
                >
                <FormatTokenInput
                  value={journalNumberFormats[activeJournalFormatType] ?? ''}
                  onChange={(value) => updateJournalFormat(activeJournalFormatType, value)}
                  placeholder={'JU/{tahun}/{bulan}/{numbering}'}
                />
                <span class="mt-2 block text-xs text-text-muted">Tag tersedia:</span>
                <div class="mt-1 flex flex-wrap gap-1.5">
                  {#each formatTags as tag}
                    <button
                      type="button"
                      draggable="true"
                      class="rounded border border-primary/30 bg-primary-light px-2 py-1 font-mono text-xs text-primary-active hover:border-primary"
                      ondragstart={(event) => startFormatTagDrag(event, tag)}>{tag}</button
                    >
                  {/each}
                </div>
                <div class="mt-4 block max-w-56">
                  <span class="mb-1 block text-xs font-semibold text-text-muted"
                    >Nilai awal increment</span
                  >
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={journalNumberStarts[activeJournalFormatType] ?? 1}
                    oninput={(event) => {
                      const value = Number((event.currentTarget as HTMLInputElement).value);
                      journalNumberStarts = {
                        ...journalNumberStarts,
                        [activeJournalFormatType]: Math.max(1, value || 1),
                      };
                    }}
                    aria-label={`Nilai awal increment ${activeJournalFormatType}`}
                    class="w-full rounded-md border border-border-default bg-card-bg px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div class="block">
                <span class="mb-1 block text-sm font-semibold"
                  >{journalTypeOptions.find((item) => item.value === activeJournalFormatType)
                    ?.label} — Preview</span
                >
                <div
                  class="rounded-md border border-border-default bg-card-bg px-3 py-2 font-mono text-sm text-primary-active"
                >
                  {formatNumberPreview(
                    journalNumberFormats[activeJournalFormatType] ?? '',
                    'internal',
                    journalNumberStarts[activeJournalFormatType] ?? 1,
                  )}
                </div>
              </div>
            </div>

            {#if workspaceError}
              <p class="mt-3 text-xs text-danger" role="alert">{workspaceError}</p>
            {/if}
            {#if savedMessage}
              <p class="mt-3 text-xs text-paid" role="status">{savedMessage}</p>
            {/if}

            <div class="mt-5 flex justify-end">
              <button
                type="button"
                class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-active disabled:opacity-50"
                onclick={() => void saveNumberFormats()}
                disabled={numberFormatSaving}
              >
                {numberFormatSaving ? 'Menyimpan…' : 'Simpan format'}
              </button>
            </div>
          </div>
        {/if}
      {:else if activeSection === 'entity-profile'}
        <div class="flex items-start justify-between gap-4">
          <div>
            <h2 class="text-lg font-bold">Entity Profile</h2>
            <p class="mt-1 text-sm text-text-muted">
              Kelola identitas legal dan informasi kontak untuk workspace aktif.
            </p>
          </div>
          {#if editingWorkspace}
            <span
              class="rounded-full bg-primary-light px-3 py-1 text-xs font-semibold text-primary-active"
            >
              {editingWorkspace.name}
            </span>
          {/if}
        </div>

        {#if !isAdmin}
          <div
            class="mt-6 rounded-md border border-border-soft bg-page-bg p-4 text-sm text-text-muted"
          >
            Anda tidak memiliki izin untuk mengubah Entity Profile workspace ini.
          </div>
        {:else if !editingWorkspace}
          <div
            class="mt-6 rounded-md border border-dashed border-border-default bg-page-bg p-5 text-sm text-text-muted"
          >
            Workspace aktif belum tersedia. Pilih workspace terlebih dahulu.
          </div>
        {:else}
          <form
            class="mt-6 space-y-5"
            onsubmit={(event) => {
              event.preventDefault();
              void saveWorkspace();
            }}
          >
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label class="block">
                <span class="mb-1 block text-sm font-semibold">Nama workspace</span>
                <input
                  class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
                  bind:value={workspaceName}
                  required
                />
              </label>
              <label class="block">
                <span class="mb-1 block text-sm font-semibold">Kode workspace</span>
                <input
                  class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
                  bind:value={workspaceCode}
                  placeholder="Opsional"
                />
              </label>
            </div>
            <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label class="block">
                <span class="mb-1 block text-sm font-semibold">
                  Logo entitas
                  <span class="font-normal text-text-muted"
                    >(Standar kop surat PDF: {logoSize}px × {logoSize}px)</span
                  >
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
                  onchange={selectLogo}
                />
                <span class="mt-1 block text-xs text-text-muted"
                  >PNG, JPG, WEBP, atau SVG — maksimal 5 MB.</span
                >
              </label>
              <div
                class="flex h-full items-center gap-1 self-stretch rounded-md border border-border-soft bg-page-bg px-1.5 py-0 md:col-start-2"
              >
                <button
                  type="button"
                  class="flex shrink-0 items-center justify-center overflow-hidden rounded-md border border-border-default bg-card-bg text-xs font-semibold text-text-muted hover:border-primary"
                  style={`width: ${logoSize / 2}px; height: ${logoSize / 2}px`}
                  onclick={() => (logoPreviewOpen = true)}
                  aria-label="Perbesar preview logo"
                >
                  {#if logoPreviewUrl || editingWorkspace.logo_url}
                    <img
                      src={logoPreviewUrl ?? editingWorkspace.logo_url ?? ''}
                      alt="Logo entitas"
                      class="h-full w-full object-contain"
                    />
                  {:else}
                    Logo
                  {/if}
                </button>
                <p class="text-xs text-text-muted">
                  Logo ini akan ditempatkan di kop surat saat neraca atau laporan lain diunduh
                  sebagai PDF.
                </p>
              </div>
            </div>
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label class="block">
                <span class="mb-1 block text-sm font-semibold">Bentuk usaha</span>
                <input
                  class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
                  bind:value={profileLegalForm}
                  placeholder="PT, CV, Firma"
                />
              </label>
              <label class="block">
                <span class="mb-1 block text-sm font-semibold">Nama direktur</span>
                <input
                  class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
                  bind:value={profileDirector}
                />
              </label>
              <label class="block">
                <span class="mb-1 block text-sm font-semibold">NPWP</span>
                <input
                  class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
                  bind:value={profileNpwp}
                />
              </label>
              <label class="block">
                <span class="mb-1 block text-sm font-semibold">NIB</span>
                <input
                  class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
                  bind:value={profileNib}
                />
              </label>
              <label class="block">
                <span class="mb-1 block text-sm font-semibold">Telepon</span>
                <input
                  class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
                  bind:value={profilePhone}
                />
              </label>
              <label class="block">
                <span class="mb-1 block text-sm font-semibold">Email perusahaan</span>
                <input
                  type="email"
                  class="w-full rounded-md border border-border-default px-3 py-2 text-sm"
                  bind:value={profileEmail}
                />
              </label>
            </div>
            <label class="block">
              <span class="mb-1 block text-sm font-semibold">Alamat perusahaan</span>
              <textarea
                class="min-h-24 w-full rounded-md border border-border-default px-3 py-2 text-sm"
                bind:value={profileAddress}
              ></textarea>
            </label>
            <label class="flex items-center gap-2 text-sm">
              <input type="checkbox" bind:checked={workspaceActive} />
              Workspace aktif
            </label>
            {#if workspaceError}<p class="text-xs text-danger" role="alert">
                {workspaceError}
              </p>{/if}
            <div class="flex justify-end">
              <button
                type="submit"
                class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                disabled={workspaceSaving}
              >
                {workspaceSaving ? 'Menyimpan…' : 'Simpan Entity Profile'}
              </button>
            </div>
          </form>
        {/if}
        {#if logoPreviewOpen && (logoPreviewUrl || editingWorkspace?.logo_url)}
          <div
            class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6"
            role="presentation"
            onclick={(event) => event.currentTarget === event.target && (logoPreviewOpen = false)}
          >
            <div
              class="relative max-h-[85vh] max-w-[85vw] rounded-xl bg-card-bg p-5 shadow-2xl"
              role="dialog"
              aria-modal="true"
              aria-label="Preview logo"
            >
              <button
                type="button"
                class="absolute right-2 top-2 rounded-full bg-card-bg px-2 py-1 text-lg text-text-muted shadow hover:text-text-default"
                onclick={() => (logoPreviewOpen = false)}
                aria-label="Tutup preview logo"
              >
                ×
              </button>
              <img
                src={logoPreviewUrl ?? editingWorkspace?.logo_url ?? ''}
                alt="Preview logo entitas"
                class="max-h-[75vh] max-w-[80vw] object-contain"
              />
            </div>
          </div>
        {/if}
      {:else if activeSection === 'notification'}
        <h2 class="text-lg font-bold">Notification</h2>
        <p class="mt-1 text-sm text-text-muted">Atur pemberitahuan yang ingin ditampilkan.</p>
        <div
          class="mt-6 rounded-md border border-border-soft bg-page-bg p-4 text-sm text-text-muted"
        >
          Pengaturan notifikasi akan tersedia pada tahap berikutnya.
        </div>
      {:else if activeSection === 'cron' && canManageCron}
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 class="text-lg font-bold">Cron &amp; Scheduler</h2>
            <p class="mt-1 text-sm text-text-muted">
              Pantau apakah scheduler Laravel aktif dan apakah job penghapusan otomatis berhasil.
            </p>
          </div>
          <button
            type="button"
            class="rounded-md border border-border-default px-3 py-2 text-sm font-semibold hover:border-primary hover:text-primary disabled:opacity-50"
            onclick={() => void loadSchedulerHealth()}
            disabled={schedulerLoading}
            data-testid="refresh-scheduler-status"
          >
            {schedulerLoading ? 'Memuat…' : 'Muat ulang'}
          </button>
        </div>

        {#if schedulerError}
          <p
            class="mt-5 rounded-md border border-danger/30 bg-danger-light p-3 text-sm text-danger"
            role="alert"
          >
            {schedulerError}
          </p>
        {:else if schedulerLoading && !schedulerHealth}
          <p class="mt-5 text-sm text-text-muted">Memuat status scheduler…</p>
        {:else if schedulerHealth}
          <div
            class="mt-5 rounded-lg border {schedulerHealth.scheduler.healthy
              ? 'border-paid/30 bg-paid-light'
              : 'border-danger/30 bg-danger-light'} p-4"
          >
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 class="text-sm font-semibold">Heartbeat scheduler</h3>
                <p class="mt-1 text-xs text-text-muted">
                  Terakhir terdeteksi: {schedulerTime(schedulerHealth.scheduler.last)}
                </p>
              </div>
              <span
                class="rounded-full px-3 py-1 text-xs font-bold {schedulerHealth.scheduler.healthy
                  ? 'bg-paid text-white'
                  : 'bg-danger text-white'}"
              >
                {schedulerHealth.scheduler.healthy ? 'Aktif' : 'Tidak terdeteksi'}
              </span>
            </div>
            {#if !schedulerHealth.scheduler.healthy}
              <p class="mt-3 text-sm text-danger">
                Pasang cron OS berikut setiap menit. Scheduler Laravel yang tidak berjalan tidak
                akan mengeksekusi job harian.
              </p>
            {/if}
            <div class="mt-4 rounded-md border border-border-default bg-card-bg p-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 class="text-xs font-semibold text-text-default">Perintah cron</h4>
                  <p class="mt-1 text-xs text-text-muted">
                    Direktori Akunta terdeteksi otomatis dari server.
                  </p>
                </div>
                <button
                  type="button"
                  class="rounded-md border border-border-default px-3 py-1.5 text-xs font-semibold text-text-default hover:bg-page-bg"
                  onclick={() => void copySchedulerCommand()}
                  data-testid="copy-scheduler-command"
                >
                  {schedulerCommandCopied ? 'Tersalin' : 'Copy'}
                </button>
              </div>
              <code
                class="mt-3 block overflow-x-auto whitespace-pre rounded bg-page-bg p-2 text-[11px] text-text-default"
                data-testid="scheduler-command">{schedulerHealth.scheduler.cron_command}</code
              >
              <p class="mt-2 text-xs text-text-muted">
                Direktori: <code class="break-all"
                  >{schedulerHealth.scheduler.working_directory}</code
                >
              </p>
            </div>
          </div>

          <div class="mt-5 grid gap-3">
            {#each schedulerHealth.tasks as task (task.key)}
              <article
                class="rounded-lg border border-border-soft bg-page-bg p-4"
                data-testid={`scheduler-task-${task.key}`}
              >
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 class="text-sm font-semibold">{task.label}</h3>
                    <p class="mt-1 text-xs text-text-muted">{task.schedule}</p>
                  </div>
                  <span
                    class="rounded-full px-2.5 py-1 text-xs font-bold {schedulerTaskClass(
                      task.status,
                    )}"
                  >
                    {schedulerTaskLabel(task.status)}
                  </span>
                </div>
                <div class="mt-3 grid gap-2 text-xs text-text-muted sm:grid-cols-2">
                  <div>
                    <span class="font-semibold text-text-default">Eksekusi terakhir:</span>
                    {schedulerTime(task.last_run?.finished_at ?? task.last_run?.started_at ?? null)}
                  </div>
                  <div>
                    <span class="font-semibold text-text-default">Berhasil terakhir:</span>
                    {schedulerTime(task.last_success?.finished_at ?? null)}
                  </div>
                </div>
                {#if task.last_failure}
                  <div
                    class="mt-3 rounded-md border border-danger/20 bg-danger-light p-3 text-xs text-danger"
                  >
                    Gagal pada {schedulerTime(
                      task.last_failure.finished_at ?? task.last_failure.started_at,
                    )}.
                    {#if task.last_failure.exception}
                      <pre class="mt-2 max-h-24 overflow-auto whitespace-pre-wrap font-mono">{task
                          .last_failure.exception}</pre>
                    {/if}
                  </div>
                {/if}
              </article>
            {/each}
          </div>

          <div class="mt-6">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <h3 class="text-sm font-semibold">Aktivitas scheduler terbaru</h3>
              {#if schedulerHealth.recent_runs.length > 0}
                <TableSearch table={schedulerRunsTable} />
              {/if}
            </div>
            {#if schedulerHealth.recent_runs.length === 0}
              <p class="mt-2 text-sm text-text-muted">
                Belum ada eksekusi scheduler yang tercatat.
              </p>
            {:else}
              <div class="mt-3 overflow-x-auto rounded-lg border border-border-default">
                <table class="ak-table min-w-[680px] text-xs">
                  <thead>
                    <tr>
                      <SortTh
                        table={schedulerRunsTable}
                        field={(run) => run.finished_at ?? run.started_at}
                        name="time">Waktu</SortTh
                      >
                      <SortTh table={schedulerRunsTable} field="command">Command</SortTh>
                      <SortTh
                        table={schedulerRunsTable}
                        field={(run) =>
                          run.failed ? 'Gagal' : run.finished_at ? 'Berhasil' : 'Berjalan'}
                        name="status">Status</SortTh
                      >
                      <SortTh
                        table={schedulerRunsTable}
                        field={(run) => run.exception ?? run.output}
                        name="message">Pesan</SortTh
                      >
                    </tr>
                  </thead>
                  <tbody>
                    {#each schedulerRunsTable.rows as run (run.id)}
                      <tr>
                        <td>{schedulerTime(run.finished_at ?? run.started_at)}</td>
                        <td class="font-mono">{run.command}</td>
                        <td>
                          <span
                            class="rounded-full px-2 py-1 font-semibold {run.failed
                              ? 'bg-danger-light text-danger'
                              : 'bg-paid-light text-paid'}"
                          >
                            {run.failed ? 'Gagal' : run.finished_at ? 'Berhasil' : 'Berjalan'}
                          </span>
                        </td>
                        <td class="max-w-sm whitespace-pre-wrap text-danger"
                          >{run.exception ?? run.output ?? '—'}</td
                        >
                      </tr>
                    {/each}
                  </tbody>
                </table>
                <TablePager table={schedulerRunsTable} label="Navigasi aktivitas scheduler" />
              </div>
            {/if}
          </div>
        {/if}
      {:else if activeSection === 'fake-data' && showFakeDataSettings}
        <h2 class="text-lg font-bold">Pulihkan Data Demo PT. Fake Data</h2>
        <p class="mt-1 text-sm text-text-muted">
          Gunakan PT. Fake Data untuk latihan dan mengulang uji coba bug. Pulihkan data demo bawaan
          yang diubah atau dihapus agar dapat digunakan kembali.
        </p>
        <div
          class="mt-5 rounded-md border border-border-default bg-page-bg p-4 text-sm text-text-default"
        >
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <strong>Kembalikan data latihan bawaan</strong>
                <span
                  class="rounded-full border border-border-default bg-card-bg px-2.5 py-1 text-xs font-semibold text-text-muted"
                  data-testid="demo-dataset-version"
                >
                  {fakeDataset?.label ?? 'Demo 2026'} · v{fakeDataset?.version ?? 'legacy'}
                </span>
              </div>
              <p class="mt-2 leading-6">
                Pemulihan membangun ulang akun, jurnal Intern/Fiskal, template, dan data contoh
                bawaan. Perubahan pada data demo akan diganti. Data tambahan yang dibuat manual
                tetap disimpan, sehingga workspace tidak selalu persis sama dengan kondisi sebelum
                latihan.
              </p>
            </div>
            <button
              type="button"
              class="shrink-0 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-white hover:bg-primary-active disabled:opacity-50"
              onclick={previewDatasetReset}
              disabled={resetPreviewLoading || resetBusy}
              data-testid="preview-demo-reset"
            >
              {resetPreviewLoading ? 'Menyiapkan ringkasan…' : 'Pulihkan Data Demo'}
            </button>
          </div>
        </div>
        <p class="mt-3 text-sm text-text-muted" data-testid="demo-last-restored">
          {#if fakeDataset?.last_restored_at}
            Terakhir dipulihkan {formatDateTime(
              fakeDataset.last_restored_at,
            )}{fakeDataset.last_restored_by ? ` oleh ${fakeDataset.last_restored_by}` : ''}.
            Tercatat di audit trail.
          {:else}
            Riwayat pemulihan akan ditampilkan setelah pemulihan pertama.
          {/if}
        </p>
        <div class="mt-4 grid gap-3 sm:grid-cols-3">
          <div class="rounded-md border border-border-soft bg-card-bg p-3">
            <p class="text-xs font-semibold uppercase tracking-wide text-text-muted">Periode</p>
            <p class="mt-1 text-sm font-bold">Dapat dikelola untuk latihan</p>
          </div>
          <div class="rounded-md border border-border-soft bg-card-bg p-3">
            <p class="text-xs font-semibold uppercase tracking-wide text-text-muted">Jurnal</p>
            <p class="mt-1 text-sm font-bold">Dapat diedit sesuai izin dan status</p>
          </div>
          <div class="rounded-md border border-border-soft bg-card-bg p-3">
            <p class="text-xs font-semibold uppercase tracking-wide text-text-muted">Pemulihan</p>
            <p class="mt-1 text-sm font-bold">Data demo bawaan &amp; audit trail</p>
          </div>
        </div>
        {#if resetPreview}
          <div
            class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            role="presentation"
            onclick={(event) =>
              event.currentTarget === event.target && !resetBusy && (resetPreview = null)}
          >
            <div
              class="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-card-bg p-6 shadow-2xl"
              role="dialog"
              aria-modal="true"
              aria-labelledby="reset-demo-title"
              data-testid="demo-reset-dialog"
            >
              <div class="flex items-start justify-between gap-3">
                <div>
                  <h3 id="reset-demo-title" class="mt-1 text-xl font-bold">
                    Konfirmasi Pemulihan Data Demo
                  </h3>
                  <p class="mt-2 text-sm leading-6 text-text-muted">
                    Data demo bawaan PT. Fake Data akan dibangun ulang ke {resetPreview.dataset_label}
                    versi {resetPreview.target_version}. Perubahan pada data demo akan diganti. Data
                    tambahan yang dibuat manual tetap disimpan. Pemulihan dicatat di audit trail.
                  </p>
                </div>
                <button
                  type="button"
                  class="rounded-md px-2 py-1 text-xl text-text-muted hover:bg-page-bg"
                  onclick={() => (resetPreview = null)}
                  disabled={resetBusy}
                  aria-label="Tutup ringkasan pemulihan">×</button
                >
              </div>

              <div class="mt-5 grid gap-3 sm:grid-cols-3">
                <div class="rounded-md bg-page-bg p-3">
                  <p class="text-xs text-text-muted">Versi saat ini</p>
                  <p class="mt-1 font-bold">v{resetPreview.current_version}</p>
                </div>
                <div class="rounded-md bg-page-bg p-3">
                  <p class="text-xs text-text-muted">Versi tujuan</p>
                  <p class="mt-1 font-bold">v{resetPreview.target_version}</p>
                </div>
                <div class="rounded-md bg-page-bg p-3">
                  <p class="text-xs text-text-muted">Data demo yang ditinjau</p>
                  <p class="mt-1 font-bold">{resetPreview.managed_records.total}</p>
                </div>
              </div>

              <div class="mt-5 grid gap-5 md:grid-cols-2">
                <div>
                  <h4 class="text-sm font-semibold">Data demo yang dibangun ulang</h4>
                  <div class="mt-2 space-y-1.5">
                    {#each Object.entries(resetPreview.managed_records.groups) as [key, count]}
                      <div class="flex justify-between rounded-md bg-page-bg px-3 py-2 text-sm">
                        <span>{fakeGroupLabel(key)}</span><strong>{count}</strong>
                      </div>
                    {/each}
                  </div>
                </div>
                <div>
                  <h4 class="text-sm font-semibold">Data tambahan yang tetap disimpan</h4>
                  <div class="mt-2 space-y-1.5">
                    {#each Object.entries(resetPreview.preserved_manual_records) as [key, count]}
                      <div class="flex justify-between rounded-md bg-page-bg px-3 py-2 text-sm">
                        <span>{fakeGroupLabel(key)}</span><strong>{count}</strong>
                      </div>
                    {/each}
                  </div>
                </div>
              </div>

              {#if resetPreview.managed_records.stale_markers > 0}
                <p
                  class="mt-4 rounded-md border border-border-default bg-page-bg p-3 text-sm text-text-default"
                >
                  {resetPreview.managed_records.stale_markers} catatan data demo sudah terhapus. Data
                  contoh yang hilang akan dibuat kembali dari data bawaan.
                </p>
              {/if}
              {#if resetPreview.managed_records.trashed_journals}
                <p class="mt-3 text-sm text-text-muted">
                  Termasuk {resetPreview.managed_records.trashed_journals} jurnal demo di Trashed. Jurnal
                  tersebut akan diganti dengan jurnal contoh bawaan.
                </p>
              {/if}
              {#if fakeDataFailed && fakeDataMessage}
                <div
                  class="mt-4 rounded-md border border-danger/30 bg-danger-light p-3 text-sm text-danger"
                  role="alert"
                  data-testid="demo-restore-error"
                >
                  <p>{fakeDataMessage}</p>
                  {#if resetPreviewExpired}<button
                      type="button"
                      class="mt-2 font-semibold underline"
                      disabled={resetPreviewLoading}
                      onclick={previewDatasetReset}>Perbarui Ringkasan</button
                    >{/if}
                </div>
              {/if}

              <label class="mt-5 block">
                <span class="text-sm font-semibold">
                  Ketik <code class="rounded bg-page-bg px-1.5 py-0.5"
                    >{resetPreview.confirmation_phrase}</code
                  >
                  untuk mengonfirmasi
                </span>
                <input
                  class="mt-2 w-full rounded-md border border-border-default px-3 py-2 text-sm"
                  bind:value={resetConfirmation}
                  autocomplete="off"
                  data-testid="demo-reset-confirmation"
                />
              </label>

              <div class="mt-6 flex justify-end gap-2">
                <button
                  type="button"
                  class="rounded-md border border-border-default px-4 py-2 text-sm font-semibold"
                  onclick={() => (resetPreview = null)}
                  disabled={resetBusy}>Batal</button
                >
                <button
                  type="button"
                  class="rounded-md bg-danger px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  onclick={resetNativeDataset}
                  disabled={resetBusy ||
                    resetPreviewExpired ||
                    resetConfirmation !== resetPreview.confirmation_phrase}
                  data-testid="execute-demo-reset"
                >
                  {resetBusy ? 'Memulihkan data demo…' : 'Pulihkan Sekarang'}
                </button>
              </div>
            </div>
          </div>
        {/if}
        {#if fakeDataMessage && !resetPreview}<p
            class="mt-4 text-sm {fakeDataFailed ? 'text-danger' : 'text-paid'}"
            role={fakeDataFailed ? 'alert' : 'status'}
            data-testid="demo-restore-result"
          >
            {fakeDataMessage}
          </p>{/if}
      {:else if activeSection === 'permissions'}
        <PermissionManagement />
      {:else if activeSection === 'users'}
        <h2 class="text-lg font-bold">User &amp; Roles</h2>
        <p class="mt-1 text-sm text-text-muted">
          Identitas user berasal dari Ecopa; role akuntansi ditentukan per entitas di Akunta.
        </p>
        <p class="mt-1 text-sm text-text-muted">
          Impersonation tersedia untuk user aktif dengan role yang sama atau lebih rendah.
        </p>
        <div
          class="mt-6 rounded-md border border-border-soft bg-page-bg p-4 text-sm text-text-muted"
        >
          User berasal dari Ecopa dengan level Admin atau User. Admin Aplikasi Akunta menentukan
          role akuntansi setiap user; pencabutan user di Ecopa menonaktifkan akses tanpa menghapus
          data historis yang pernah diinput.
        </div>
        {#if !isAdmin}
          <p
            class="mt-4 rounded-md border border-warning bg-warning-light p-3 text-sm text-warning"
          >
            Hanya Admin Aplikasi Akunta yang dapat mengubah role.
          </p>
        {:else if roleManagementLoading && !roleManagement}
          <p class="mt-5 text-sm text-text-muted">Memuat user dan role…</p>
        {:else}
          <div class="mt-6">
            <div
              class="flex items-end gap-1 overflow-x-auto border-b border-border-default"
              role="group"
              aria-label="Manajemen user workspace"
            >
              <button
                id="assigned-users-tab"
                type="button"
                aria-pressed={userManagementTab === 'assigned'}
                class={`inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${userManagementTab === 'assigned' ? 'border-primary text-primary' : 'border-transparent text-text-muted hover:border-border-default hover:text-text-default'}`}
                onclick={() => {
                  userManagementTab = 'assigned';
                  closeUserAssignmentForm();
                }}
              >
                Assigned User
                <span class="ak-pill bg-primary-light text-primary">
                  {roleManagement?.users.length ?? 0}
                </span>
              </button>
              <button
                id="available-users-tab"
                type="button"
                aria-pressed={userManagementTab === 'available'}
                class={`inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${userManagementTab === 'available' ? 'border-primary text-primary' : 'border-transparent text-text-muted hover:border-border-default hover:text-text-default'}`}
                onclick={() => (userManagementTab = 'available')}
              >
                Available User
                <span class="ak-pill bg-page-bg text-text-muted">
                  {roleManagement?.unassigned_users.length ?? 0}
                </span>
              </button>
            </div>

            {#if userManagementTab === 'assigned'}
              <section id="assigned-users-panel" class="mt-4" aria-labelledby="assigned-users-tab">
                <div class="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h3 class="text-sm font-semibold text-text-default">User di workspace ini</h3>
                    <p class="mt-1 text-xs text-text-muted">
                      Atur role Akunta dan akses impersonation untuk workspace aktif.
                    </p>
                  </div>
                  <TableSearch table={assignedUsersTable} />
                </div>
                <div class="mt-3 overflow-x-auto rounded-lg border border-border-default">
                  <table class="ak-table min-w-[760px]">
                    <thead>
                      <tr>
                        <SortTh table={assignedUsersTable} field="name">User</SortTh>
                        <SortTh
                          table={assignedUsersTable}
                          field={(user) => user.ecopa_role ?? 'user'}
                          name="ecopa_role">Level Ecopa</SortTh
                        >
                        <SortTh table={assignedUsersTable} field="role_name">Role Akunta</SortTh>
                        <SortTh
                          table={assignedUsersTable}
                          field={(user) => Boolean(user.disabled_at)}
                          name="disabled">Status</SortTh
                        >
                        <th>Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {#each assignedUsersTable.rows as managedUser (managedUser.assignment_id)}
                        <tr>
                          <td>
                            <p class="font-semibold text-text-default">{managedUser.name}</p>
                            <p class="text-xs text-text-muted">{managedUser.email}</p>
                          </td>
                          <td>
                            <span class="ak-pill bg-primary-light text-primary">
                              {managedUser.ecopa_role ?? 'user'}
                            </span>
                          </td>
                          <td>
                            <select
                              class="min-w-48 rounded-md border border-border-default bg-card-bg px-3 py-2 text-sm"
                              value={managedUser.role_id ?? ''}
                              disabled={!managedUser.can_update_role ||
                                roleManagementSaving === managedUser.assignment_id ||
                                !!managedUser.disabled_at}
                              onchange={(event) =>
                                updateManagedRole(
                                  managedUser.assignment_id,
                                  (event.currentTarget as HTMLSelectElement).value,
                                )}
                              aria-label={`Role Akunta untuk ${managedUser.name}`}
                            >
                              <option value="">Belum diberi role</option>
                              {#if managedUser.role_id && !roleManagement?.roles.some((role) => role.id === managedUser.role_id)}
                                <option value={managedUser.role_id} disabled>
                                  {managedUser.role_name ??
                                    managedUser.role_code ??
                                    'Role tidak tersedia'}
                                </option>
                              {/if}
                              {#each roleManagement?.roles ?? [] as role (role.id)}
                                <option value={role.id}>{role.name}</option>
                              {/each}
                            </select>
                            {#if !managedUser.can_update_role}
                              <p class="mt-1 text-xs text-text-muted">
                                {managedUser.role_code === 'super_admin'
                                  ? 'Role Anda tidak dapat diubah.'
                                  : managedUser.role_code === 'admin'
                                    ? 'Role Anda hanya dapat diubah oleh Super Admin.'
                                    : 'Role Anda hanya dapat diubah oleh admin lain.'}
                              </p>
                            {/if}
                          </td>
                          <td>
                            <span
                              class="ak-pill {managedUser.disabled_at
                                ? 'bg-danger-light text-danger'
                                : 'bg-paid-light text-paid'}"
                            >
                              {managedUser.disabled_at ? 'Dinonaktifkan Ecopa' : 'Aktif'}
                            </span>
                          </td>
                          <td>
                            {#if managedUser.can_impersonate && !auth.user?.is_impersonating}
                              <button
                                type="button"
                                class="rounded-md border border-primary/30 px-3 py-1.5 text-sm font-semibold text-primary transition hover:bg-primary-light disabled:opacity-50"
                                onclick={() => impersonateManagedUser(managedUser.assignment_id)}
                                disabled={roleManagementSaving === managedUser.assignment_id}
                              >
                                {roleManagementSaving === managedUser.assignment_id
                                  ? 'Memproses…'
                                  : 'Impersonate'}
                              </button>
                            {:else}
                              <span class="text-sm text-text-muted">—</span>
                            {/if}
                          </td>
                        </tr>
                      {:else}
                        <tr>
                          <td colspan="5" class="py-8 text-center text-text-muted">
                            Belum ada user yang di-assign ke workspace ini.
                          </td>
                        </tr>
                      {/each}
                    </tbody>
                  </table>
                  <TablePager table={assignedUsersTable} label="Navigasi user di workspace" />
                </div>
              </section>
            {:else}
              <section
                id="available-users-panel"
                class="mt-4"
                aria-labelledby="available-users-tab"
              >
                <div class="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h3 class="text-sm font-semibold text-text-default">User tersedia</h3>
                    <p class="mt-1 text-xs text-text-muted">
                      User Ecopa aktif yang belum di-assign ke workspace ini.
                    </p>
                  </div>
                  <span class="text-xs text-text-muted"
                    >Pilih Assign untuk menetapkan role Akunta.</span
                  >
                  <TableSearch table={availableUsersTable} />
                </div>

                <div class="mt-3 overflow-x-auto rounded-lg border border-border-default">
                  <table class="ak-table min-w-[640px]">
                    <thead>
                      <tr>
                        <SortTh table={availableUsersTable} field="name">User</SortTh>
                        <SortTh
                          table={availableUsersTable}
                          field={() => 'Ecopa user'}
                          name="ecopa_role">Level Ecopa</SortTh
                        >
                        <SortTh table={availableUsersTable} field="ecopa_user_id">ID Ecopa</SortTh>
                        <th class="text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {#each availableUsersTable.rows as availableUser (availableUser.user_id)}
                        <tr>
                          <td>
                            <p class="font-semibold text-text-default">{availableUser.name}</p>
                            <p class="text-xs text-text-muted">{availableUser.email}</p>
                          </td>
                          <td>
                            <span class="ak-pill bg-primary-light text-primary">Ecopa user</span>
                          </td>
                          <td class="text-xs text-text-muted">
                            {availableUser.ecopa_user_id ?? '—'}
                          </td>
                          <td class="text-right">
                            <button
                              type="button"
                              class="rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-white transition hover:bg-primary-active disabled:cursor-not-allowed disabled:opacity-60"
                              onclick={() => openUserAssignmentForm(availableUser)}
                              disabled={roleManagementLoading || !!roleManagementSaving}
                            >
                              Assign
                            </button>
                          </td>
                        </tr>
                      {:else}
                        <tr>
                          <td colspan="4" class="py-8 text-center text-text-muted">
                            Semua user Ecopa yang tersedia sudah di-assign ke workspace ini.
                          </td>
                        </tr>
                      {/each}
                    </tbody>
                  </table>
                  <TablePager table={availableUsersTable} label="Navigasi user tersedia" />
                </div>
              </section>
            {/if}
          </div>

          {#if userAssignmentFormOpen && selectedAvailableUser}
            <div
              class="fixed inset-0 z-40 bg-slate-950/35 backdrop-blur-[1px]"
              aria-hidden="true"
            ></div>
            <div
              class="fixed inset-0 z-50 flex items-center justify-center p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="assign-user-dialog-title"
              tabindex="-1"
            >
              <form
                class="w-full max-w-lg rounded-xl border border-border-default bg-card-bg p-5 shadow-xl"
                onsubmit={(event) => {
                  event.preventDefault();
                  void assignManagedUser();
                }}
              >
                <div class="flex items-start justify-between gap-4">
                  <div>
                    <h3 id="assign-user-dialog-title" class="text-base font-bold text-text-default">
                      Assign user ke workspace
                    </h3>
                    <p class="mt-1 text-sm text-text-muted">Tentukan role Akunta untuk user ini.</p>
                  </div>
                  <button
                    type="button"
                    class="rounded-md p-2 text-text-muted transition hover:bg-page-bg hover:text-text-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    onclick={closeUserAssignmentForm}
                    aria-label="Tutup popup assign user"
                  >
                    ×
                  </button>
                </div>

                <div class="mt-5 rounded-lg border border-border-soft bg-page-bg px-4 py-3">
                  <p class="font-semibold text-text-default">{selectedAvailableUser.name}</p>
                  <p class="mt-1 text-sm text-text-muted">{selectedAvailableUser.email}</p>
                </div>

                <label class="mt-5 block">
                  <span class="mb-1.5 block text-sm font-semibold text-text-default"
                    >Role Akunta</span
                  >
                  <select
                    class="w-full rounded-md border border-border-default bg-card-bg px-3 py-2.5 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                    bind:value={selectedAssignmentRoleId}
                    required
                  >
                    <option value="" disabled>Pilih role</option>
                    {#each roleManagement?.roles ?? [] as role (role.id)}
                      <option value={role.id}>{role.name}</option>
                    {/each}
                  </select>
                </label>

                <div class="mt-6 flex flex-wrap-reverse justify-end gap-3">
                  <button
                    type="button"
                    class="rounded-md px-3 py-2 text-sm font-semibold text-text-muted transition hover:bg-page-bg hover:text-text-default"
                    onclick={closeUserAssignmentForm}
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white transition hover:bg-primary-active disabled:cursor-wait disabled:opacity-60"
                    disabled={roleManagementSaving === 'new-assignment' ||
                      !selectedAssignmentRoleId}
                  >
                    {roleManagementSaving === 'new-assignment'
                      ? 'Menyimpan…'
                      : 'Assign ke workspace'}
                  </button>
                </div>
              </form>
            </div>
          {/if}
        {/if}
        {#if roleManagementMessage}
          <p class="mt-3 text-sm text-text-muted" role="status">{roleManagementMessage}</p>
        {/if}
      {:else if activeSection === 'branding' && platformOwner}
        <h2 class="text-lg font-bold">Branding</h2>
        <BrandingSettings />
      {:else if activeSection === 'coa-templates' && can('settings.coa_template.manage')}
        <OrganizationCoaTemplates />
      {:else}
        <h2 class="text-lg font-bold">Integration with Ecopa</h2>
        <p class="mt-1 text-sm text-text-muted">
          Status integrasi tersimpan di server dan berlaku untuk seluruh aplikasi Akunta.
        </p>
        <div
          class="mt-6 flex items-center justify-between gap-4 rounded-md border border-border-soft p-4"
        >
          <div>
            <h3 class="text-sm font-semibold">Ecopa integration</h3>
            <p class="mt-1 text-xs text-text-muted">
              {ecopaIntegrationLoading
                ? 'Memeriksa status…'
                : ecopaEnabled
                  ? 'Aktif — identitas dikelola Ecopa, role akuntansi dikelola Akunta.'
                  : 'Independent — user dan login dikelola oleh Akunta.'}
            </p>
          </div>
          <button
            type="button"
            class="rounded-md border border-border-default px-3 py-2 text-xs font-semibold hover:border-primary hover:text-primary"
            onclick={loadEcopaIntegration}
            disabled={ecopaIntegrationLoading}>Muat ulang status</button
          >
        </div>
        {#if ecopaIntegration?.registration_status === 'pending'}
          <div
            class="mt-3 rounded-md border border-warning bg-warning-light p-3 text-xs text-warning"
          >
            Registrasi masih pending. Ecopa akan mengirim approval ke webhook standar
            <code>{ecopaIntegration.webhook_url}</code>; tidak ada secret yang perlu diisi manual.
          </div>
        {/if}

        <div class="mt-5 rounded-lg border border-border-default">
          <div class="border-b border-border-default px-4 py-3">
            <h3 class="text-sm font-semibold text-text-default">Webhook Ecopa yang diterima</h3>
            <p class="mt-1 text-xs text-text-muted">
              Endpoint standar: <code>{ecopaIntegration?.webhook_url ?? '/webhooks/ecopa'}</code>.
              Semua event wajib memiliki <code>event_id</code> unik dan signature HMAC yang valid.
            </p>
          </div>
          <div class="divide-y divide-border-soft">
            {#each ecopaWebhookEvents as webhookEvent (webhookEvent.event)}
              <div class="grid gap-1 px-4 py-3 md:grid-cols-[16rem_1fr] md:gap-4">
                <code class="text-xs font-semibold text-primary">{webhookEvent.event}</code>
                <p class="text-xs text-text-muted">{webhookEvent.purpose}</p>
              </div>
            {/each}
          </div>
        </div>

        <div class="mt-5 overflow-hidden rounded-lg border border-border-default">
          <div
            class="flex flex-wrap items-center justify-between gap-3 border-b border-border-default px-4 py-3"
          >
            <div>
              <h3 class="text-sm font-semibold text-text-default">Log webhook Ecopa</h3>
              <p class="mt-1 text-xs text-text-muted">
                {ecopaWebhookLogTotal} percobaan tercatat; retensi {ecopaWebhookRetentionMonths}
                bulan. Secret dan payload lengkap tidak disimpan.
              </p>
            </div>
            {#if isAdmin}
              <div class="flex flex-wrap items-center gap-3">
                <TableSearch table={webhookLogsTable} />
                <button
                  type="button"
                  class="rounded-md border border-border-default px-3 py-2 text-xs font-semibold hover:border-primary hover:text-primary"
                  onclick={loadEcopaWebhookLogs}
                  disabled={ecopaWebhookLogsLoading}
                >
                  {ecopaWebhookLogsLoading ? 'Memuat…' : 'Muat ulang log'}
                </button>
              </div>
            {/if}
          </div>

          {#if !isAdmin}
            <p class="px-4 py-5 text-sm text-text-muted">
              Hanya Admin Aplikasi Akunta yang dapat melihat log webhook Ecopa.
            </p>
          {:else if ecopaWebhookLogsError}
            <p class="m-4 rounded-md border border-danger bg-danger-light p-3 text-sm text-danger">
              {ecopaWebhookLogsError}
            </p>
          {:else if ecopaWebhookLogsLoading && ecopaWebhookLogs.length === 0}
            <p class="px-4 py-5 text-sm text-text-muted">Memuat log webhook…</p>
          {:else}
            <div class="overflow-x-auto">
              <table class="ak-table min-w-[880px]">
                <thead>
                  <tr>
                    <SortTh table={webhookLogsTable} field="received_at">Waktu</SortTh>
                    <SortTh table={webhookLogsTable} field="event">Event</SortTh>
                    <SortTh table={webhookLogsTable} field="subject_reference">Referensi</SortTh>
                    <SortTh
                      table={webhookLogsTable}
                      field={(log) => ecopaWebhookOutcomeLabel(log.outcome)}
                      name="outcome">Hasil</SortTh
                    >
                    <SortTh table={webhookLogsTable} field="http_status">HTTP</SortTh>
                  </tr>
                </thead>
                <tbody>
                  {#each webhookLogsTable.rows as webhookLog (webhookLog.id)}
                    <tr>
                      <td>
                        <p class="whitespace-nowrap text-xs text-text-default">
                          {formatDateTime(webhookLog.received_at)}
                        </p>
                        <p class="mt-1 text-[11px] text-text-muted">
                          {webhookLog.duration_ms} ms
                        </p>
                      </td>
                      <td>
                        <code class="text-xs font-semibold text-primary">
                          {webhookLog.event ?? 'payload tidak valid'}
                        </code>
                        <p class="mt-1 max-w-56 truncate text-[11px] text-text-muted">
                          {webhookLog.event_id ?? 'event_id tidak tersedia'}
                        </p>
                      </td>
                      <td>
                        <p class="max-w-56 truncate text-xs text-text-muted">
                          {webhookLog.subject_reference ?? '—'}
                        </p>
                      </td>
                      <td>
                        <span class={`ak-pill ${ecopaWebhookOutcomeClass(webhookLog.outcome)}`}>
                          {ecopaWebhookOutcomeLabel(webhookLog.outcome)}
                        </span>
                        {#if webhookLog.result_code || webhookLog.message}
                          <p class="mt-1 max-w-64 truncate text-[11px] text-text-muted">
                            {webhookLog.result_code ?? webhookLog.message}
                          </p>
                        {/if}
                      </td>
                      <td>
                        <span class="font-mono text-xs font-semibold">{webhookLog.http_status}</span
                        >
                      </td>
                    </tr>
                  {:else}
                    <tr>
                      <td colspan="5" class="py-8 text-center text-text-muted">
                        Belum ada webhook Ecopa yang diterima.
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
              <TablePager table={webhookLogsTable} label="Navigasi log webhook Ecopa" />
            </div>
          {/if}
        </div>

        {#if platformOwner}
          <PlatformUsagePanel />
        {/if}
      {/if}
    </section>
  </div>
</div>
