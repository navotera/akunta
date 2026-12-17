import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const ENTITY_ID = '01J00000000000000000003001';
const PERIOD_ID = '01J00000000000000000003002';

async function mockWorkspace(page: Page, extraAccounts = 0) {
  const rows = [
    {
      id: 'acc-1',
      code: '1-100',
      name: 'Kas Besar',
      type: 'asset',
      normal_balance: 'debit',
      total_debit: '1500.00',
      total_credit: '0.00',
      balance: '1500.00',
    },
    {
      id: 'acc-2',
      code: '3-100',
      name: 'Modal Disetor',
      type: 'equity',
      normal_balance: 'credit',
      total_debit: '0.00',
      total_credit: '1500.00',
      balance: '-1500.00',
    },
    ...Array.from({ length: extraAccounts }, (_, i) => ({
      id: `extra-${i}`,
      code: `9-${String(i).padStart(3, '0')}`,
      name: `Akun Tambahan ${i}`,
      type: 'asset',
      normal_balance: 'debit',
      total_debit: '10.00',
      total_credit: '0.00',
      balance: '10.00',
    })),
  ];
  const year = new Date().getFullYear();

  await page.addInitScript((entityId) => {
    localStorage.setItem('akunta.active_entity_id', entityId);
  }, ENTITY_ID);

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());

    if (url.pathname === '/api/v1/me') {
      await route.fulfill({
        json: {
          data: {
            id: '01J00000000000000000003003',
            name: 'Dede Admin',
            email: 'admin@example.test',
            roles: ['admin'],
            is_sso_admin: false,
            is_admin: true,
            tenants: [
              {
                id: ENTITY_ID,
                tenant_id: '01J00000000000000000003004',
                name: 'PT Contoh Sejahtera',
                slug: null,
                theme_color: 'blue',
                logo_url: null,
                address: 'Jl. Contoh No. 1, Jakarta',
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
          data: [
            {
              id: PERIOD_ID,
              name: `Periode ${year}`,
              start_date: `${year}-01-01`,
              end_date: `${year}-12-31`,
              status: 'open',
              closed_at: null,
              closed_by: null,
            },
          ],
        },
      });
      return;
    }

    if (url.pathname === '/api/v1/spa/reports/trial-balance') {
      await route.fulfill({
        json: {
          data: {
            as_of: url.searchParams.get('as_of'),
            entity_id: ENTITY_ID,
            total_debit: '1500.00',
            total_credit: '1500.00',
            rows,
          },
          meta: { entity_id: ENTITY_ID, entity_name: 'PT Contoh Sejahtera', generated_at: 'now' },
        },
      });
      return;
    }

    await route.fulfill({ json: { data: [] } });
  });
}

