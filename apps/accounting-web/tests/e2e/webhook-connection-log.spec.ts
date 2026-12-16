import { expect, test } from '@playwright/test';

const ENTITY = '01J00000000000000000000971';
const WEBHOOK = '01J00000000000000000000972';
const logs = Array.from({ length: 25 }, (_, index) => ({
  id: `log-${String(index + 1).padStart(2, '0')}`,
  app_code: 'poso',
  description: null,
  url: 'https://example.test/hook',
  event: 'journal.posted',
  status: 'success',
  response_code: 200,
  attempts: 1,
  error: null,
  created_at: `2026-11-${String((index % 28) + 1).padStart(2, '0')}T08:00:00Z`,
  last_tried_at: null,
}));

test('a webhook connection log pages by 10 without its own search or Per Page', async ({
  page,
}) => {
  await page.addInitScript(
    (entity) => localStorage.setItem('akunta.active_entity_id', entity),
    ENTITY,
  );
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    let data: unknown = [];
    if (url.pathname === '/api/v1/me')
      data = {
        id: 'webhook-admin',
        name: 'Admin',
        email: 'admin@example.test',
        roles: ['admin'],
        is_admin: true,
        is_sso_admin: true,
        tenants: [
          {
            id: ENTITY,
            name: 'Fixture Webhook',
            is_active: true,
            bookkeeping_mode: 'independent_books',
            max_open_tabs: 20,
          },
        ],
      };
    else if (url.pathname === '/api/v1/spa/webhooks')
      data = [
        {
          id: WEBHOOK,
          entity_id: ENTITY,
          app_code: 'poso',
          description: 'Fixture hook',
          event: 'journal.posted',
          url: 'https://example.test/hook',
          is_active: true,
          created_at: '2026-11-01T00:00:00Z',
          last_used_at: null,
        },
      ];
    else if (url.pathname === `/api/v1/spa/webhooks/${WEBHOOK}/logs`) data = logs;
    else if (url.pathname === '/api/v1/spa/installation-onboarding/status')
      data = { completed: true, has_entity: true, entity_count: 1 };
    await route.fulfill({ json: { data, meta: {}, retention_months: 12 } });
  });

  await page.goto('/integrasi');
  await page.getByText('Fixture hook').click({ timeout: 20_000 });

  const pager = page.getByRole('navigation', { name: 'Navigasi halaman log koneksi webhook' });
  await expect(pager.getByText('Halaman 1 dari 3')).toBeVisible();
  await expect(pager.getByRole('combobox')).toHaveCount(0);
  await expect(page.getByRole('searchbox', { name: /log koneksi/i })).toHaveCount(0);
  const logTable = page.locator('table table');
  await expect(logTable.locator('tbody tr')).toHaveCount(10);

  await pager.getByRole('button', { name: 'Berikutnya' }).click();
  await pager.getByRole('button', { name: 'Berikutnya' }).click();
  await expect(pager.getByText('Halaman 3 dari 3')).toBeVisible();
  await expect(logTable.locator('tbody tr')).toHaveCount(5);
});
