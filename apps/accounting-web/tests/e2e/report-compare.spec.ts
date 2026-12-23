import { expect, test, type Page } from '@playwright/test';

const ENTITY_ID = '01J00000000000000000004001';

interface MockOptions {
  /** Effective permissions of the active workspace; omit for the legacy "everything allowed". */
  permissions?: string[];
  inspector?: boolean;
}

async function mockApp(page: Page, options: MockOptions = {}) {
  const year = new Date().getFullYear();
  const requests: Array<{ start: string | null; end: string | null }> = [];

  await page.addInitScript((entityId) => {
    localStorage.setItem('akunta.active_entity_id', entityId);
  }, ENTITY_ID);

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());

    if (url.pathname === '/api/v1/me') {
      await route.fulfill({
        json: {
          data: {
            id: '01J00000000000000000004002',
            name: 'Admin User',
            email: 'admin@example.test',
            roles: ['admin'],
            is_sso_admin: false,
            is_admin: true,
            tenants: [
              {
                id: ENTITY_ID,
                tenant_id: '01J00000000000000000004003',
                name: 'PT Bandingkan',
                slug: null,
                theme_color: 'blue',
                logo_url: null,
                address: '',
                is_active: true,
                archived_at: null,
                scheduled_deletion_at: null,
                is_fake_data: false,
                demo_dataset_version: null,
                can_manage_fake_data: false,
                bookkeeping_mode: 'independent_books',
                date_format: 'DD MMM YYYY',
                issue_report_url: null,
                last_activity_at: null,
                ...(options.permissions ? { permissions: options.permissions } : {}),
                ...(options.inspector ? { is_fiscal_inspector: true, roles: ['inspector'] } : {}),
              },
            ],
          },
        },
      });
      return;
    }

    if (url.pathname === '/api/v1/spa/periods') {
      const mk = (id: string, y: number, status: string) => ({
        id,
        name: `Periode ${y}`,
        start_date: `${y}-01-01`,
        end_date: `${y}-12-31`,
        status,
        closed_at: null,
        closed_by: null,
      });
      await route.fulfill({
        json: { data: [mk('p-prev', year - 1, 'closed'), mk('p-now', year, 'open')] },
      });
      return;
    }

    if (url.pathname === '/api/v1/spa/reports/income-statement') {
      const start = url.searchParams.get('period_start');
      const end = url.searchParams.get('period_end');
      requests.push({ start, end });
      const current = start?.startsWith(String(year)) ?? false;
      const value = current ? '800000.00' : '500000.00';
      const empty = { lines: [], total: '0.00' };
      await route.fulfill({
        json: {
          data: {
            entity_id: ENTITY_ID,
            period_start: start,
            period_end: end,
            revenue: {
              lines: [
                {
                  id: 'rev-1',
                  code: '4-100',
                  name: 'Penjualan',
                  type: 'revenue',
                  normal_balance: 'credit',
                  total_debit: '0.00',
                  total_credit: value,
                  balance: value,
                },
              ],
              total: value,
            },
            cogs: empty,
            gross_profit: value,
            expenses: empty,
            net_income: value,
          },
          meta: { entity_id: ENTITY_ID, entity_name: 'PT Bandingkan', generated_at: 'now' },
        },
      });
      return;
    }

    await route.fulfill({ json: { data: [] } });
  });
  return requests;
}

