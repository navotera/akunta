import { auth } from './auth.svelte.js';
import { tenant } from './tenant.svelte.js';

export function can(permission: string, entityId = tenant.id): boolean {
  if (!auth.user) return false;
  const current = auth.user.tenants.find((item) => item.id === entityId);
  // Older auth responses retain the previous UI; the API always authorizes actions.
  return current?.permissions ? current.permissions.includes(permission) : true;
}

/** UI navigation guard; API authorization remains the record boundary. */
export function canVisitWorkspacePage(href: string, entityId = tenant.id): boolean {
  const current = auth.user?.tenants.find((item) => item.id === entityId);
  const inspector =
    current?.is_fiscal_inspector ??
    (current?.roles ?? auth.user?.roles ?? []).some((role) => role.toLowerCase() === 'inspector');
  const url = new URL(href, 'http://workspace.local');
  const path = url.pathname;
  if (path === '/dashboard') return !inspector && can('dashboard.read', entityId);
  if (path === '/journals/new') {
    if (url.searchParams.get('as_template') === '1')
      return (
        !inspector &&
        can(url.searchParams.get('template_id') ? 'template.read' : 'template.create', entityId)
      );
    return !inspector && can('journal.create', entityId);
  }
  if (path.startsWith('/journals')) return can('journal.read', entityId);
  if (path.startsWith('/laporan')) return can('report.read', entityId);
  if (path === '/akun') return can('account.read', entityId);
  if (path === '/periode') return can('period.read', entityId);
  if (path === '/template-jurnal') return can('template.read', entityId);
  if (path === '/jurnal-berulang') return can('recurring.read', entityId);
  if (path.startsWith('/auto-mapping')) return can('automapping.read', entityId);
  if (path === '/fiskal/koreksi')
    return (
      current?.bookkeeping_mode !== 'internal_only' &&
      (can('fiscal.adjustment.read', entityId) || can('fiscal.tax_provision.read', entityId))
    );
  return true;
}

export function workspaceHome(entityId = tenant.id): string {
  if (canVisitWorkspacePage('/dashboard', entityId)) return '/dashboard';
  if (canVisitWorkspacePage('/journals', entityId)) return '/journals';
  return '/settings';
}

/**
 * Installation-level settings (scheduler, Ecopa integration, native Fake Data,
 * workspace purge, installation wizard) belong to the Platform Owner only.
 * The backend refuses them for everyone else; this only hides the UI.
 */
export function isPlatformOwner(): boolean {
  return Boolean(auth.user?.is_platform_admin);
}

export function canManagePermissions(): boolean {
  const current = auth.user?.tenants.find((item) => item.id === tenant.id);
  return (
    current?.can_manage_permissions ??
    Boolean(!auth.user?.is_impersonating && (auth.user?.is_admin || auth.user?.is_sso_admin))
  );
}

export function activeRoles(): string[] {
  return auth.user?.tenants.find((item) => item.id === tenant.id)?.roles ?? auth.user?.roles ?? [];
}

/**
 * PDF export of reports. Granted per workspace in Role Management; Inspector Fiskal never has it.
 * The PDF is rendered in the browser from report data the user can already read, so this gates
 * the capability in the UI rather than protecting additional data.
 */
export function canExportReportPdf(): boolean {
  return can('report.export_pdf') && !isFiscalInspector();
}

/** Comparison with the previous period: needs `report.compare` and access to both books. */
export function canCompareReports(): boolean {
  return can('report.compare') && !isFiscalInspector();
}

export function isFiscalInspector(): boolean {
  return (
    auth.user?.tenants.find((item) => item.id === tenant.id)?.is_fiscal_inspector ??
    activeRoles().some((role) => role.toLowerCase() === 'inspector')
  );
}
