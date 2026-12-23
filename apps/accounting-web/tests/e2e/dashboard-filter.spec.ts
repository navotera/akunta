import { expect, test } from '@playwright/test';
import { chooseOption } from './support/select';

const ENTITY_ID = '01J00000000000000000000D01';
const PERIOD = {
  id: '01J00000000000000000000D02',
  name: 'Tahun 2026',
  start_date: '2026-01-01',
  end_date: '2026-12-31',
  status: 'open',
};

function pulse(query: URLSearchParams) {
  const month = query.get('month') ? Number(query.get('month')) : null;
  const label = month ? 'Maret 2026' : 'Tahun 2026';
  const range = {
    from: month ? '2026-03-01' : '2026-01-01',
    to: month ? '2026-03-31' : '2026-12-31',
    label,
    year: 2026,
    month,
  };
  const values = { current: '1000000.00', previous: '0.00' };

  return {
    data: {
      entity_id: ENTITY_ID,
      period: PERIOD,
      previous_period: null,
      period_label: label,
      range,
      previous_range: null,
      available_years: [2025, 2026],
      revenue: values,
      expenses: values,
      net_income: values,
      cash_balance: { ...values, account_count: 1 },
      journals: { draft_count: 0, submitted_count: 0, rejected_count: 0, posted_count: 1 },
      trend: [{ label: 'Mar', income: '1000000.00', expense: '0.00' }],
      revenue_composition: [],
      revenue_by_month: {
        months: ['Mar 2026'],
        rows: [{ code: '4101', label: 'Penjualan', amounts: ['1000000.00'], total: '1000000.00' }],
      },
      balance_accounts: [],
      pending_journals: [],
    },
  };
}

test('dashboard defaults to the whole year, narrows to a month, and downloads that summary', async ({
  page,
}) => {
  const permissions = ['dashboard.read', 'journal.read', 'period.read', 'report.read'];
  const pulseQueries: string[] = [];
  const exportQueries: string[] = [];

  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/v1/me') {
        await route.fulfill({
          json: {
            data: {
              id: '01J00000000000000000000D03',
              name: 'Owner',
              email: 'owner@example.test',
              roles: [],
              is_sso_admin: true,
              is_platform_admin: false,
              is_admin: true,
              organization: null,
              tenants: [
                {
                  id: ENTITY_ID,
                  tenant_id: '01J00000000000000000000D04',
                  name: 'PT Contoh',
                  slug: null,
                  theme_color: 'blue',
                  logo_url: null,
                  is_active: true,
                  is_fake_data: false,
                  demo_dataset_version: null,
                  can_manage_fake_data: false,
                  bookkeeping_mode: 'internal_only',
                  issue_report_url: null,
                  permissions,
                },
              ],
            },
          },
        });
        return;
      }
      if (url.pathname === '/api/v1/spa/installation-onboarding/status') {
        await route.fulfill({ json: { data: { completed: true } } });
        return;
      }
      if (url.pathname === '/api/v1/spa/periods') {
        await route.fulfill({ json: { data: [PERIOD] } });
        return;
      }
      if (url.pathname === '/api/v1/spa/widgets/financial-pulse') {
        pulseQueries.push(url.search);
        // A slow month switch, so the loading state can be observed.
        if (url.searchParams.get('month')) await new Promise((resolve) => setTimeout(resolve, 800));
        await route.fulfill({ json: pulse(url.searchParams) });
        return;
      }
      if (url.pathname === '/api/v1/spa/widgets/financial-pulse/export') {
        exportQueries.push(url.search);
        await route.fulfill({
          body: 'xlsx',
          headers: {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition':
              'attachment; filename="ringkasan-dashboard-2026-03-01_2026-03-31.xlsx"',
          },
        });
        return;
      }
      await route.fulfill({ json: { data: [] } });
    },
  );

  await page.goto('/dashboard');
  await expect(page.getByText('PT Contoh · Tahun 2026')).toBeVisible();
  expect(pulseQueries[0]).toContain('year=2026');
  expect(pulseQueries[0]).not.toContain('month=');
  await expect(page.getByTestId('dashboard-year')).toHaveText('2026');
  await expect(page.getByTestId('dashboard-month')).toHaveText('Jan-Des');

  await chooseOption(page.getByTestId('dashboard-month'), 'Maret');
  await expect(page.getByTestId('dashboard-refreshing')).toBeVisible();
  await expect(page.getByTestId('dashboard-month')).toBeDisabled();
  await expect(page.locator('[aria-busy="true"]')).toBeVisible();
  await expect(page.getByText('PT Contoh · Maret 2026')).toBeVisible();
  expect(pulseQueries.at(-1)).toContain('month=3');
  await expect(page.getByTestId('dashboard-refreshing')).toHaveCount(0);
  await expect(page.getByTestId('dashboard-month')).toBeEnabled();

  // Download opens a format picker; nothing is fetched until a format is chosen.
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  await expect(page.getByTestId('download-format-modal')).toBeVisible();
  expect(exportQueries).toHaveLength(0);

  let download = page.waitForEvent('download');
  await page.getByTestId('download-format-xlsx').click();
  expect((await download).suggestedFilename()).toBe(
    'ringkasan-dashboard-2026-03-01_2026-03-31.xlsx',
  );
  await expect(page.getByTestId('download-format-modal')).toHaveCount(0);
  expect(exportQueries).toHaveLength(1);
  expect(exportQueries[0]).toContain('year=2026');
  expect(exportQueries[0]).toContain('month=3');

  // Without report.export_pdf the PDF choice is off, as on the report pages.
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  await expect(page.getByTestId('download-format-pdf')).toBeDisabled();
  await expect(page.getByTestId('download-format-pdf')).toContainText('Perlu izin Unduh PDF');

  // Esc closes the picker without downloading.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('download-format-modal')).toHaveCount(0);
  expect(exportQueries).toHaveLength(1);

  // With it, PDF opens the shared preview dialog and the file is built in the browser.
  permissions.push('report.export_pdf');
  await page.reload();
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  await page.getByTestId('download-format-pdf').click();
  const preview = page.frameLocator('[data-testid="report-pdf-preview"]');
  await expect(preview.getByText('Ringkasan Dashboard')).toBeVisible();
  await expect(preview.getByText('Tren Pendapatan & Beban')).toBeVisible();
  await expect(preview.getByText('Komposisi Pendapatan')).toBeVisible();
  download = page.waitForEvent('download');
  await page.getByTestId('report-pdf-confirm').click();
  expect((await download).suggestedFilename()).toBe(
    'pt-contoh-ringkasan-dashboard-2026-01-01_2026-12-31.pdf',
  );
  expect(exportQueries).toHaveLength(1);
});
