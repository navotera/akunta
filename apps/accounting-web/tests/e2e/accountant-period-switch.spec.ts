import { expect, test } from '@playwright/test';
import { chooseOption } from './support/select';

const ENTITY_ID = '01J00000000000000000001001';
const OPEN_PERIOD_ID = '01J00000000000000000001002';
const CLOSED_PERIOD_ID = '01J00000000000000000001003';

test('admin can activate another accounting period', async ({ page }) => {
  let targetActivated = false;
  let reopenRequests = 0;

  await page.addInitScript((entityId) => {
    localStorage.setItem('akunta.active_entity_id', entityId);
  }, ENTITY_ID);

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());

    if (url.pathname === '/api/v1/me') {
      await route.fulfill({
        json: {
          data: {
            id: '01J00000000000000000001004',
            name: 'Admin User',
            email: 'admin@example.test',
            roles: ['admin'],
            is_sso_admin: false,
            is_admin: true,
            tenants: [
              {
                id: ENTITY_ID,
                tenant_id: '01J00000000000000000001005',
                name: 'PT Admin',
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

    if (url.pathname === `/api/v1/spa/periods/${CLOSED_PERIOD_ID}/reopen`) {
      reopenRequests += 1;
      targetActivated = true;
      await route.fulfill({ json: { data: periodRecord(CLOSED_PERIOD_ID, '2025', 'open') } });
      return;
    }

    if (url.pathname === '/api/v1/spa/periods') {
      await route.fulfill({
        json: {
          data: [
            periodRecord(OPEN_PERIOD_ID, '2026', 'open'),
            periodRecord(CLOSED_PERIOD_ID, '2025', targetActivated ? 'open' : 'closed'),
          ],
        },
      });
      return;
    }

    await route.fulfill({ json: { data: [] } });
  });

  await page.goto('/periode');
  await page.getByRole('button', { name: /Ditutup \(1\)/ }).click();
  await page
    .getByRole('row')
    .filter({ hasText: '2025' })
    .getByRole('button', { name: 'Aktifkan Kembali' })
    .click();
  await page.getByTestId('period-activation-reason').fill('Perlu melanjutkan pencatatan.');
  await page.getByTestId('period-activation-confirmed').check();
  await page.getByTestId('period-activate').click();

  await expect.poll(() => reopenRequests).toBe(1);
  await page.getByRole('button', { name: /Periode Aktif/ }).click();
  await expect(page.getByRole('row').filter({ hasText: '2025' })).toContainText('Aktif');
});

test('period list defaults to 50 rows and allows changing Per Page', async ({ page }) => {
  await page.addInitScript((entityId) => {
    localStorage.setItem('akunta.active_entity_id', entityId);
  }, ENTITY_ID);
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/v1/me') {
      await route.fulfill({
        json: {
          data: {
            id: 'period-admin',
            name: 'Admin',
            email: 'admin@example.test',
            roles: ['admin'],
            is_admin: true,
            is_sso_admin: false,
            tenants: [
              {
                id: ENTITY_ID,
                name: 'PT Admin',
                is_active: true,
                bookkeeping_mode: 'independent_books',
                max_open_tabs: 8,
              },
            ],
          },
        },
      });
    } else if (url.pathname === '/api/v1/spa/periods') {
      await route.fulfill({
        json: {
          data: Array.from({ length: 60 }, (_, index) => ({
            id: `period-${index}`,
            name: `Periode ${index + 1}`,
            start_date: '2026-01-01',
            end_date: '2026-12-31',
            status: 'open',
          })),
        },
      });
    } else {
      await route.fulfill({ json: { data: [] } });
    }
  });
  await page.goto('/periode');
  await expect(page.getByTestId('period-per-page')).toHaveText('50');
  await expect(page.getByText('Halaman 1 dari 2')).toBeVisible();
  await chooseOption(page.getByTestId('period-per-page'), '25');
  await expect(page.getByText('Halaman 1 dari 3')).toBeVisible();
  await page.getByRole('button', { name: 'Berikutnya' }).click();
  await expect(page.getByText('Halaman 2 dari 3')).toBeVisible();
});

test('explains in plain text why a period cannot be closed or deleted', async ({
  page,
}, testInfo) => {
  await page.addInitScript((entityId) => {
    localStorage.setItem('akunta.active_entity_id', entityId);
  }, ENTITY_ID);
  const refuse = (message: string) => ({
    status: 422,
    json: { message, errors: { period: [message] } },
  });
  await page.route('**/api/v1/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/api/v1/me') {
      await route.fulfill({
        json: {
          data: {
            id: 'period-admin',
            name: 'Admin',
            email: 'admin@example.test',
            roles: ['admin'],
            is_admin: true,
            is_sso_admin: true,
            tenants: [
              {
                id: ENTITY_ID,
                name: 'PT Admin',
                is_active: true,
                bookkeeping_mode: 'independent_books',
              },
            ],
          },
        },
      });
    } else if (pathname === `/api/v1/spa/periods/${OPEN_PERIOD_ID}/close`) {
      await route.fulfill(
        refuse(
          'Selesaikan jurnal Diajukan, Di review, dan Perlu Revisi sebelum menutup periode. Gunakan Nonaktifkan untuk mengunci sementara.',
        ),
      );
    } else if (pathname === `/api/v1/spa/periods/${OPEN_PERIOD_ID}`) {
      await route.fulfill(refuse('Periode ini berisi jurnal sehingga tidak dapat dihapus.'));
    } else if (pathname === '/api/v1/spa/periods') {
      await route.fulfill({ json: { data: [periodRecord(OPEN_PERIOD_ID, '2026', 'open')] } });
    } else {
      await route.fulfill({ json: { data: [] } });
    }
  });

  await page.goto('/periode');
  await page.getByRole('row').filter({ hasText: '2026' }).click();
  const dialog = page.getByTestId('app-dialog');
  for (const { action, title, message } of [
    {
      action: 'Tutup Periode',
      title: 'Periode tidak dapat ditutup',
      message: 'Selesaikan jurnal Diajukan',
    },
    { action: 'Hapus', title: 'Periode tidak dapat dihapus', message: 'Periode ini berisi jurnal' },
  ]) {
    await page.getByRole('dialog').getByRole('button', { name: action, exact: true }).click();
    await page.getByTestId('app-dialog-confirm').click();
    await expect(dialog.getByRole('heading')).toHaveText(title);
    await expect(dialog).toContainText(message);
    await expect(dialog).not.toContainText(/[{}[\]"]/);
    await page.screenshot({
      path: testInfo.outputPath(`error-${action === 'Hapus' ? 'hapus' : 'tutup'}-periode.png`),
    });
    await dialog.getByRole('button', { name: 'Tutup', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  }
});

function periodRecord(id: string, name: string, status: 'open' | 'closed') {
  const year = Number(name);

  return {
    id,
    name,
    start_date: `${year}-01-01`,
    end_date: `${year}-12-31`,
    status,
    closed_at: status === 'closed' ? `${year + 1}-01-01T00:00:00Z` : null,
    closed_by: null,
  };
}
