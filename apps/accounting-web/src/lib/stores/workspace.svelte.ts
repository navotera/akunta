import type { Component } from 'svelte';
import { PAGE_ICONS, type LucideIcon } from '$lib/config/page-icons.js';
import DashboardPage from '../../routes/dashboard/+page.svelte';
import AccountPage from '../../routes/akun/+page.svelte';
import PeriodPage from '../../routes/periode/+page.svelte';
import IntegrationPage from '../../routes/integrasi/+page.svelte';
import SettingsPage from '../../routes/settings/+page.svelte';
import JournalsPage from '../../routes/journals/+page.svelte';
import JournalDetailPage from '../../routes/journals/[id]/+page.svelte';
import NewJournalPage from '../../routes/journals/new/+page.svelte';
import RecurringJournalPage from '../../routes/jurnal-berulang/+page.svelte';
import JournalTemplatePage from '../../routes/template-jurnal/+page.svelte';
import TrialBalancePage from '../../routes/laporan/neraca-saldo/+page.svelte';
import IncomeStatementPage from '../../routes/laporan/laba-rugi/+page.svelte';
import BalanceSheetPage from '../../routes/laporan/neraca/+page.svelte';
import GeneralLedgerPage from '../../routes/laporan/buku-besar/+page.svelte';
import SubsidiaryLedgerPage from '../../routes/laporan/buku-pembantu/+page.svelte';
import AutoMappingPage from '../../routes/auto-mapping/+page.svelte';
import AutoMappingDetailPage from '../../routes/auto-mapping/[id]/+page.svelte';
import AutoMappingDocumentationPage from '../../routes/documentation/auto-mapping/+page.svelte';
import DocumentationPage from '../../routes/documentation/+page.svelte';
import FiscalAdjustmentPage from '../../routes/fiskal/koreksi/+page.svelte';

type PageComponent = Component<Record<string, never>>;

export interface WorkspaceTab {
  href: string;
  label: string;
  icon: LucideIcon;
  component: PageComponent;
  pinned?: boolean;
}

interface RouteDefinition {
  prefix: string;
  exact?: boolean;
  label: string;
  icon: LucideIcon;
  component: PageComponent;
}

const routes: RouteDefinition[] = [
  {
    prefix: '/dashboard',
    exact: true,
    label: 'Dashboard',
    icon: PAGE_ICONS.dashboard,
    component: DashboardPage,
  },
  {
    prefix: '/journals/new',
    exact: true,
    label: 'Buat Jurnal',
    icon: PAGE_ICONS.newJournal,
    component: NewJournalPage,
  },
  {
    prefix: '/journals/',
    label: 'Detail Jurnal',
    icon: PAGE_ICONS.journals,
    component: JournalDetailPage,
  },
  {
    prefix: '/journals',
    exact: true,
    label: 'Jurnal',
    icon: PAGE_ICONS.journals,
    component: JournalsPage,
  },
  {
    prefix: '/jurnal-berulang',
    exact: true,
    label: 'Jurnal Berulang',
    icon: PAGE_ICONS.recurringJournals,
    component: RecurringJournalPage,
  },
  {
    prefix: '/auto-mapping/',
    label: 'Detail Auto Mapping',
    icon: PAGE_ICONS.autoMapping,
    component: AutoMappingDetailPage,
  },
  {
    prefix: '/auto-mapping',
    exact: true,
    label: 'Auto Mapping',
    icon: PAGE_ICONS.autoMapping,
    component: AutoMappingPage,
  },
  {
    prefix: '/documentation/auto-mapping',
    exact: true,
    label: 'Dokumentasi Auto Mapping',
    icon: PAGE_ICONS.documentation,
    component: AutoMappingDocumentationPage,
  },
  {
    prefix: '/documentation',
    exact: true,
    label: 'Documentation',
    icon: PAGE_ICONS.documentation,
    component: DocumentationPage,
  },
  {
    prefix: '/akun',
    exact: true,
    label: 'Bagan Akun',
    icon: PAGE_ICONS.accounts,
    component: AccountPage,
  },
  {
    prefix: '/periode',
    exact: true,
    label: 'Periode',
    icon: PAGE_ICONS.periods,
    component: PeriodPage,
  },
  {
    prefix: '/template-jurnal',
    exact: true,
    label: 'Template Jurnal',
    icon: PAGE_ICONS.journalTemplates,
    component: JournalTemplatePage,
  },
  {
    prefix: '/integrasi',
    exact: true,
    label: 'Integrasi',
    icon: PAGE_ICONS.integrations,
    component: IntegrationPage,
  },
  {
    prefix: '/settings',
    exact: true,
    label: 'Setting',
    icon: PAGE_ICONS.settings,
    component: SettingsPage,
  },
  {
    prefix: '/fiskal/koreksi',
    exact: true,
    label: 'Koreksi & Provisi Pajak',
    icon: PAGE_ICONS.fiscalAdjustments,
    component: FiscalAdjustmentPage,
  },
  {
    prefix: '/laporan/neraca-saldo',
    exact: true,
    label: 'Neraca Saldo',
    icon: PAGE_ICONS.trialBalance,
    component: TrialBalancePage,
  },
  {
    prefix: '/laporan/laba-rugi',
    exact: true,
    label: 'Laba Rugi',
    icon: PAGE_ICONS.incomeStatement,
    component: IncomeStatementPage,
  },
  {
    prefix: '/laporan/neraca',
    exact: true,
    label: 'Neraca',
    icon: PAGE_ICONS.balanceSheet,
    component: BalanceSheetPage,
  },
  {
    prefix: '/laporan/buku-besar',
    exact: true,
    label: 'Buku Besar',
    icon: PAGE_ICONS.generalLedger,
    component: GeneralLedgerPage,
  },
  {
    prefix: '/laporan/buku-pembantu',
    exact: true,
    label: 'Buku Pembantu',
    icon: PAGE_ICONS.subsidiaryLedger,
    component: SubsidiaryLedgerPage,
  },
];