test('filter row groups period, compare, run and PDF; compare adds previous-period columns', async ({
  page,
}) => {
  const year = new Date().getFullYear();
  const requests = await mockApp(page);

  await page.goto('/laporan/laba-rugi');
  await expect(page.getByTestId('report-period')).toHaveText(`Periode ${year}`, {
    timeout: 30_000,
  });
  await expect.poll(() => requests.length).toBe(1);

  // Filter row holds the period filter, compare toggle, icon-only run button and the download
  // (Laba Rugi offers PDF and Excel through one Download button).
  const filterRow = page.locator('section', { has: page.getByTestId('report-period') });
  await expect(filterRow.getByTestId('report-compare')).toBeVisible();
  await expect(filterRow.getByTestId('report-run')).toBeVisible();
  await expect(filterRow.getByTestId('report-download')).toBeVisible();
  // Run button is an icon: no visible text label.
  await expect(filterRow.getByTestId('report-run')).toHaveText('');
  await expect(filterRow.getByTestId('report-run')).toHaveAttribute('aria-label', /Tampilkan/);

  // The header next to the book switch holds nothing but the book switch.
  const header = page.locator('header', {
    has: page.getByRole('heading', { name: 'Laba Rugi', level: 1 }),
  });
  await expect(header.getByRole('group', { name: 'Pilih buku laporan' })).toBeVisible();
  await expect(header.getByTestId('report-download')).toHaveCount(0);
  await expect(header.getByTestId('report-compare')).toHaveCount(0);
  // Intern, Fiskal and Intern & Fiskal: nothing else beside them.
  await expect(header.getByRole('radio')).toHaveCount(3);
  await expect(header.getByRole('button')).toHaveCount(0);

  // No comparison columns until the box is ticked.
  await expect(page.getByRole('columnheader', { name: 'Sebelumnya' })).toHaveCount(0);

  await page.getByTestId('report-compare').check();
  await expect(page.getByTestId('report-compare-range')).toContainText(`${year - 1}`);
  await expect(page.getByRole('columnheader', { name: 'Sebelumnya' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Selisih' })).toBeVisible();
  const row = page.getByRole('row', { name: /4-100/ });
  await expect(row).toContainText('Rp 800');
  await expect(row).toContainText('Rp 500');
  await expect(row).toContainText('Rp 300');
  // Previous period = the earlier period, requested together with the current one.
  expect(requests.slice(-2).map((r) => r.start)).toEqual(
    expect.arrayContaining([`${year}-01-01`, `${year - 1}-01-01`]),
  );

  // The PDF preview carries the same comparison.
  await openReportPdf(page);
  const frame = page.frameLocator('[data-testid="report-pdf-preview"]');
  await expect(frame.getByText('Sebelumnya', { exact: true })).toBeVisible();
  await expect(frame.getByText(/Pembanding:/)).toBeVisible();
  await page.keyboard.press('Escape');

  // Comparison is not offered for the combined Intern & Fiskal view.
  await page
    .getByRole('group', { name: 'Pilih buku laporan' })
    .getByRole('radio', { name: /Intern & Fiskal/ })
    .click();
  await expect(page.getByTestId('report-compare')).toBeDisabled();
  await expect(page.getByTestId('report-compare')).not.toBeChecked();
  await expect(page.getByRole('columnheader', { name: 'Sebelumnya' })).toHaveCount(0);
});

const REPORT_READ = ['report.read', 'account.read', 'period.read'];

/** Every report has one Download button; its PDF choice opens the shared PDF dialog. */
async function expectPdfChoiceOff(page: Page) {
  await page.getByTestId('report-download').click();
  await expect(page.getByTestId('download-format-pdf')).toBeDisabled();
  await expect(page.getByTestId('download-format-xlsx')).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('download-format-modal')).toHaveCount(0);
}

async function openReportPdf(page: Page) {
  await page.getByTestId('report-download').click();
  await page.getByTestId('download-format-pdf').click();
}

test('Inspector Fiskal gets neither PDF export nor comparison', async ({ page }) => {
  await mockApp(page, { permissions: REPORT_READ, inspector: true });
  await page.goto('/laporan/laba-rugi');
  await expect(page.getByTestId('report-period')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('report-run')).toBeVisible();
  await expectPdfChoiceOff(page);
  await expect(page.getByTestId('report-compare')).toHaveCount(0);

  // Even with the permission codes present, the Inspector profile is refused in the UI.
  await mockApp(page, {
    permissions: [...REPORT_READ, 'report.export_pdf', 'report.compare'],
    inspector: true,
  });
  await page.goto('/laporan/neraca-saldo');
  await expect(page.getByTestId('report-as-of').or(page.getByTestId('report-period'))).toBeVisible({
    timeout: 30_000,
  });
  await expectPdfChoiceOff(page);
  await expect(page.getByTestId('report-compare')).toHaveCount(0);
});

test('without the report permissions neither action is offered', async ({ page }) => {
  await mockApp(page, { permissions: REPORT_READ });
  await page.goto('/laporan/laba-rugi');
  await expect(page.getByTestId('report-period')).toBeVisible({ timeout: 30_000 });
  await expectPdfChoiceOff(page);
  await expect(page.getByTestId('report-compare')).toHaveCount(0);
});

test('PDF export alone does not allow comparison', async ({ page }) => {
  await mockApp(page, { permissions: [...REPORT_READ, 'report.export_pdf'] });
  await page.goto('/laporan/laba-rugi');
  await expect(page.getByTestId('report-download')).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByTestId('report-compare')).toHaveCount(0);
  await openReportPdf(page);
  await expect(page.getByTestId('report-pdf-dialog')).toBeVisible();
  await expect(page.getByTestId('pdf-opt-compare')).toHaveCount(0);
});

test('PDF comparison is its own checkbox in the dialog and loads the previous period on demand', async ({
  page,
}) => {
  const year = new Date().getFullYear();
  const requests = await mockApp(page, {
    permissions: [...REPORT_READ, 'report.export_pdf', 'report.compare'],
  });
  await page.goto('/laporan/laba-rugi');
  await expect(page.getByTestId('report-download')).toBeEnabled({ timeout: 30_000 });
  await expect.poll(() => requests.length).toBe(1); // screen is not comparing

  await openReportPdf(page);
  const dialog = page.getByTestId('report-pdf-dialog');
  const frame = page.frameLocator('[data-testid="report-pdf-preview"]');
  await expect(frame.getByText('Penjualan', { exact: true })).toBeVisible();

  // Off by default here (the screen is not comparing): no comparison columns, no extra request.
  await expect(dialog.getByTestId('pdf-opt-compare')).not.toBeChecked();
  await expect(frame.getByText(/Pembanding:/)).toHaveCount(0);
  expect(requests).toHaveLength(1);

  // Ticking it fetches the previous period and adds the columns to the preview.
  await dialog.getByTestId('pdf-opt-compare').check();
  await expect(frame.getByText(/Pembanding:/)).toBeVisible({ timeout: 5000 });
  await expect(frame.getByText('Sebelumnya', { exact: true })).toBeVisible();
  expect(requests.at(-1)?.start).toBe(`${year - 1}-01-01`);
  // Comparison is wider, so the preview switches to landscape on its own.
  await expect(dialog.getByTestId('pdf-opt-landscape')).toBeChecked();
  // A choice made by the user is kept.
  await dialog.getByText('Potret', { exact: true }).click();
  await expect(dialog.getByTestId('pdf-opt-portrait')).toBeChecked();
  await expect(dialog.getByTestId('pdf-opt-landscape')).not.toBeChecked();

  // Unticking removes it again; the page itself never turned comparison on.
  await dialog.getByTestId('pdf-opt-compare').uncheck();
  await expect(frame.getByText(/Pembanding:/)).toHaveCount(0);
  await expect(page.getByTestId('report-compare')).not.toBeChecked();
});

test('"Dalam ribuan" drops the last three digits on screen and in the PDF', async ({ page }) => {
  await mockApp(page, { permissions: [...REPORT_READ, 'report.export_pdf', 'report.compare'] });
  await page.goto('/laporan/laba-rugi');
  const row = page.getByRole('row', { name: /4-100/ });
  await expect(row).toContainText('Rp 800.000', { timeout: 30_000 });
  await expect(page.getByText('dalam ribuan Rupiah')).toHaveCount(0);

  // Lives in the filter row, next to the download button; not beside the book switch.
  const filterRow = page.locator('section', { has: page.getByTestId('report-period') });
  await expect(filterRow.getByTestId('report-thousands')).toBeVisible();

  await page.getByTestId('report-thousands').check();
  await expect(row).toContainText('Rp 800 rb');
  await expect(row).not.toContainText('800.000');
  await expect(page.getByText('dalam ribuan Rupiah')).toBeVisible();

  // The PDF dialog starts with the same choice, and can change it on its own.
  await openReportPdf(page);
  const dialog = page.getByTestId('report-pdf-dialog');
  const frame = page.frameLocator('[data-testid="report-pdf-preview"]');
  await expect(dialog.getByTestId('pdf-opt-thousands')).toBeChecked();
  await expect(frame.getByText('Dalam ribuan Rupiah')).toHaveCount(0);
  await expect(frame.getByText('Rp 800 rb', { exact: true }).first()).toBeVisible();

  await dialog.getByTestId('pdf-opt-thousands').uncheck();
  await expect(frame.getByText('Rp 800.000', { exact: true }).first()).toBeVisible();
  await page.keyboard.press('Escape');

  // The screen keeps its own setting, remembered for next time.
  await expect(page.getByTestId('report-thousands')).toBeChecked();
  await page.reload();
  await expect(page.getByTestId('report-thousands')).toBeChecked({ timeout: 30_000 });
});
