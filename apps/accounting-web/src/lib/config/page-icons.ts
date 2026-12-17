import {
  AppWindow,
  Landmark,
  Package,
  Receipt,
  ShoppingCart,
  Users,
  ArrowLeftRight,
  BookCopy,
  BookOpen,
  BookText,
  Bug,
  CalendarRange,
  File,
  House,
  LayoutList,
  ListTree,
  NotebookPen,
  Percent,
  Plug,
  Plus,
  Repeat,
  Scale,
  Settings,
  Sigma,
  TrendingUp,
  type LucideIcon,
} from '@lucide/svelte';

export type { LucideIcon };

/** One icon per page, shared by the sidebar, workspace tabs and command palette. */
export const PAGE_ICONS = {
  dashboard: House,
  journals: NotebookPen,
  newJournal: Plus,
  journalTemplates: LayoutList,
  recurringJournals: Repeat,
  autoMapping: ArrowLeftRight,
  accounts: ListTree,
  periods: CalendarRange,
  settings: Settings,
  integrations: Plug,
  fiscalAdjustments: Percent,
  trialBalance: Sigma,
  incomeStatement: TrendingUp,
  balanceSheet: Scale,
  generalLedger: BookText,
  subsidiaryLedger: BookCopy,
  documentation: BookOpen,
  issueReport: Bug,
  fallback: File,
} satisfies Record<string, LucideIcon>;

/** Ecosystem app icons keyed by the `icon_key` Ecopa sends. */
export const ECOSYSTEM_ICONS = {
  sales: ShoppingCart,
  buy: Package,
  inventory: Package,
  payroll: Users,
  invoice: Receipt,
  tax: Scale,
  bank: Landmark,
  app: AppWindow,
} satisfies Record<string, LucideIcon>;

export function ecosystemIcon(key: string | null | undefined): LucideIcon {
  return key && Object.hasOwn(ECOSYSTEM_ICONS, key)
    ? ECOSYSTEM_ICONS[key as keyof typeof ECOSYSTEM_ICONS]
    : ECOSYSTEM_ICONS.app;
}
