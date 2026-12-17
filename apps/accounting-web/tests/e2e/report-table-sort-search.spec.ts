import { expect, test, type Page } from '@playwright/test';

const ENTITY = '01J00000000000000000000961';
const accounts = [
  { code: '1101', name: 'Kas Kecil', debit: '500', credit: '0' },
  { code: '1102', name: 'Bank Operasional', debit: '9000', credit: '1000' },
  { code: '1104', name: 'Bank Payroll', debit: '3000', credit: '2500' },
  { code: '2101', name: 'Utang Usaha', debit: '0', credit: '9000' },
].map((a, index) => ({
  id: `acc-${index + 1}`,
  code: a.code,
  name: a.name,
  type: 'asset',
  normal_balance: 'debit',
  total_debit: a.debit,
  total_credit: a.credit,
  balance: String(Math.abs(Number(a.debit) - Number(a.credit))),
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
        id: 'report-reader',
        name: 'Reader',
        email: 'reader@example.test',
        roles: ['viewer'],
        is_admin: false,
        is_sso_admin: false,
        tenants: [
          {
            id: ENTITY,
            name: 'Fixture Report',
            is_active: true,
            bookkeeping_mode: 'independent_books',
            max_open_tabs: 20,
            permissions: ['report.read', 'journal.read', 'account.read', 'period.read'],
          },
        ],
      };
    else if (url.pathname === '/api/v1/spa/reports/trial-balance')
      data = {
        entity_id: ENTITY,
        as_of: '2026-12-17',
        rows: accounts,
        total_debit: '12500',
        total_credit: '12500',
      };
    else if (url.pathname === '/api/v1/spa/installation-onboarding/status')
      data = { completed: true, has_entity: true, entity_count: 1 };
    await route.fulfill({ json: { data, meta: {}, apps: [] } });
  });
}

const codes = (page: Page) =>
  page.locator('tbody tr[data-return-row] td:first-child').allInnerTexts();

test('Neraca Saldo searches and sorts accounts while totals stay over all accounts', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/laporan/neraca-saldo');
  await expect(page.locator('tbody tr[data-return-row]')).toHaveCount(4, { timeout: 20_000 });
  const footer = page.locator('tfoot');
  const totalsBefore = await footer.innerText();

  await page.getByTestId('report-search').fill('bank');
  await expect(page.locator('tbody tr[data-return-row]')).toHaveCount(2);
  await expect(page.getByRole('status')).toContainText('2 akun cocok');
  expect(await footer.innerText()).toBe(totalsBefore);

  const saldo = page.getByRole('columnheader', { name: 'Saldo' });
  await saldo.getByRole('button').click();
  await saldo.getByRole('button').click();
  await expect(saldo).toHaveAttribute('aria-sort', 'descending');
  expect(await codes(page)).toEqual(['1102', '1104']);

  await page.locator('tbody tr[data-return-row]').first().click();
  await page.waitForURL(/\/laporan\/buku-besar\?account_id=acc-2/);
  await page.goBack();

  await expect(page.getByTestId('report-search')).toHaveValue('bank');
  await expect(page.getByRole('columnheader', { name: 'Saldo' })).toHaveAttribute(
    'aria-sort',
    'descending',
  );
  expect(await codes(page)).toEqual(['1102', '1104']);
});
