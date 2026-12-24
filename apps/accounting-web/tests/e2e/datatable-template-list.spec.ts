import { expect, test, type Page } from '@playwright/test';
import { chooseOption } from './support/select';

const ENTITY = '01J00000000000000000000981';
const templates = Array.from({ length: 60 }, (_, index) => ({
  id: `01J000000000000000000T${String(index).padStart(4, '0')}`,
  code: `TPL${index}`,
  name: `Template ${String(index + 1).padStart(2, '0')}`,
  description: `Deskripsi ${index}`,
  lines_count: (index * 7) % 13,
  journal_mode: 'internal',
  is_active: true,
}));

async function mockApi(page: Page) {
  await page.addInitScript(
    (entity) => localStorage.setItem('akunta.active_entity_id', entity),
    ENTITY,
  );
  await page.route('**/sanctum/csrf-cookie', (route) => route.fulfill({ status: 204 }));
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    let data: unknown = [];
    if (url.pathname === '/api/v1/me')
      data = {
        id: 'table-reader',
        name: 'Reader',
        email: 'reader@example.test',
        roles: ['viewer'],
        is_admin: false,
        is_sso_admin: false,
        tenants: [
          {
            id: ENTITY,
            name: 'Fixture Table',
            is_active: true,
            bookkeeping_mode: 'independent_books',
            max_open_tabs: 20,
            permissions: ['template.read', 'journal.read', 'account.read', 'period.read'],
          },
        ],
      };
    else if (url.pathname === '/api/v1/spa/journal-templates') data = templates;
    else if (url.pathname === '/api/v1/spa/accounts') data = accounts;
    else if (url.pathname === '/api/v1/spa/installation-onboarding/status')
      data = { completed: true, has_entity: true, entity_count: 1 };
    await route.fulfill({ json: { data, meta: {}, apps: [] } });
  });
}

const accounts = Array.from({ length: 60 }, (_, index) => ({
  id: `account-${index}`,
  code: String(1100 + index),
  name: `Akun ${index}`,
  type: 'asset',
  normal_balance: 'debit',
  is_postable: true,
  is_active: true,
  parent_account_id: null,
  availability: 'both',
}));

const names = (page: Page) =>
  page.locator('tbody tr[data-return-row] td:nth-child(2)').allInnerTexts();

test('Template Jurnal pages, sorts by header and keeps both after opening a row', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/template-jurnal');

  await expect(page.locator('tbody tr[data-return-row]')).toHaveCount(50, { timeout: 20_000 });
  await expect(page.getByText('Halaman 1 dari 2')).toBeVisible();

  const defaultOrder = await names(page);
  const nameHeader = page.getByRole('columnheader', { name: 'Nama' });
  await nameHeader.getByRole('button').click();
  await expect(nameHeader).toHaveAttribute('aria-sort', 'ascending');
  expect((await names(page))[0]).toBe('Template 01');
  await nameHeader.getByRole('button').click();
  await expect(nameHeader).toHaveAttribute('aria-sort', 'descending');
  expect((await names(page))[0]).toBe('Template 60');

  // The third click returns to page 1 of the default order; a fourth starts over.
  await page.getByRole('button', { name: 'Berikutnya' }).click();
  await nameHeader.getByRole('button').click();
  await expect(nameHeader).toHaveAttribute('aria-sort', 'none');
  await expect(page.getByText('Halaman 1 dari 2')).toBeVisible();
  expect(await names(page)).toEqual(defaultOrder);
  await nameHeader.getByRole('button').click();
  await expect(nameHeader).toHaveAttribute('aria-sort', 'ascending');
  await nameHeader.getByRole('button').click();

  await page.getByRole('button', { name: 'Berikutnya' }).click();
  await expect(page.getByText('Halaman 2 dari 2')).toBeVisible();
  await expect(page.locator('tbody tr[data-return-row]')).toHaveCount(10);
  expect((await names(page))[0]).toBe('Template 10');
  await expect(page.locator('tbody tr[data-return-row] td:first-child').first()).toHaveText('51');

  await page.getByRole('cell', { name: 'Deskripsi 9', exact: true }).click();
  await page.waitForURL(/\/journals\/new\?as_template=1/);
  await page.goBack();

  await expect(page.getByText('Halaman 2 dari 2')).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Nama' })).toHaveAttribute(
    'aria-sort',
    'descending',
  );
  expect((await names(page))[0]).toBe('Template 10');
  await expect(page.getByTestId('list-return-highlight')).toBeAttached();
});

test('Template Jurnal rows per page', async ({ page }) => {
  await mockApi(page);
  await page.goto('/template-jurnal');
  await expect(page.locator('tbody tr[data-return-row]')).toHaveCount(50, { timeout: 20_000 });
  await chooseOption(page.getByTestId('template-per-page'), '10');
  await expect(page.locator('tbody tr[data-return-row]')).toHaveCount(10);
  await expect(page.getByText('Halaman 1 dari 6')).toBeVisible();
});

test('the sidebar stays in view and scrolls its own menu', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1100, height: 480 });
  await mockApi(page);
  await page.goto('/template-jurnal');
  await expect(page.locator('tbody tr[data-return-row]')).toHaveCount(50, { timeout: 20_000 });
  const sidebar = page.locator('.ak-sidebar');
  const menu = sidebar.locator('nav');
  for (const group of ['Master', 'Bantuan', 'Ekosistem'])
    await sidebar.getByRole('button', { name: group, exact: true }).click();

  // Scrolling the content leaves the sidebar, its search and its footer in place.
  await page.mouse.move(700, 300);
  await page.mouse.wheel(0, 900);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
  const scrolled = await page.evaluate(() => window.scrollY);
  expect(await sidebar.boundingBox()).toMatchObject({ y: 0, height: 480 });
  await expect(page.getByTestId('palette-trigger')).toBeInViewport();
  await expect(sidebar.getByText(/^Akunta v/)).toBeInViewport();
  // The open tabs stay right below the topbar.
  const topbar = (await page.locator('header').first().boundingBox())!;
  const tabs = (await page.locator('.ak-workspace-tabs').boundingBox())!;
  expect(Math.abs(tabs.y - (topbar.y + topbar.height))).toBeLessThan(1);

  // Scrolling the menu, even past its end, leaves the content where it was.
  await page.mouse.move(100, 300);
  await page.mouse.wheel(0, 2000);
  await expect.poll(() => menu.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await page.mouse.wheel(0, 2000);
  await page.screenshot({ path: testInfo.outputPath('sidebar.png') });
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  expect(await menu.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
});

test('Bagan Akun scrolls inside its table without empty space below the page', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 600 });
  await mockApi(page);
  await page.goto('/akun');
  await expect(page.getByRole('row')).toHaveCount(51, { timeout: 20_000 });
  const extra = await page.evaluate(() => {
    const shell = document.querySelector('.ak-sidebar')!.parentElement!;
    return document.documentElement.scrollHeight - shell.offsetHeight;
  });
  expect(extra).toBeLessThanOrEqual(1);
});
