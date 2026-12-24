<script lang="ts">
  import { onMount } from 'svelte';
  import { Collapsible, DropdownMenu } from 'bits-ui';
  import ChevronIcon from '$lib/components/ui/ChevronIcon.svelte';
  import { Bell, Check, Menu, RefreshCw, Search } from '@lucide/svelte';
  import { PAGE_ICONS, ecosystemIcon, type LucideIcon } from '$lib/config/page-icons.js';
  import { goto, invalidateAll } from '$app/navigation';
  import { page } from '$app/stores';
  import { auth } from '$lib/stores/auth.svelte.js';
  import {
    can,
    canVisitWorkspacePage,
    isFiscalInspector,
    workspaceHome,
  } from '$lib/stores/permissions.svelte.js';
  import {
    getPersistedWorkspaceHref,
    persistWorkspace,
    prepareWorkspaceSwitch,
  } from '$lib/stores/workspace.svelte.js';
  import { tenant } from '$lib/stores/tenant.svelte.js';
  import { branding } from '$lib/stores/branding.svelte.js';
  import { period } from '$lib/stores/period.svelte.js';
  import { palette } from '$lib/stores/palette.svelte.js';
  import { ecosystem } from '$lib/stores/ecosystem.svelte.js';
  import type { EcosystemApp, EcosystemStatus } from '$lib/api/ecosystem.js';
  import WorkspaceTabs from './WorkspaceTabs.svelte';
  import { formatDate } from '$lib/utils/date.js';
  import { roleManagementApi } from '$lib/api/role-management.js';
  import { accessDenied } from '$lib/stores/access-denied.svelte.js';
  import AccessDeniedContent from './AccessDeniedContent.svelte';
  import SchedulerAlert from './SchedulerAlert.svelte';
  import { APP_VERSION } from '$lib/config/app-version.js';
  import {
    applyColorMode,
    getColorMode,
    setColorMode,
    type ColorMode,
  } from '$lib/stores/appearance.svelte.js';

  interface NavItem {
    href?: string;
    label: string;
    icon?: LucideIcon;
    match?: string[];
    children?: NavItem[];
  }
  interface NavGroup {
    title: string;
    items: NavItem[];
  }

  const groups: NavGroup[] = [
    {
      title: 'Jurnal',
      items: [
        { href: '/journals', label: 'Jurnal', icon: PAGE_ICONS.journals, match: ['/journals'] },
        { href: '/template-jurnal', label: 'Template Jurnal', icon: PAGE_ICONS.journalTemplates },
        { href: '/jurnal-berulang', label: 'Jurnal Berulang', icon: PAGE_ICONS.recurringJournals },
        { href: '/auto-mapping', label: 'Auto Mapping', icon: PAGE_ICONS.autoMapping },
      ],
    },
    {
      title: 'Master',
      items: [
        { href: '/akun', label: 'Bagan Akun', icon: PAGE_ICONS.accounts },
        { href: '/periode', label: 'Periode', icon: PAGE_ICONS.periods },
        { href: '/settings', label: 'Setting', icon: PAGE_ICONS.settings },
      ],
    },
    {
      title: 'Laporan',
      items: [
        { href: '/laporan/neraca-saldo', label: 'Neraca Saldo', icon: PAGE_ICONS.trialBalance },
        { href: '/laporan/laba-rugi', label: 'Laba Rugi', icon: PAGE_ICONS.incomeStatement },
        { href: '/laporan/neraca', label: 'Neraca', icon: PAGE_ICONS.balanceSheet },
        { href: '/laporan/buku-besar', label: 'Buku Besar', icon: PAGE_ICONS.generalLedger },
        {
          href: '/laporan/buku-pembantu',
          label: 'Buku Pembantu',
          icon: PAGE_ICONS.subsidiaryLedger,
        },
      ],
    },
    {
      title: 'Fiskal',
      items: [
        {
          href: '/fiskal/koreksi',
          label: 'Koreksi & Provisi Pajak',
          icon: PAGE_ICONS.fiscalAdjustments,
        },
      ],
    },
    {
      title: 'Bantuan',
      items: [
        { href: '/documentation', label: 'Panduan Pengguna', icon: PAGE_ICONS.documentation },
        {
          href: '/settings?section=issue-report',
          label: 'Laporan Issue',
          icon: PAGE_ICONS.issueReport,
        },
      ],
    },
  ];

  const MENU_STORAGE_KEY = 'akunta:accounting-sidebar-groups';

  const { children } = $props<{ children?: import('svelte').Snippet }>();

  function isActive(item: NavItem): boolean {
    const path = $page.url.pathname;
    if (item.label === 'Laporan Issue') {
      return (
        path === '/settings' &&
        (!$page.url.searchParams.get('section') ||
          $page.url.searchParams.get('section') === 'general')
      );
    }
    if (item.href && path === item.href) return true;
    if ((item.match ?? []).some((m) => path.startsWith(m))) return true;
    if (item.children?.some((c) => isActive(c))) return true;
    return false;
  }

  function navigationHref(item: NavItem): string | undefined {
    return item.label === 'Laporan Issue'
      ? issueReportUrl || '/settings?section=general'
      : item.href;
  }

  async function openIssueReport(event: MouseEvent): Promise<void> {
    event.preventDefault();
    const latestUser = await auth.refresh();
    const latestEntity = latestUser?.tenants.find((item) => item.id === tenant.id);
    const url = latestEntity?.issue_report_url ?? issueReportUrl;
    if (url) {
      window.location.assign(url);
      return;
    }
    await goto('/settings?section=general');
  }

  // Keep the sidebar compact by default, with the journal group open on journal pages.
  let openParents = $state<Record<string, boolean>>({});
  let openGroups = $state<Record<string, boolean>>({
    Jurnal:
      $page.url.pathname.startsWith('/journals') ||
      $page.url.pathname === '/template-jurnal' ||
      $page.url.pathname === '/jurnal-berulang',
  });
  let openMenuOrder = $state<string[]>(
    $page.url.pathname.startsWith('/journals') ||
      $page.url.pathname === '/template-jurnal' ||
      $page.url.pathname === '/jurnal-berulang'
      ? ['group:Jurnal']
      : [],
  );
  let menuStateRestored = $state(false);

  $effect(() => {
    if (!menuStateRestored && typeof localStorage !== 'undefined') {
      try {
        const stored = JSON.parse(localStorage.getItem(MENU_STORAGE_KEY) ?? '{}') as Record<
          string,
          boolean
        >;
        openGroups = { ...openGroups, ...stored };
        openMenuOrder = Object.keys(openGroups)
          .filter((key) => openGroups[key])
          .map((key) => `group:${key}`)
          .slice(-2);
        for (const key of Object.keys(openGroups)) {
          if (openGroups[key] && !openMenuOrder.includes(`group:${key}`)) openGroups[key] = false;
        }
      } catch {
        localStorage.removeItem(MENU_STORAGE_KEY);
      }
      menuStateRestored = true;
    }
  });

  function persistMenuState() {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MENU_STORAGE_KEY, JSON.stringify(openGroups));
    }
  }

  function toggleParent(key: string) {
    const token = `parent:${key}`;
    if (openParents[key]) {
      openParents[key] = false;
      openMenuOrder = openMenuOrder.filter((item) => item !== token);
    } else {
      openParents[key] = true;
      openMenuOrder = [...openMenuOrder.filter((item) => item !== token), token];
      closeOldestMenuItems();
    }
  }

  function isParentOpen(item: NavItem): boolean {
    return openParents[item.label] === true;
  }

  function closeOldestMenuItems() {
    for (const oldest of openMenuOrder.slice(0, -2)) {
      if (oldest.startsWith('group:')) {
        openGroups[oldest.slice('group:'.length)] = false;
      } else if (oldest.startsWith('parent:')) {
        openParents[oldest.slice('parent:'.length)] = false;
      }
    }
    openMenuOrder = openMenuOrder.slice(-2);
  }

  function openGroup(key: string) {
    openGroups[key] = true;
    const token = `group:${key}`;
    openMenuOrder = [...openMenuOrder.filter((item) => item !== token), token];
    closeOldestMenuItems();
  }

  function toggleGroup(key: string) {
    if (openGroups[key]) {
      openGroups[key] = false;
      openMenuOrder = openMenuOrder.filter((item) => item !== `group:${key}`);
    } else {
      openGroup(key);
    }
    persistMenuState();
  }

  function isGroupOpen(key: string): boolean {
    return openGroups[key] === true;
  }

  const ecosystemOpen = $derived(isGroupOpen('Ekosistem'));
  const canSwitchPeriod = $derived(can('period.read'));
  const isInspector = $derived(isFiscalInspector());
  const currentEntity = $derived(tenant.available.find((item) => item.id === tenant.id));
  const impersonatedRole = $derived(
    (currentEntity?.roles ?? auth.user?.roles ?? [])
      .map((role) =>
        role
          .split(/[_\s-]+/)
          .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
          .join(' '),
      )
      .join(', ') || 'Tanpa role',
  );
  const currentEntityIsFake = $derived(currentEntity?.is_fake_data ?? false);
  const currentDemoVersion = $derived(currentEntity?.demo_dataset_version ?? 'legacy');
  const issueReportUrl = $derived(currentEntity?.issue_report_url ?? null);
  const permittedGroups = $derived(
    groups
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => canVisitWorkspacePage(item.href ?? '')),
      }))
      .filter((group) => group.items.length > 0),
  );
  const visibleGroups = $derived(
    isInspector
      ? permittedGroups.filter((group) => group.title === 'Fiskal')
      : permittedGroups.filter(
          (group) =>
            group.title !== 'Fiskal' || currentEntity?.bookkeeping_mode === 'independent_books',
        ),
  );
  const visibleEntities = $derived(
    (isInspector
      ? tenant.available.filter((item) => item.id === tenant.id)
      : tenant.available
    ).filter((item) => item.is_active !== false),
  );

  async function logout() {
    try {
      await auth.logout();
    } catch {
      // Continue to the logged-out screen; auth.logout() clears local state in
      // its own finally block even when the server request cannot complete.
    } finally {
      // Navigate even if the local logout request fails (for example, due to
      // an expired CSRF token). The store is cleared by auth.logout(), and the
      // logged-out page prevents an automatic Ecopa re-login.
      goto('/login?logged_out=1', { replaceState: true });
    }
  }

  async function stopImpersonation() {
    try {
      await roleManagementApi.stopImpersonation();
      await auth.refresh();
      userMenuOpen = false;
      await goto('/settings');
    } catch {
      // Keep the menu open so the user can retry when the request fails.
    }
  }

  function openProfile() {
    userMenuOpen = false;
    void goto('/settings?section=general');
  }

  function selectColorMode(mode: ColorMode) {
    colorMode = mode;
    setColorMode(mode);
  }

  let entityMenuOpen = $state(false);
  let periodMenuOpen = $state(false);
  let userMenuOpen = $state(false);
  let colorMode = $state<ColorMode>('light');
  let ecosystemRequested = $state(false);

  onMount(() => {
    colorMode = getColorMode();
    applyColorMode(colorMode);
  });

  $effect(() => {
    // Refetch periods when active tenant changes.
    void tenant.id;
    if (tenant.id && can('period.read')) period.refresh();
  });

  $effect(() => {
    accessDenied.clearIfContextChanged(`${$page.url.pathname}${$page.url.search}`, tenant.id);
  });

  $effect(() => {
    // Fetch once per shell mount. An empty/error response must not create a
    // reactive retry loop; the refresh button remains available for retries.
    if (auth.user && !ecosystemRequested) {
      ecosystemRequested = true;
      void ecosystem.refresh();
    }
  });

  const ECO_STATUS_CLASS: Record<EcosystemStatus, string> = {
    ok: 'ak-eco-dot--ok',
    warn: 'ak-eco-dot--warn',
    err: 'ak-eco-dot--err',
    syncing: 'ak-eco-dot--syncing',
    off: 'ak-eco-dot--off',
  };

  function openApp(app: EcosystemApp) {
    if (!app.url) return;
    window.open(app.url, '_blank', 'noopener,noreferrer');
  }

  // Dev preview: when Ecopa is not configured / user has no SSO link, render
  // a static preview list so the section is visible. Cleared as soon as real
  // data arrives. Toggle off via `?eco=hide` query param.
  const ECO_PREVIEW: EcosystemApp[] = [
    {
      slug: '_p_sales',
      label: 'App Penjualan',
      url: null,
      logo_url: null,
      app_role: null,
      icon_key: 'sales',
      status: 'ok',
      count: 142,
    },
    {
      slug: '_p_buy',
      label: 'App Pembelian',
      url: null,
      logo_url: null,
      app_role: null,
      icon_key: 'buy',
      status: 'ok',
      count: 38,
    },
    {
      slug: '_p_inv',
      label: 'App Inventory',
      url: null,
      logo_url: null,
      app_role: null,
      icon_key: 'inventory',
      status: 'ok',
      count: 11,
    },
    {
      slug: '_p_pay',
      label: 'App Payroll',
      url: null,
      logo_url: null,
      app_role: null,
      icon_key: 'payroll',
      status: 'warn',
      count: 1,
    },
    {
      slug: '_p_inv2',
      label: 'App Invoice',
      url: null,
      logo_url: null,
      app_role: null,
      icon_key: 'invoice',
      status: 'ok',
      count: 27,
    },
    {
      slug: '_p_tax',
      label: 'App e-Faktur',
      url: null,
      logo_url: null,
      app_role: null,
      icon_key: 'tax',
      status: 'syncing',
      count: null,
    },
  ];

  let showingPreview = $derived(
    ecosystem.apps.length === 0 && !ecosystem.loading && !ecosystem.error,
  );
  let displayedApps = $derived(showingPreview ? ECO_PREVIEW : ecosystem.apps);

  function pickPeriod(id: string) {
    if (!canSwitchPeriod) return;
    period.switch(id);
    periodMenuOpen = false;
    // Dashboard and reports are period-scoped. Remount every page so no data
    // from the previously active period remains visible in a cached tab.
    if (typeof window !== 'undefined') window.location.reload();
    else invalidateAll();
  }

  function pickEntity(id: string) {
    const selected = tenant.available.find((item) => item.id === id);
    if (!selected || !auth.user) return;
    if (id === tenant.id) {
      entityMenuOpen = false;
      return;
    }
    if (selected?.is_active === false) {
      entityMenuOpen = false;
      goto('/settings');
      return;
    }
    // A period selection belongs to exactly one entity. Clear it before the
    // hard reload so switching from (for example) a 2028 workspace to the
    // native demo deterministically selects its sole Demo 2026 period.
    persistWorkspace(`${$page.url.pathname}${$page.url.search}`);
    const previousHref = getPersistedWorkspaceHref({ userId: auth.user.id, entityId: id });
    const targetHref =
      previousHref && canVisitWorkspacePage(previousHref, id) ? previousHref : workspaceHome(id);
    prepareWorkspaceSwitch({ userId: auth.user.id, entityId: id });
    period.clear();
    tenant.switch(id);
    entityMenuOpen = false;
    // Force a hard reload so every onMount() refetches with the new tenant.
    if (typeof window !== 'undefined') window.location.assign(targetHref);
    else void goto(targetHref, { invalidateAll: true });
  }
