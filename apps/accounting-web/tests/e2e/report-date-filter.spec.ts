import { expect, test } from '@playwright/test';

const ENTITY_ID = '01J00000000000000000002001';
const PERIOD_2026 = '01J00000000000000000002002';
const PERIOD_2025 = '01J00000000000000000002003';

function localIso(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function period(id: string, year: number, status: 'open' | 'closed') {
  return {
    id,
    name: `Periode ${year}`,
    start_date: `${year}-01-01`,
    end_date: `${year}-12-31`,
    status,
    closed_at: null,
    closed_by: null,
  };
}

const emptySection = { lines: [], total: '0.00' };

test('laporan defaults to the active period, shows its dates and supports a custom range', async ({
  page,
}) => {
  const today = new Date();
  const year = today.getFullYear();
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
            id: '01J00000000000000000002004',
            name: 'Admin User',
            email: 'admin@example.test',
            roles: ['admin'],
            is_sso_admin: false,
            is_admin: true,
            tenants: [
              {
                id: ENTITY_ID,
                tenant_id: '01J00000000000000000002005',
                name: 'PT Laporan',
                slug: null,
                theme_color: 'blue',
                logo_url: null,
                is_active: true,
                archived_at: null,
                scheduled_deletion_at: null,
                is_fake_data: false,
                demo_dataset_version: null,
                can_manage_fake_data: false,
                bookkeeping_mode: 'independent_books',
                date_format: 'YYYY-MM-DD',
                issue_report_url: null,
                last_activity_at: null,
              },
            ],
          },
        },
      });
      return;
    }

    if (url.pathname === '/api/v1/spa/periods') {
      await route.fulfill({
        json: {
          data: [period(PERIOD_2025, year - 1, 'closed'), period(PERIOD_2026, year, 'open')],
        },
      });
      return;
    }

    if (url.pathname === '/api/v1/spa/reports/income-statement') {
      requests.push({
        start: url.searchParams.get('period_start'),
        end: url.searchParams.get('period_end'),
      });
      await route.fulfill({
        json: {
          data: {
            entity_id: ENTITY_ID,
            period_start: url.searchParams.get('period_start'),
            period_end: url.searchParams.get('period_end'),
            revenue: emptySection,
            cogs: emptySection,
            gross_profit: '0.00',
            expenses: emptySection,
            net_income: '0.00',
          },
          meta: { entity_id: ENTITY_ID, entity_name: 'PT Laporan', generated_at: '2026-01-01' },
        },
      });
      return;
    }

    await route.fulfill({ json: { data: [] } });
  });

  await page.goto('/laporan/laba-rugi');

  // Default: the active period. Its dates are not printed beside or inside the dropdown; they
  // appear as a tooltip when hovering it. The first paint compiles the whole app on a cold dev
  // server, so allow extra time here only.
  const select = page.getByTestId('report-period');
  await expect(select).toHaveText(`Periode ${year}`, { timeout: 30_000 });
  await expect(page.getByTestId('report-period-range')).toHaveCount(0);
  await expect(page.locator('span[title]', { has: select })).toHaveAttribute(
    'title',
    `Periode ${year}: ${year}-01-01 s/d ${year}-12-31`,
  );
  await select.click();
  await expect(page.getByRole('option', { name: `Periode ${year}` })).toHaveAttribute(
    'title',
    `${year}-01-01 s/d ${year}-12-31`,
  );
  await page.keyboard.press('Escape');
  await expect
    .poll(() => requests.at(-1))
    .toEqual({ start: `${year}-01-01`, end: `${year}-12-31` });

  // Custom range: 1 Jan this year → today.
  await page.getByTestId('report-range-mode-custom').click();
  await expect(page.getByTestId('report-period')).toHaveCount(0);
  await expect(page.getByTestId('report-period-start')).toHaveAttribute(
    'data-value',
    `${year}-01-01`,
  );
  await expect(page.getByTestId('report-period-end')).toHaveAttribute(
    'data-value',
    localIso(today),
  );

  await page.getByTestId('report-run').click();
  await expect
    .poll(() => requests.at(-1))
    .toEqual({ start: `${year}-01-01`, end: localIso(today) });

  // Back to period mode restores the period selection.
  await page.getByTestId('report-range-mode-period').click();
  await expect(page.getByTestId('report-period')).toHaveText(`Periode ${year}`);
});
