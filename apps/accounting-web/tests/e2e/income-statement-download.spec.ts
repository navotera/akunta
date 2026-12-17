import { expect, test } from '@playwright/test';

const ENTITY_ID = '01J00000000000000000000E01';
const section = (total: string) => ({
  lines: [{ id: 'acc-1', code: '4101', name: 'Penjualan', type: 'revenue', balance: total }],
  total,
});

function incomeStatement(query: URLSearchParams) {
  const book = (total: string) => ({
    entity_id: ENTITY_ID,
    // The server echoes the range it computed; the download must reuse it.
    period_start: query.get('period_start'),
    period_end: query.get('period_end'),
    revenue: section(total),
    cogs: { lines: [], total: '0.00' },
    gross_profit: total,
    expenses: { lines: [], total: '0.00' },
    net_income: total,
  });
  const both = query.get('journal_mode') === 'both';

  return {
    data: { ...book('500000.00'), ...(both ? { fiscal: book('400000.00') } : {}) },
    meta: { entity_id: ENTITY_ID, entity_name: 'PT Contoh', generated_at: '2026-12-16T00:00:00Z' },
  };
}

test('Laba Rugi downloads the range and book that are on screen', async ({ page }) => {
  const reportQueries: URLSearchParams[] = [];
  const exportQueries: URLSearchParams[] = [];

  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/v1/me') {
        await route.fulfill({
          json: {
            data: {
              id: '01J00000000000000000000E02',
              name: 'Akuntan',
              email: 'akuntan@example.test',
              roles: [],
              is_sso_admin: false,
              is_platform_admin: false,
              is_admin: false,
              organization: null,
              tenants: [
                {
                  id: ENTITY_ID,
                  tenant_id: '01J00000000000000000000E03',
                  name: 'PT Contoh',
                  slug: null,
                  theme_color: 'blue',
                  logo_url: null,
                  is_active: true,
                  is_fake_data: false,
                  demo_dataset_version: null,
                  can_manage_fake_data: false,
                  bookkeeping_mode: 'independent_books',
                  issue_report_url: null,
                  permissions: ['report.read', 'journal.read', 'period.read'],
                },
              ],
            },
          },
        });
        return;
      }
      if (url.pathname === '/api/v1/spa/reports/income-statement') {
        reportQueries.push(url.searchParams);
        await route.fulfill({ json: incomeStatement(url.searchParams) });
        return;
      }
      if (url.pathname === '/api/v1/spa/reports/income-statement/export') {
        exportQueries.push(url.searchParams);
        const suffix =
          url.searchParams.get('journal_mode') === 'both' ? 'intern-fiskal' : 'internal';
        const format = url.searchParams.get('format') ?? 'xlsx';
        await route.fulfill({
          body: format,
          headers: {
            'Content-Type':
              format === 'pdf'
                ? 'application/pdf'
                : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': `attachment; filename="laba-rugi-${suffix}.${format}"`,
          },
        });
        return;
      }
      await route.fulfill({ json: { data: [] } });
    },
  );

  await page.goto('/laporan/laba-rugi');
  await expect(page.getByTestId('report-download')).toBeEnabled();
  const shown = reportQueries.at(-1)!;

  await page.getByTestId('report-download').click();
  let download = page.waitForEvent('download');
  await page.getByTestId('download-format-xlsx').click();
  expect((await download).suggestedFilename()).toBe('laba-rugi-internal.xlsx');
  expect(exportQueries.at(-1)?.get('format')).toBe('xlsx');
  expect(exportQueries.at(-1)?.get('period_start')).toBe(shown.get('period_start'));
  expect(exportQueries.at(-1)?.get('period_end')).toBe(shown.get('period_end'));
  expect(exportQueries.at(-1)?.get('journal_mode')).toBe('internal');

  await page
    .getByRole('group', { name: 'Pilih buku laporan' })
    .getByText('Intern & Fiskal')
    .click();
  await expect.poll(() => reportQueries.at(-1)?.get('journal_mode')).toBe('both');
  await expect(page.getByTestId('report-download')).toBeEnabled();

  await page.getByTestId('report-download').click();
  download = page.waitForEvent('download');
  await page.getByTestId('download-format-xlsx').click();
  expect((await download).suggestedFilename()).toBe('laba-rugi-intern-fiskal.xlsx');
  expect(exportQueries.at(-1)?.get('journal_mode')).toBe('both');

  // PDF goes through the PDF dialog, which needs report.export_pdf: without it the choice is off.
  await page.getByTestId('report-download').click();
  await expect(page.getByTestId('download-format-pdf')).toBeDisabled();
  await expect(page.getByTestId('download-format-pdf')).toContainText('Perlu izin Unduh PDF');
});
