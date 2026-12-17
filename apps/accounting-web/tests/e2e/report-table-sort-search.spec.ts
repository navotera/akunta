import { expect, test, type Page } from '@playwright/test';

import type { BalanceSheetData, IncomeStatementData } from '../../src/lib/api/reporting.js';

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

function section(prefix: number, name: string, fiscal: boolean) {
  return {
    lines: ['90', '800', '1000'].map((balance, index) => ({
      id: `${prefix}-${index}`,
      code: String(prefix + index),
      name: index === 2 ? `Umum ${name}` : `Cabang ${name} ${index + 1}`,
      type: 'asset',
      normal_balance: 'debit' as const,
      total_debit: balance,
      total_credit: '0',
      balance: fiscal ? String(Number(balance) * 2) : balance,
    })),
    total: fiscal ? '3780' : '1890',
  };
}

function incomeStatement(fiscal = false): IncomeStatementData {
  return {
    entity_id: ENTITY,
    period_start: '2026-12-01',
    period_end: '2026-12-17',
    revenue: section(4101, 'Pendapatan', fiscal),
    cogs: section(5101, 'HPP', fiscal),
    expenses: section(6101, 'Beban', fiscal),
    gross_profit: '0',
    net_income: fiscal ? '-3780' : '-1890',
  };
}

function balanceSheet(fiscal = false): BalanceSheetData {
  return {
    entity_id: ENTITY,
    as_of: '2026-12-17',
    assets: section(1101, 'Aset', fiscal),
    liabilities: section(2101, 'Utang', fiscal),
    equity: { ...section(3101, 'Modal', fiscal), net_income_ytd: fiscal ? '-3780' : '-1890' },
    balanced: true,
  };
}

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
    else if (url.pathname === '/api/v1/spa/reports/income-statement')
      data =
        url.searchParams.get('journal_mode') === 'both'
          ? { ...incomeStatement(), fiscal: incomeStatement(true) }
          : incomeStatement(url.searchParams.get('journal_mode') === 'fiscal');
    else if (url.pathname === '/api/v1/spa/reports/balance-sheet')
      data =
        url.searchParams.get('journal_mode') === 'both'
          ? { ...balanceSheet(), fiscal: balanceSheet(true) }
          : balanceSheet(url.searchParams.get('journal_mode') === 'fiscal');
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

function rowLabels(page: Page) {
  return page
    .locator('tbody tr')
    .evaluateAll((rows) =>
      rows.map((row) =>
        [...row.querySelectorAll('td')].map((cell) => cell.textContent?.trim()).find(Boolean),
      ),
    );
}

test('Laba Rugi searches and sorts every section in single and comparison views', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/laporan/laba-rugi');

  for (const book of ['Intern', 'Intern & Fiskal']) {
    const search = page.getByTestId('report-search');
    await search.fill('');
    if (book === 'Intern & Fiskal') await page.getByText(book, { exact: true }).click();
    const amount = page.getByRole('columnheader', {
      name: book === 'Intern' ? 'Nilai' : 'Fiskal',
      exact: true,
    });
    await expect(amount).toBeVisible();
    const totals = page.locator('tbody tr').filter({ hasText: /Total |Laba Kotor|Laba Bersih/ });
    await expect(totals).toHaveCount(5);
    const totalsBefore = await totals.allInnerTexts();

    await search.fill('cabang');
    const note = page.getByRole('status');
    await expect(note).toContainText('6 akun cocok');
    await expect(note).toContainText('Total dan subtotal tetap dihitung dari semua akun.');
    await expect(page.getByText('Umum Pendapatan')).toHaveCount(0);
    expect(await totals.allInnerTexts()).toEqual(totalsBefore);

    await amount.getByRole('button').click();
    await expect(amount).toHaveAttribute('aria-sort', 'ascending');
    await expect
      .poll(() => rowLabels(page))
      .toEqual([
        'Pendapatan',
        '4101',
        '4102',
        'Total Pendapatan',
        'Harga Pokok Penjualan',
        '5101',
        '5102',
        'Total Harga Pokok Penjualan',
        'Beban Operasional',
        '6101',
        '6102',
        'Total Beban Operasional',
        'Laba Kotor',
        'Laba Bersih (YTD)',
      ]);

    await amount.getByRole('button').click();
    await expect(amount).toHaveAttribute('aria-sort', 'descending');
    await expect
      .poll(() => rowLabels(page))
      .toEqual([
        'Pendapatan',
        '4102',
        '4101',
        'Total Pendapatan',
        'Harga Pokok Penjualan',
        '5102',
        '5101',
        'Total Harga Pokok Penjualan',
        'Beban Operasional',
        '6102',
        '6101',
        'Total Beban Operasional',
        'Laba Kotor',
        'Laba Bersih (YTD)',
      ]);

    await search.fill('tidak cocok');
    await expect(note).toContainText('0 akun cocok');
    await expect(page.getByText('Tidak ada akun yang cocok.', { exact: true })).toHaveCount(3);
    expect(await totals.allInnerTexts()).toEqual(totalsBefore);
  }
});

test('Neraca searches all sections and sorts each section above its original total', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/laporan/neraca');

  for (const book of ['Intern', 'Intern & Fiskal']) {
    const search = page.getByTestId('report-search');
    await search.fill('');
    if (book === 'Intern & Fiskal') await page.getByText(book, { exact: true }).click();
    const amounts = page.getByRole('columnheader', {
      name: book === 'Intern' ? 'Intern' : 'Fiskal',
      exact: true,
    });
    await expect(amounts).toHaveCount(2);
    const totals = page.locator('tbody tr').filter({ hasText: /Total |Laba Bersih YTD/ });
    await expect(totals).toHaveCount(5);
    const totalsBefore = await totals.allInnerTexts();

    await search.fill('cabang');
    const note = page.getByRole('status');
    await expect(note).toContainText('6 akun cocok');
    await expect(note).toContainText('Total dan subtotal tetap dihitung dari semua akun.');
    await expect(page.getByText('Umum Modal')).toHaveCount(0);
    expect(await totals.allInnerTexts()).toEqual(totalsBefore);

    const assetAmount = amounts.first();
    await assetAmount.getByRole('button').click();
    await expect(assetAmount).toHaveAttribute('aria-sort', 'ascending');
    await assetAmount.getByRole('button').click();
    await expect(assetAmount).toHaveAttribute('aria-sort', 'descending');
    const liabilityAndEquityAmount = amounts.last();
    await liabilityAndEquityAmount.getByRole('button').click();
    await expect(liabilityAndEquityAmount).toHaveAttribute('aria-sort', 'ascending');
    await liabilityAndEquityAmount.getByRole('button').click();
    await expect(liabilityAndEquityAmount).toHaveAttribute('aria-sort', 'descending');
    await expect
      .poll(() => rowLabels(page))
      .toEqual([
        '1102',
        '1101',
        'Total Aset',
        'Liabilitas',
        '2102',
        '2101',
        'Total Liabilitas',
        'Ekuitas',
        '3102',
        '3101',
        '-',
        'Total Ekuitas',
        'Total Liabilitas + Ekuitas',
      ]);

    await search.fill('tidak cocok');
    await expect(note).toContainText('0 akun cocok');
    await expect(page.getByText('Tidak ada akun yang cocok.', { exact: true })).toHaveCount(3);
    expect(await totals.allInnerTexts()).toEqual(totalsBefore);
  }
});