test('report can be downloaded as PDF with workspace header and chosen options', async ({
  page,
}, testInfo) => {
  await mockWorkspace(page);

  await page.goto('/laporan/neraca-saldo');

  const open = page.getByTestId('report-download');
  await expect(open).toBeEnabled({ timeout: 30_000 });
  await open.click();
  await page.getByTestId('download-format-pdf').click();

  const dialog = page.getByTestId('report-pdf-dialog');
  await expect(dialog).toContainText('PT Contoh Sejahtera');
  // Company address (Entity Profile) is on by default.
  await expect(dialog.getByTestId('pdf-opt-address')).toBeChecked();

  // Nothing is downloaded yet: the dialog shows a light HTML preview of the report, not a PDF.
  const preview = dialog.getByTestId('report-pdf-preview');
  await expect(preview).toHaveAttribute('srcdoc', /PT Contoh Sejahtera/);
  const frame = page.frameLocator('[data-testid="report-pdf-preview"]');
  await expect(frame.getByText('Kas Besar')).toBeVisible();
  await expect(frame.getByText('Jl. Contoh No. 1, Jakarta')).toBeVisible();
  await expect(frame.getByText('BI', { exact: true })).toBeVisible();

  // Options update the preview right away (no debounce for checkboxes).
  await dialog.getByTestId('pdf-opt-address').uncheck();
  await expect(frame.getByText('Jl. Contoh No. 1, Jakarta')).toHaveCount(0, { timeout: 1500 });
  await dialog.getByTestId('pdf-opt-address').check();
  await expect(frame.getByText('Jl. Contoh No. 1, Jakarta')).toBeVisible({ timeout: 1500 });

  await dialog.getByTestId('pdf-opt-generated-by').check();
  await expect(frame.getByText(/oleh Dede Admin/)).toBeVisible({ timeout: 1500 });
  await dialog.getByTestId('pdf-opt-footnote').fill('Catatan kaki uji.');
  await expect(frame.getByText('Catatan kaki uji.')).toBeVisible({ timeout: 1500 });

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByTestId('report-pdf-confirm').click(),
  ]);

  expect(download.suggestedFilename()).toMatch(
    /^pt-contoh-sejahtera-neraca-saldo-\d{4}-\d{2}-\d{2}\.pdf$/,
  );
  const target = testInfo.outputPath('neraca-saldo.pdf');
  await download.saveAs(target);
  const bytes = (await readFile(target)).toString('latin1');
  expect(bytes.startsWith('%PDF-')).toBe(true);
  expect(bytes).toContain('PT Contoh Sejahtera');
  expect(bytes).toContain('Neraca Saldo');
  expect(bytes).toContain('Kas Besar');
  expect(bytes).toContain('Jl. Contoh No. 1, Jakarta');
  expect(bytes).toContain('Catatan kaki uji.');
  expect(bytes).toContain('Dibuat pada');
  expect(bytes).toContain('oleh Dede Admin');
  await expect(dialog).toHaveCount(0);

  // Options are remembered for the workspace; the footnote is pre-filled next time.
  await open.click();
  await page.getByTestId('download-format-pdf').click();
  await expect(page.getByTestId('pdf-opt-footnote')).toHaveValue('Catatan kaki uji.');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('report-pdf-dialog')).toHaveCount(0);
});

test('toggling an option keeps the preview scroll position', async ({ page }) => {
  await mockWorkspace(page, 150);
  await page.goto('/laporan/neraca-saldo');
  await expect(page.getByTestId('report-download')).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId('report-download').click();
  await page.getByTestId('download-format-pdf').click();

  const dialog = page.getByTestId('report-pdf-dialog');
  const frameLocator = page.frameLocator('[data-testid="report-pdf-preview"]');
  await expect(frameLocator.getByText('Akun Tambahan 5', { exact: true })).toBeAttached();

  const handle = await dialog.getByTestId('report-pdf-preview').elementHandle();
  const frame = await handle!.contentFrame();
  expect(frame).not.toBeNull();

  await frame!.evaluate(() => window.scrollTo(0, 700));
  const before = await frame!.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(300);

  // Page numbers off: the preview is rebuilt, but the reader stays where they were.
  await dialog.getByTestId('pdf-opt-page-numbers').uncheck();
  await expect(frameLocator.getByText(/Halaman \d+ dari/)).toHaveCount(0, { timeout: 1500 });
  expect(await frame!.evaluate(() => window.scrollY)).toBe(before);

  await dialog.getByTestId('pdf-opt-page-numbers').check();
  await expect(frameLocator.getByText(/Halaman 1 dari/)).toBeAttached({ timeout: 1500 });
  expect(await frame!.evaluate(() => window.scrollY)).toBe(before);
});

test('Download offers PDF and Excel; Excel exports the date and book on screen', async ({
  page,
}) => {
  await mockWorkspace(page);
  const exports: URLSearchParams[] = [];
  // Registered after mockWorkspace, so it answers the export request first.
  await page.route('**/api/v1/spa/reports/trial-balance/export**', async (route) => {
    exports.push(new URL(route.request().url()).searchParams);
    await route.fulfill({
      body: 'xlsx',
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="neraca-saldo-internal-2026-12-31.xlsx"',
      },
    });
  });
  await page.goto('/laporan/neraca-saldo');

  await expect(page.getByTestId('report-download')).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId('report-download').click();
  const picker = page.getByTestId('download-format-modal');
  await expect(picker.getByTestId('download-format-pdf')).toBeEnabled();
  const download = page.waitForEvent('download');
  await picker.getByTestId('download-format-xlsx').click();
  expect((await download).suggestedFilename()).toBe('neraca-saldo-internal-2026-12-31.xlsx');
  expect(exports.at(-1)?.get('journal_mode')).toBe('internal');
  expect(exports.at(-1)?.get('as_of')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await expect(picker).toHaveCount(0);
  await expect(page.getByTestId('report-pdf-dialog')).toHaveCount(0);
});
