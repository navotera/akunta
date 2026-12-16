import { expect, test } from '@playwright/test';

const ENTITY_ID = '01J00000000000000000000E01';
const LONG = 'Pendapatan Implementasi dan Integrasi Sistem untuk Klien Korporasi Jangka Panjang';

test('text cut off with an ellipsis shows its full text on hover', async ({ page }) => {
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
                  is_active: true,
                  is_fake_data: false,
                  can_manage_fake_data: false,
                  bookkeeping_mode: 'independent_books',
                  permissions: ['journal.read', 'period.read'],
                },
              ],
            },
          },
        });
        return;
      }
      await route.fulfill({ json: { data: [] } });
    },
  );

  await page.goto('/journals');
  await expect(page.getByTestId('palette-trigger')).toBeVisible();
  await page.evaluate((text) => {
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;top:120px;left:320px;z-index:999;background:#fff';
    host.innerHTML = `
      <span data-testid="cut" style="display:block;width:120px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${text}</span>
      <span data-testid="fits" style="display:block;width:600px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Kas</span>
      <select data-testid="cut-select" style="width:120px"><option>${text}</option></select>`;
    document.body.append(host);
  }, LONG);

  await page.getByTestId('cut').hover();
  await expect(page.getByTestId('overflow-tooltip')).toHaveText(LONG);

  await page.getByTestId('fits').hover();
  await expect(page.getByTestId('overflow-tooltip')).toHaveCount(0);

  await page.getByTestId('cut-select').hover();
  await expect(page.getByTestId('overflow-tooltip')).toHaveText(LONG);
});