const WORKSPACE_STORAGE_KEY = 'akunta:accounting-workspace-tabs';
const WORKSPACE_ACTIVE_STORAGE_KEY = 'akunta:accounting-workspace-active';
const WORKSPACE_SWITCH_KEY = 'akunta:accounting-workspace-destination';

export interface WorkspaceScope {
  userId: string;
  entityId: string | null;
}

interface WorkspaceHistory {
  tabs: Array<{ href: string; pinned?: boolean }>;
  activeHref: string | null;
  emptyAt: string | null;
}

export const workspace = $state({
  tabs: [] as WorkspaceTab[],
  maxTabs: 8,
  initialized: false,
  emptyAt: null as string | null,
  activeHref: null as string | null,
  scope: null as WorkspaceScope | null,
  switching: false,
});

/** Pinned tabs stay at the start of the bar, in their own order. */
function pinnedFirst(tabs: WorkspaceTab[]): WorkspaceTab[] {
  return [...tabs.filter((tab) => tab.pinned), ...tabs.filter((tab) => !tab.pinned)];
}

/**
 * Trims the tab list to the limit. Pinned tabs and `keep` are never evicted;
 * the other tabs are dropped from the end, leaving `reserve` free slots.
 */
function withinLimit(tabs: WorkspaceTab[], keep: WorkspaceTab | undefined, reserve = 0) {
  const fixed = tabs.filter((tab) => tab.pinned || tab === keep);
  const room = Math.max(0, workspace.maxTabs - reserve - fixed.length);
  const kept = new Set([...fixed, ...tabs.filter((tab) => !fixed.includes(tab)).slice(0, room)]);
  return tabs.filter((tab) => kept.has(tab));
}

export function setWorkspaceTabLimit(limit: number): void {
  workspace.maxTabs = Number.isInteger(limit) && limit >= 1 && limit <= 50 ? limit : 8;
  if (workspace.tabs.length <= workspace.maxTabs) return;
  const active = workspace.tabs.find((tab) => tab.href === workspace.activeHref);
  const others = workspace.tabs.filter((tab) => tab !== active);
  workspace.tabs = pinnedFirst(withinLimit(active ? [active, ...others] : others, active));
  persistWorkspace();
}

/** Closed tabs of this session, newest last, for "Buka lagi tab yang ditutup". */
const recentlyClosed: string[] = [];

export function closeWorkspaceTabs(hrefs: Iterable<string>): void {
  const closing = new Set(hrefs);
  const closed = workspace.tabs.filter((tab) => closing.has(tab.href));
  if (closed.length === 0) return;
  for (const tab of closed) {
    const previous = recentlyClosed.indexOf(tab.href);
    if (previous >= 0) recentlyClosed.splice(previous, 1);
    recentlyClosed.push(tab.href);
  }
  recentlyClosed.splice(0, Math.max(0, recentlyClosed.length - 20));
  workspace.tabs = workspace.tabs.filter((tab) => !closing.has(tab.href));
}