</script>

<div class="flex min-h-screen bg-page-bg">
  <!-- Sidebar — matches Filament fi-sidebar slim 240px / Metronic Demo3 light -->
  <aside
    class="ak-sidebar sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-border-default bg-sidebar-bg md:flex"
  >
    <a
      href={can('dashboard.read') ? '/dashboard' : can('journal.read') ? '/journals' : '/settings'}
      class="ak-sidebar-brand mt-5 mb-5 flex items-center gap-2.5 px-5 py-4 transition-colors"
      title="Beranda Akunta"
    >
      {#if branding.logoUrl}
        <img
          src={branding.logoUrl}
          alt=""
          class="h-8 w-8 rounded-md object-contain"
          data-testid="app-logo"
        />
      {:else}
        <span
          class="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-white text-sm font-bold shadow-sm"
        >
          {branding.appName.charAt(0).toUpperCase()}
        </span>
      {/if}
      <div class="flex flex-col leading-tight">
        <strong class="text-xl font-bold tracking-tight text-text-strong" data-testid="app-name"
          >{branding.appName}</strong
        >
        <span class="text-[0.65rem] font-medium uppercase tracking-wider text-text-muted"
          >Accounting</span
        >
      </div>
    </a>

    <button
      type="button"
      class="ak-sidebar-search mx-4 mb-2 flex h-9 items-center gap-2 rounded-md px-3 text-sm"
      onclick={() => palette.show()}
      data-testid="palette-trigger"
      aria-label="Pencarian cepat"
    >
      <Search class="h-4 w-4 shrink-0" aria-hidden="true" />
      <span class="flex-1 text-left">Cari…</span>
      <kbd class="rounded px-1.5 py-0.5 text-[0.65rem] font-medium">⌘K</kbd>
    </button>

    <nav class="min-h-0 flex-1 overflow-y-auto overscroll-contain py-3">
      {#each visibleGroups as g (g.title)}
        {@const groupOpen = isGroupOpen(g.title)}
        <Collapsible.Root
          bind:open={() => groupOpen, () => toggleGroup(g.title)}
          class="mt-3 mb-6 {g.title === 'Master' ? 'ak-master-menu' : ''}"
        >
          <Collapsible.Trigger class="flex w-full items-center justify-between px-5 mb-1 text-left">
            <span class="ak-section-title">{g.title}</span>
            <ChevronIcon open={groupOpen} collapsed="right" class="h-4 w-4 text-text-muted" />
          </Collapsible.Trigger>
          <Collapsible.Content>
            {#snippet child({ props, open: contentOpen })}
              {#if contentOpen}
                <ul {...props}>
                  {#each g.items as it (it.label)}
                    <li>
                      {#if it.children?.length}
                        {@const open = isParentOpen(it)}
                        <Collapsible.Root bind:open={() => open, () => toggleParent(it.label)}>
                          <div
                            class="ak-nav-item"
                            style="display: flex; align-items: stretch; gap: 0; padding: 0; background: transparent; color: var(--m-sidebar-text);"
                          >
                            {#if it.href}
                              <a
                                href={it.href}
                                class="flex flex-1 items-center gap-2"
                                style="padding: 0.5rem 0.75rem; color: inherit; text-decoration: none;"
                              >
                                <span class="ak-nav-icon"
                                  >{#if it.icon}<it.icon
                                      class="h-4 w-4"
                                      aria-hidden="true"
                                    />{/if}</span
                                >
                                <span>{it.label}</span>
                              </a>
                            {:else}
                              <button
                                type="button"
                                class="flex flex-1 items-center gap-2"
                                style="padding: 0.5rem 0.75rem; color: inherit; background: transparent;"
                                onclick={() => toggleParent(it.label)}
                              >
                                <span class="ak-nav-icon"
                                  >{#if it.icon}<it.icon
                                      class="h-4 w-4"
                                      aria-hidden="true"
                                    />{/if}</span
                                >
                                <span>{it.label}</span>
                              </button>
                            {/if}
                            <Collapsible.Trigger
                              class="text-text-muted hover:text-primary"
                              style="font-size: 1.5rem; line-height: 0.6; padding: 0.5rem 15px 0.5rem 0.4rem; background: transparent;"
                              aria-label={open ? 'Tutup' : 'Buka'}
                            >
                              <ChevronIcon {open} collapsed="right" class="h-4 w-4" />
                            </Collapsible.Trigger>
                          </div>
                          <Collapsible.Content>
                            {#snippet child({ props, open: childrenOpen })}
                              {#if childrenOpen}
                                <ul {...props} class="mt-0.5">
                                  {#each it.children as child (child.href ?? child.label)}
                                    {@const childActive = isActive(child)}
                                    <li>
                                      <a
                                        href={navigationHref(child)}
                                        onclick={child.label === 'Laporan Issue'
                                          ? openIssueReport
                                          : undefined}
                                        class="ak-nav-item ak-nav-subitem"
                                        style="background: transparent; font-weight: {childActive
                                          ? '600'
                                          : '400'};"
                                      >
                                        <span
                                          class="ak-nav-icon"
                                          style="font-size: 0.5rem; color: {childActive
                                            ? '#17C653'
                                            : 'var(--m-sidebar-muted)'};"
                                        >
                                          {childActive ? '●' : '·'}
                                        </span>
                                        <span>{child.label}</span>
                                      </a>
                                    </li>
                                  {/each}
                                </ul>
                              {/if}
                            {/snippet}
                          </Collapsible.Content>
                        </Collapsible.Root>
                      {:else}
                        <a
                          href={navigationHref(it)}
                          onclick={it.label === 'Laporan Issue' ? openIssueReport : undefined}
                          class="ak-nav-item {isActive(it) ? 'is-active' : ''}"
                        >
                          <span class="ak-nav-icon"
                            >{#if it.icon}<it.icon class="h-4 w-4" aria-hidden="true" />{/if}</span
                          >
                          <span>{it.label}</span>
                        </a>
                      {/if}
                    </li>
                  {/each}
                </ul>
              {/if}
            {/snippet}
          </Collapsible.Content>
        </Collapsible.Root>
      {/each}

      <Collapsible.Root
        bind:open={() => ecosystemOpen, () => toggleGroup('Ekosistem')}
        class="mt-3 mb-6"
      >
        <div class="flex items-center justify-between px-5 mb-1">
          <Collapsible.Trigger class="flex flex-1 items-center justify-between text-left">
            <span class="ak-section-title">Ekosistem</span>
            <ChevronIcon open={ecosystemOpen} collapsed="right" class="h-4 w-4 text-text-muted" />
          </Collapsible.Trigger>
          <button
            type="button"
            class="text-text-muted hover:text-primary text-xs"
            style="background: transparent; padding: 2px 4px; line-height: 1;"
            onclick={() => ecosystem.refresh()}
            aria-label="Refresh sinkronisasi"
            title="Refresh"
          >
            <RefreshCw class="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
        <Collapsible.Content>
          {#snippet child({ props, open: contentOpen })}
            {#if contentOpen}
              <ul {...props}>
                {#if ecosystem.loading && displayedApps.length === 0}
                  <li class="px-5 py-1.5 text-xs text-text-muted">Memuat…</li>
                {:else if displayedApps.length === 0}
                  <li class="px-5 py-1.5 text-xs text-text-muted">
                    {ecosystem.error ? 'Tidak terhubung' : 'Belum ada app terhubung'}
                  </li>
                {:else}
                  {#each displayedApps as app (app.slug)}
                    {@const AppIcon = ecosystemIcon(app.icon_key)}
                    <li>
                      <button
                        type="button"
                        class="ak-nav-item ak-eco-item"
                        style="background: transparent; width: calc(100% - 0.5rem); margin-right: 0; padding-right: 0.35rem; text-align: left; cursor: {app.url
                          ? 'pointer'
                          : 'default'};"
                        onclick={() => openApp(app)}
                        title={app.url ?? app.label}
                      >
                        <span class="ak-nav-icon" aria-hidden="true"
                          ><AppIcon class="h-4 w-4" /></span
                        >
                        <span class="flex-1 truncate">{app.label}</span>
                        {#if app.count !== null}
                          <span class="ak-eco-count">{app.count}</span>
                        {/if}
                        <span
                          class="ak-eco-dot {ECO_STATUS_CLASS[app.status]}"
                          aria-label={app.status}
                        ></span>
                      </button>
                    </li>
                  {/each}
                  {#if showingPreview}
                    <li class="px-5 pt-1 text-[0.9rem] uppercase tracking-wider text-text-muted">
                      Preview · belum tersinkron
                    </li>
                  {/if}
                {/if}
              </ul>
            {/if}
          {/snippet}
        </Collapsible.Content>
      </Collapsible.Root>
    </nav>

    <footer class="flex flex-col items-stretch px-5 py-3">
      <span
        class="order-2 mt-2 block w-full pt-2 text-center text-[0.65rem] font-medium tracking-wide text-text-muted"
        data-testid="app-version"
      >
        Akunta v{APP_VERSION}
      </span>
    </footer>
  </aside>

  <!-- Main column with topbar -->
  <div class="flex min-w-0 flex-1 flex-col">
    <header
      class="sticky top-0 z-10 flex h-14 items-center justify-between gap-4 border-b border-border-default bg-topbar-bg px-6"
    >
      <div class="flex items-center gap-3">
        <button
          type="button"
          class="flex h-8 w-8 items-center justify-center rounded-md border border-border-default text-text-muted hover:bg-page-bg md:hidden"
          aria-label="Menu"
        >
          <Menu class="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="flex h-9 items-center gap-2 rounded-md border border-border-default bg-card-bg px-3 text-sm text-text-muted hover:border-primary hover:text-text-default md:hidden"
          onclick={() => palette.show()}
          aria-label="Pencarian cepat"
        >
          <Search class="h-4 w-4 shrink-0" aria-hidden="true" />
          <span class="hidden sm:inline">Cari…</span>
          <kbd
            class="hidden sm:inline rounded border border-border-soft bg-page-bg px-1.5 py-0.5 text-[0.65rem] font-medium"
            >⌘K</kbd
          >
        </button>
      </div>
      <div class="flex items-center gap-2">
        {#if visibleEntities.length > 0}
          <DropdownMenu.Root bind:open={entityMenuOpen}>
            <DropdownMenu.Trigger
              class="flex h-9 items-center gap-2 rounded-md border border-border-default bg-card-bg px-3 text-sm font-medium text-text-default hover:border-primary"
              data-testid="entity-switcher"
              title="Pilih entitas aktif"
            >
              <span
                class="flex h-5 w-5 items-center justify-center rounded bg-primary-light text-[0.625rem] font-bold text-primary"
              >
                {(tenant.name ?? '?').charAt(0).toUpperCase()}
              </span>
              <span class="max-w-[10rem] truncate">{tenant.name ?? 'Pilih entitas'}</span>
              {#if currentEntityIsFake}
                <span
                  class="rounded-full bg-warning-light px-2 py-0.5 text-[0.625rem] font-semibold text-warning"
                  data-testid="active-demo-version">Demo 2026 · v{currentDemoVersion}</span
                >
              {/if}
              <ChevronIcon open={entityMenuOpen} class="h-3.5 w-3.5 text-text-muted" />
            </DropdownMenu.Trigger>

            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={4}
                class="z-[70] w-64 overflow-hidden rounded-md border border-border-default bg-card-bg shadow-lg"
              >
                <DropdownMenu.Group>
                  <DropdownMenu.GroupHeading
                    class="border-b border-border-soft px-3 py-2 text-[0.6875rem] font-semibold uppercase tracking-wider text-text-muted"
                  >
                    Pilih Entitas ({visibleEntities.length})
                  </DropdownMenu.GroupHeading>
                  {#each visibleEntities as t (t.id)}
                    <DropdownMenu.Item
                      class="flex w-full cursor-pointer select-none items-center gap-2 px-3 py-2 text-left text-sm outline-none data-[highlighted]:bg-page-bg {tenant.id ===
                      t.id
                        ? 'bg-primary-light text-primary-active font-semibold'
                        : 'text-text-default'}"
                      closeOnSelect={false}
                      onSelect={() => pickEntity(t.id)}
                      aria-current={tenant.id === t.id ? 'true' : undefined}
                      data-testid={`entity-option-${t.id}`}
                    >
                      <span
                        class="flex h-6 w-6 items-center justify-center rounded bg-primary-light text-xs font-bold text-primary"
                      >
                        {t.name.charAt(0).toUpperCase()}
                      </span>
                      <span class="min-w-0 flex-1">
                        <span class="block truncate">{t.name}</span>
                        {#if t.slug}<span class="block truncate text-xs text-text-muted"
                            >{t.slug}</span
                          >{/if}
                      </span>
                      <span class="ml-auto flex shrink-0 items-center gap-2">
                        {#if t.is_fake_data}
                          <span
                            class="rounded-full bg-warning-light px-2 py-0.5 text-[0.625rem] font-semibold text-warning"
                            >Demo 2026 · v{t.demo_dataset_version ?? 'legacy'}</span
                          >
                        {/if}
                        {#if tenant.id === t.id}<Check
                            class="h-4 w-4 text-primary"
                            aria-hidden="true"
                          />{/if}
                      </span>
                    </DropdownMenu.Item>
                  {/each}
                </DropdownMenu.Group>
                <div class="border-t border-border-soft px-3 py-2 text-xs text-text-muted">
                  Workspace nonaktif dapat diaktifkan kembali di
                  <a
                    href="/settings?section=workspace"
                    class="font-medium text-primary underline-offset-2 hover:underline">sini</a
                  >
                </div>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        {/if}

        {#if period.available.length > 0}
          <DropdownMenu.Root bind:open={periodMenuOpen}>
            <DropdownMenu.Trigger
              class="flex h-9 items-center gap-2 rounded-md border border-border-default bg-card-bg px-3 text-sm font-medium text-text-default hover:border-primary"
              data-testid="period-switcher"
            >
              <span class="ak-period-dot ak-period-dot--active" aria-hidden="true"></span>
              <span class="max-w-[10rem] truncate">{period.active?.name ?? 'Pilih periode'}</span>
              <ChevronIcon open={periodMenuOpen} class="h-3.5 w-3.5 text-text-muted" />
            </DropdownMenu.Trigger>

            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={4}
                class="z-[70] max-h-96 w-72 overflow-y-auto rounded-md border border-border-default bg-card-bg shadow-lg"
              >
                <div
                  class="border-b border-border-soft px-3 py-2 text-[0.6875rem] font-semibold uppercase tracking-wider text-text-muted"
                >
                  Pilih Periode ({period.available.length})
                </div>
                {#each period.byYear as group (group.year)}
                  <DropdownMenu.Group>
                    <DropdownMenu.GroupHeading
                      class="bg-page-bg px-3 py-1 text-[0.6875rem] font-semibold uppercase tracking-wider text-text-muted"
                    >
                      {group.year}
                    </DropdownMenu.GroupHeading>
                    {#each group.periods as p (p.id)}
                      {@const isActive = period.activeId === p.id}
                      <DropdownMenu.Item
                        class="flex w-full cursor-pointer select-none items-center gap-2 px-3 py-2 text-left text-sm outline-none data-[disabled]:cursor-not-allowed data-[highlighted]:bg-page-bg data-[disabled]:opacity-50 {isActive
                          ? 'bg-primary-light/40 text-primary-active font-semibold'
                          : 'text-text-default'}"
                        onSelect={() => pickPeriod(p.id)}
                        disabled={!canSwitchPeriod || p.status !== 'open'}
                        aria-current={isActive ? 'true' : undefined}
                      >
                        <span
                          class="ak-period-dot {isActive
                            ? 'ak-period-dot--active'
                            : 'ak-period-dot--idle'}"
                          aria-hidden="true"
                        ></span>
                        <span class="min-w-0 flex-1">
                          <span class="block truncate">{p.name}</span>
                          <span class="block truncate text-xs text-text-muted"
                            >{formatDate(p.start_date)} → {formatDate(p.end_date)}</span
                          >
                        </span>
                        {#if p.status !== 'open'}
                          <span class="text-[0.6rem] uppercase tracking-wider text-text-muted"
                            >{p.status === 'closed' ? 'Ditutup' : 'Menutup'}</span
                          >
                        {/if}
                      </DropdownMenu.Item>
                    {/each}
                  </DropdownMenu.Group>
                {/each}
                <div class="border-t border-border-soft px-3 py-2 text-xs text-text-muted">
                  Ganti periode akses
                  <a
                    href="/periode"
                    class="font-medium text-primary underline-offset-2 hover:underline"
                    onclick={() => (periodMenuOpen = false)}>di sini</a
                  >
                </div>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        {/if}

        <button
          class="flex h-9 w-9 items-center justify-center rounded-md border border-border-default text-text-muted hover:bg-page-bg"
          aria-label="Notifikasi"
        >
          <Bell class="h-4 w-4" aria-hidden="true" />
        </button>
        {#if auth.user}
          <DropdownMenu.Root bind:open={userMenuOpen}>
            <DropdownMenu.Trigger
              class="flex items-center gap-2 rounded-md border border-border-default bg-card-bg px-2 py-1.5 text-left hover:border-primary"
              aria-label="Buka menu akun"
              data-testid="user-menu-trigger"
            >
              <span
                class="flex h-6 w-6 items-center justify-center rounded-full bg-primary-light text-primary text-xs font-bold"
              >
                {auth.user.name.charAt(0).toUpperCase()}
              </span>
              <span
                class="hidden max-w-[10rem] truncate text-sm font-medium text-text-default sm:block"
                >{auth.user.name}</span
              >
              <ChevronIcon open={userMenuOpen} class="h-3.5 w-3.5 text-text-muted" />
            </DropdownMenu.Trigger>

            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={4}
                class="z-[70] w-64 overflow-hidden rounded-lg border border-border-default bg-card-bg shadow-lg"
                aria-label="Menu akun"
                data-testid="user-menu"
              >
                <div class="border-b border-border-soft px-3 py-3">
                  <p class="truncate text-sm font-semibold text-text-default">{auth.user.name}</p>
                  <p class="truncate text-xs text-text-muted">{auth.user.email}</p>
                </div>

                <div class="p-1.5">
                  <DropdownMenu.Item
                    class="flex w-full cursor-pointer select-none items-center gap-3 rounded-md px-3 py-2 text-left text-sm text-text-default outline-none data-[highlighted]:bg-page-bg"
                    onSelect={openProfile}
                    data-testid="user-menu-profile"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      class="h-4 w-4 text-text-muted"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.8"
                      aria-hidden="true"
                    >
                      <circle cx="12" cy="8" r="3.2" />
                      <path d="M5.5 20c.7-3.2 2.9-5 6.5-5s5.8 1.8 6.5 5" />
                    </svg>
                    <span>Profile</span>
                  </DropdownMenu.Item>

                  <DropdownMenu.RadioGroup
                    value={colorMode}
                    onValueChange={(mode) => selectColorMode(mode as ColorMode)}
                    class="mt-1 rounded-md bg-page-bg px-3 py-2"
                    aria-label="Mode tampilan"
                  >
                    <p
                      class="mb-2 text-[0.6875rem] font-semibold uppercase tracking-wider text-text-muted"
                    >
                      Mode tampilan
                    </p>
                    <div class="grid grid-cols-2 gap-1">
                      {#each [{ mode: 'light', label: 'Light' }, { mode: 'dark', label: 'Dark' }] as option (option.mode)}
                        <DropdownMenu.RadioItem
                          value={option.mode}
                          closeOnSelect={false}
                          class="cursor-pointer select-none rounded px-2 py-1.5 text-center text-xs font-medium outline-none transition-colors data-[highlighted]:ring-2 data-[highlighted]:ring-primary/20 {colorMode ===
                          option.mode
                            ? 'bg-card-bg text-primary shadow-sm'
                            : 'text-text-muted hover:text-text-default'}"
                          data-testid={`color-mode-${option.mode}`}
                        >
                          {option.label}
                        </DropdownMenu.RadioItem>
                      {/each}
                    </div>
                  </DropdownMenu.RadioGroup>

                  {#if auth.user.is_impersonating}
                    <DropdownMenu.Item
                      class="mt-1 flex w-full cursor-pointer select-none items-center gap-3 rounded-md px-3 py-2 text-left text-sm text-warning outline-none data-[highlighted]:bg-warning-light"
                      closeOnSelect={false}
                      onSelect={() => void stopImpersonation()}
                      data-testid="stop-impersonation-menu"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        class="h-4 w-4 text-warning"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.8"
                        aria-hidden="true"
                      >
                        <path d="M9 7 4 12l5 5" stroke-linecap="round" stroke-linejoin="round" />
                        <path d="M4 12h11" stroke-linecap="round" />
                        <path d="M14 5h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-3" />
                      </svg>
                      <span>Keluar dari mode impersonasi</span>
                    </DropdownMenu.Item>
                  {/if}

                  <DropdownMenu.Item
                    class="mt-1 flex w-full cursor-pointer select-none items-center gap-3 rounded-md px-3 py-2 text-left text-sm text-danger outline-none data-[highlighted]:bg-danger-light"
                    onSelect={() => void logout()}
                    data-testid="user-menu-logout"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      class="h-4 w-4 text-danger"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.8"
                      aria-hidden="true"
                    >
                      <path d="M10 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4" />
                      <path
                        d="m14 8 4 4-4 4M18 12H9"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                    </svg>
                    <span>Logout</span>
                  </DropdownMenu.Item>
                </div>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        {/if}
      </div>
    </header>

    {#if auth.user?.is_impersonating}
      <div
        class="flex items-center justify-between gap-3 bg-warning px-6 py-2 text-sm font-semibold text-white"
      >
        <span class="text-black">
          Anda sedang melihat aplikasi sebagai user {auth.user?.name ?? 'tidak diketahui'} :
          {impersonatedRole}.
        </span>
        <button
          type="button"
          class="rounded bg-[#0F172A] px-3 py-1 text-xs text-white hover:bg-[#1E293B]"
          onclick={stopImpersonation}>Kembali ke akun admin</button
        >
      </div>
    {/if}

    <SchedulerAlert />

    {#if accessDenied.active}
      <main class="min-w-0 flex-1">
        <AccessDeniedContent
          message={accessDenied.detail?.message ?? 'Anda tidak memiliki izin untuk aksi ini.'}
          entityName={tenant.name}
        />
      </main>
    {:else}
      <WorkspaceTabs />

      <main class="min-w-0 flex-1">
        {@render children?.()}
      </main>
    {/if}
  </div>
</div>
