import { expect, test } from '@playwright/test';

const ENTITY_ID = '01J00000000000000000000F01';

test('Ctrl+K opens the command menu, filters pages, and Enter navigates', async ({ page }) => {
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/v1/me') {
        await route.fulfill({
          json: {
            data: {
              id: '01J00000000000000000000F02',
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
                  tenant_id: '01J00000000000000000000F03',
                  name: 'PT Contoh',
                  slug: null,
                  is_active: true,
                  is_fake_data: false,
                  can_manage_fake_data: false,
                  bookkeeping_mode: 'independent_books',
                  permissions: ['dashboard.read', 'journal.read', 'period.read'],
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

  await page.keyboard.press('Control+k');
  const palette = page.getByTestId('command-palette');
  await expect(palette).toBeVisible();
  const input = palette.getByRole('combobox', { name: 'Pencarian' });
  await expect(input).toBeFocused();

  await expect(palette.getByRole('option', { name: /Dashboard/ })).toBeVisible();
  await input.fill('periode');
  await expect(palette.getByRole('option', { name: /Periode/ }).first()).toBeVisible();
  await expect(palette.getByRole('option', { name: /Dashboard/ })).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();

  await page.getByTestId('palette-trigger').click();
  await expect(palette).toBeVisible();
  await expect(input).toHaveValue('');
  await input.fill('periode');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/periode/);
  await expect(palette).toBeHidden();
});