/** The most recently closed tab that is not open any more, removed from the history. */
export function takeRecentlyClosedTab(): string | null {
  while (recentlyClosed.length > 0) {
    const href = recentlyClosed.pop()!;
    if (!workspace.tabs.some((tab) => tab.href === href) && isWorkspaceHref(href)) return href;
  }
  return null;
}

export function hasRecentlyClosedTab(): boolean {
  return recentlyClosed.some((href) => !workspace.tabs.some((tab) => tab.href === href));
}

export function clearRecentlyClosedTabs(): void {
  recentlyClosed.length = 0;
}

/** Swaps a tab with its neighbour; a tab never crosses the pinned/unpinned boundary. */
export function moveWorkspaceTab(href: string, direction: -1 | 1): void {
  const index = workspace.tabs.findIndex((tab) => tab.href === href);
  const neighbour = workspace.tabs[index + direction];
  const tab = workspace.tabs[index];
  if (!tab || !neighbour || Boolean(tab.pinned) !== Boolean(neighbour.pinned)) return;
  const tabs = [...workspace.tabs];
  tabs[index] = neighbour;
  tabs[index + direction] = tab;
  workspace.tabs = tabs;
  persistWorkspace();
}

export function setWorkspaceTabPinned(href: string, pinned: boolean): void {
  workspace.tabs = pinnedFirst(
    workspace.tabs.map((tab) => (tab.href === href ? { ...tab, pinned } : tab)),
  );
  persistWorkspace();
}

function historyKey(scope: WorkspaceScope): string {
  return `${WORKSPACE_STORAGE_KEY}:${encodeURIComponent(scope.userId)}:${encodeURIComponent(scope.entityId ?? 'no-entity')}`;
}

export function prepareWorkspaceSwitch(scope: WorkspaceScope): void {
  sessionStorage.setItem(WORKSPACE_SWITCH_KEY, JSON.stringify(scope));
  workspace.switching = true;
}

export function consumeWorkspaceSwitch(scope: WorkspaceScope): boolean {
  const raw = sessionStorage.getItem(WORKSPACE_SWITCH_KEY);
  sessionStorage.removeItem(WORKSPACE_SWITCH_KEY);
  try {
    const destination: unknown = JSON.parse(raw ?? 'null');
    return Boolean(
      destination &&
      typeof destination === 'object' &&
      'userId' in destination &&
      destination.userId === scope.userId &&
      'entityId' in destination &&
      destination.entityId === scope.entityId,
    );
  } catch {
    return false;
  }
}

function readHistory(scope: WorkspaceScope): WorkspaceHistory {
  const empty = { tabs: [], activeHref: null, emptyAt: null };
  if (typeof localStorage === 'undefined') return empty;
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(historyKey(scope)) ?? 'null');
    if (!raw || typeof raw !== 'object' || !('tabs' in raw) || !Array.isArray(raw.tabs))
      return empty;
    const history = raw as Partial<WorkspaceHistory>;
    const tabs = history.tabs!.filter(
      (tab) => typeof tab?.href === 'string' && isWorkspaceHref(tab.href),
    );
    return {
      tabs: [
        ...new Map(
          tabs.map((tab) => [
            tab.href,
            tab.pinned === true ? { href: tab.href, pinned: true } : { href: tab.href },
          ]),
        ).values(),
      ],
      activeHref:
        typeof history.activeHref === 'string' && isWorkspaceHref(history.activeHref)
          ? history.activeHref
          : null,
      emptyAt:
        typeof history.emptyAt === 'string' && isWorkspaceHref(history.emptyAt)
          ? history.emptyAt
          : null,
    };
  } catch {
    return empty;
  }
}

function workspaceRoute(href: string): RouteDefinition | undefined {
  const pathname = href.split('?')[0];

  return routes.find(({ prefix, exact }) =>
    exact ? pathname === prefix : pathname.startsWith(prefix),
  );
}

/** Post-login landing: WorkspaceRouter reopens the last active page instead of Dashboard. */
export const RESUME_HREF = '/dashboard?resume=1';

export function isWorkspaceHref(href: string): boolean {
  return workspaceRoute(href) !== undefined;
}

function removeInvalidWorkspaceTabs(): void {
  const validTabs = workspace.tabs.filter((tab) => isWorkspaceHref(tab.href));
  if (validTabs.length !== workspace.tabs.length) workspace.tabs = validTabs;
}

export function resolveWorkspaceTab(href: string): WorkspaceTab {
  const definition = workspaceRoute(href);

  return definition
    ? { href, label: definition.label, icon: definition.icon, component: definition.component }
    : { href, label: 'Halaman', icon: PAGE_ICONS.fallback, component: DashboardPage };
}

export function ensureWorkspaceTab(href: string): void {
  removeInvalidWorkspaceTabs();

  if (!isWorkspaceHref(href)) return;

  if (workspace.emptyAt === href) return;
  workspace.emptyAt = null;
  const resolved = resolveWorkspaceTab(href);
  const existingIndex = workspace.tabs.findIndex((tab) => tab.href === href);
  if (existingIndex < 0) {
    const active =
      workspace.maxTabs > 1
        ? workspace.tabs.find((tab) => tab.href === workspace.activeHref)
        : undefined;
    const others = workspace.tabs.filter((tab) => tab !== active);
    workspace.tabs = pinnedFirst([
      ...withinLimit(active ? [active, ...others] : others, active, 1),
      resolved,
    ]);
    return;
  }

  const existing = workspace.tabs[existingIndex];
  if (
    existing &&
    (existing.component !== resolved.component ||
      existing.label !== resolved.label ||
      existing.icon !== resolved.icon)
  ) {
    workspace.tabs = workspace.tabs.map((tab, index) =>
      index === existingIndex ? { ...resolved, pinned: existing.pinned } : tab,
    );
  }
}

export function getWorkspaceTab(href: string): WorkspaceTab | null {
  return workspace.tabs.find((tab) => tab.href === href) ?? null;
}

export function initializeWorkspace(
  href: string,
  scope: WorkspaceScope,
  canRestore: (href: string) => boolean = () => true,
  maxTabs = 8,
): void {
  if (
    workspace.initialized &&
    workspace.scope?.userId === scope.userId &&
    workspace.scope?.entityId === scope.entityId
  )
    return;
  if (workspace.initialized) persistWorkspace();
  workspace.maxTabs = Number.isInteger(maxTabs) && maxTabs >= 1 && maxTabs <= 50 ? maxTabs : 8;
  const history = readHistory(scope);
  // Old global tabs cannot establish which entity owns a record URL.
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(WORKSPACE_STORAGE_KEY);
    localStorage.removeItem(WORKSPACE_ACTIVE_STORAGE_KEY);
    sessionStorage.removeItem(WORKSPACE_STORAGE_KEY);
    sessionStorage.removeItem(WORKSPACE_ACTIVE_STORAGE_KEY);
  }
  workspace.scope = { ...scope };
  clearRecentlyClosedTabs();
  workspace.tabs = pinnedFirst(
    history.tabs
      .filter((tab) => canRestore(tab.href))
      .map((tab) => ({ ...resolveWorkspaceTab(tab.href), pinned: tab.pinned === true }))
      .slice(0, workspace.maxTabs),
  );
  workspace.emptyAt = history.emptyAt && canRestore(history.emptyAt) ? history.emptyAt : null;
  workspace.activeHref = href;
  ensureWorkspaceTab(href);
  workspace.initialized = true;
  persistWorkspace(href);
}

export function getPersistedWorkspaceHref(
  scope: WorkspaceScope | null = workspace.scope,
): string | null {
  if (!scope) return null;
  const history = readHistory(scope);
  return history.activeHref &&
    (history.tabs.some((tab) => tab.href === history.activeHref) ||
      history.emptyAt === history.activeHref)
    ? history.activeHref
    : null;
}

export function persistWorkspace(activeHref?: string): void {
  if (typeof localStorage === 'undefined' || !workspace.initialized || !workspace.scope) return;
  removeInvalidWorkspaceTabs();
  if (activeHref && isWorkspaceHref(activeHref)) workspace.activeHref = activeHref;
  if (
    !workspace.tabs.some((tab) => tab.href === workspace.activeHref) &&
    workspace.emptyAt !== workspace.activeHref
  ) {
    workspace.activeHref = workspace.tabs[0]?.href ?? workspace.emptyAt;
  }
  try {
    localStorage.setItem(
      historyKey(workspace.scope),
      JSON.stringify({
        tabs: workspace.tabs.map(({ href, pinned }) => (pinned ? { href, pinned } : { href })),
        activeHref: workspace.activeHref,
        emptyAt: workspace.emptyAt,
      } satisfies WorkspaceHistory),
    );
  } catch {
    // Navigation remains available when browser storage is full or disabled.
  }
}
