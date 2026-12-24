import { expect, test, type Page } from '@playwright/test';
import type { GeneralLedgerData, GeneralLedgerLine } from '../../src/lib/api/reporting';
import type { SourceRefAggregateMeta, SourceRefAggregateRow } from '../../src/lib/api/source-ref';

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
const ledgerLines: GeneralLedgerLine[] = [
  { number: 'JU-001', line_memo: 'Setoran bank', debit: '900', credit: '0', balance: '1000' },
  { number: 'JU-002', line_memo: null, debit: '80', credit: '0', balance: '1080' },
  { number: 'JU-003', line_memo: 'Biaya operasional', debit: '0', credit: '30', balance: '1050' },
].map((line, index) => ({
  ...line,
  journal_id: `journal-${index + 1}`,
  line_id: `entry-${index + 1}`,
  date: index === 2 ? '2026-12-03' : '2026-12-01',
  journal_memo: index === 1 ? 'Transfer bank' : null,
  reference: null,
  source_app: null,
  source_ref_type: null,
  source_ref_id: null,
  metadata: null,
}));

const ledger: GeneralLedgerData = {
  account: { ...accounts[0], normal_balance: 'debit' },
  period_start: '2026-12-01',
  period_end: '2026-12-31',
  opening: '100',
  ending: '1050',
  total_debit: '980',
  total_credit: '30',
  lines: ledgerLines,
};

const fiscalLedger: GeneralLedgerData = {
  ...ledger,
  opening: '0',
  ending: '400',
  total_debit: '400',
  total_credit: '0',
  lines: [
    {
      ...ledgerLines[0],
      journal_id: 'journal-fiscal',
      line_id: 'entry-fiscal',
      number: 'JF-001',
      line_memo: 'Setoran bank fiskal',
      debit: '400',
      balance: '400',
    },
  ],
};

const sourceRows: SourceRefAggregateRow[] = [
  { ref_id: 'ref-1', code: 'C1', label: 'Toko Alfa', total_debit: '900', entry_count: 2 },
  { ref_id: 'ref-2', code: 'C2', label: 'Toko Beta', total_debit: '80', entry_count: 1 },
  { ref_id: 'ref-3', code: 'C3', label: 'Pemasok Gamma', total_debit: '500', entry_count: 3 },
].map((row) => ({ ...row, total_credit: '0', net: row.total_debit }));
const fiscalSourceRow: SourceRefAggregateRow = {
  ref_id: 'ref-4',
  code: 'C4',
  label: 'Toko Fiskal',
  total_debit: '400',
  total_credit: '0',
  net: '400',
  entry_count: 1,
};

const sourceMeta: SourceRefAggregateMeta = {
  source_app: 'fixture',
  ref_type: 'customer',
  period_start: ledger.period_start,
  period_end: ledger.period_end,
  totals: { debit: '1480', credit: '0' },
};

async function mockApi(page: Page) {
  await page.addInitScript(
    (entity) => localStorage.setItem('akunta.active_entity_id', entity),
    ENTITY,
  );
  await page.route('**/sanctum/csrf-cookie', (route) => route.fulfill({ status: 204 }));
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    let data: unknown = [];
    let meta: unknown = {};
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
    else if (url.pathname === '/api/v1/spa/accounts') data = accounts;
    else if (url.pathname === '/api/v1/spa/source-refs')
      data = [...sourceRows, fiscalSourceRow].map((row) => ({
        ...row,
        source_app: sourceMeta.source_app,
        ref_type: sourceMeta.ref_type,
        last_seen_at: null,
      }));
    else if (url.pathname === '/api/v1/spa/reports/general-ledger') {
      const mode = url.searchParams.get('journal_mode');
      data =
        mode === 'both'
          ? { ...ledger, fiscal: fiscalLedger }
          : mode === 'fiscal'
            ? fiscalLedger
            : ledger;
    } else if (url.pathname === '/api/v1/spa/reports/by-source-ref') {
      const isFiscal = url.searchParams.get('journal_mode') === 'fiscal';
      data = isFiscal ? [fiscalSourceRow] : sourceRows;
      meta = isFiscal ? { ...sourceMeta, totals: { debit: '400', credit: '0' } } : sourceMeta;
    } else if (url.pathname === '/api/v1/spa/installation-onboarding/status')
      data = { completed: true, has_entity: true, entity_count: 1 };
    await route.fulfill({ json: { data, meta, apps: [] } });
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

    const defaultOrder = await rowLabels(page);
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

    // The third click restores every section, not only the first.
    await amount.getByRole('button').click();
    await expect(amount).toHaveAttribute('aria-sort', 'none');
    expect(await rowLabels(page)).toEqual(defaultOrder);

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

test('Buku Besar sorts and searches ledger lines while balances stay tied to their entries', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/laporan/buku-besar');
  const lines = page.locator('tbody tr[data-return-row]');
  const opening = page.locator('tbody tr').first();
  const footer = page.locator('table tr').last();
  const search = page.getByTestId('report-search');
  const runningNote = page.getByText('Saldo berjalan dihitung menurut urutan tanggal.');
  await expect(lines).toHaveCount(3);
  await expect(runningNote).toHaveCount(0);
  const totalsBefore = await footer.innerText();
  const openingBefore = await opening.innerText();
  const bankBalance = await lines.filter({ hasText: 'JU-002' }).locator('td').last().innerText();

  await search.fill('bank');
  await expect(lines.locator('td:nth-child(2)')).toHaveText(['JU-001', 'JU-002']);
  await expect(page.getByRole('status')).toContainText(
    '2 baris cocok. Total dan subtotal tetap dihitung dari semua baris.',
  );
  await page.getByRole('button', { name: 'Debit', exact: true }).click();
  await expect(lines.locator('td:nth-child(2)')).toHaveText(['JU-002', 'JU-001']);
  await expect(lines.first().locator('td').last()).toHaveText(bankBalance);
  await expect(runningNote).toBeVisible();
  await expect(opening).toHaveText(openingBefore, { useInnerText: true });
  await expect(footer).toHaveText(totalsBefore, { useInnerText: true });

  const dateSort = page.getByRole('columnheader', { name: 'Tanggal' });
  await dateSort.getByRole('button').click();
  await expect(lines.locator('td:nth-child(2)')).toHaveText(['JU-001', 'JU-002']);
  await expect(runningNote).toHaveCount(0);
  await dateSort.getByRole('button').click();
  await expect(lines.locator('td:nth-child(2)')).toHaveText(['JU-002', 'JU-001']);
  await expect(runningNote).toBeVisible();

  await page.getByRole('radio', { name: 'Intern & Fiskal' }).click();
  await expect(lines).toHaveCount(3);
  const comparisonTotals = await footer.innerText();
  const comparisonOpening = await opening.innerText();
  await search.fill('JU-00');
  await expect(lines.locator('td:nth-child(2)')).toHaveText(['JU-001', 'JU-002', 'JU-003']);
  const internDebit = page
    .locator('thead tr')
    .nth(1)
    .getByRole('columnheader', { name: 'Intern' })
    .first();
  await internDebit.getByRole('button').click();
  await expect(lines.locator('td:nth-child(2)')).toHaveText(['JU-003', 'JU-002', 'JU-001']);
  await expect(footer).toHaveText(comparisonTotals, { useInnerText: true });
  await expect(opening).toHaveText(comparisonOpening, { useInnerText: true });

  await lines.first().click();
  await page.waitForURL(/\/journals\/journal-3/);
  await page.goBack();
  await expect(search).toHaveValue('JU-00');
  await expect(internDebit).toHaveAttribute('aria-sort', 'ascending');
  await expect(lines.locator('td:nth-child(2)')).toHaveText(['JU-003', 'JU-002', 'JU-001']);

  await search.fill('tidak-mungkin-cocok');
  await expect(page.getByText('Tidak ada baris yang cocok.')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('0 baris cocok');
  await expect(opening).toHaveText(comparisonOpening, { useInnerText: true });
  await expect(footer).toHaveText(comparisonTotals, { useInnerText: true });
});

test('Buku Pembantu sorts and searches source references while totals stay over all references', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/laporan/buku-pembantu');
  const rows = page.locator('tbody tr[data-return-row]');
  const rowCodes = rows.locator('td:first-child');
  const footer = page.locator('table tr').last();
  const search = page.getByTestId('report-search');
  await expect(rows).toHaveCount(3);
  const totalsBefore = await footer.innerText();

  await search.fill('toko');
  await expect(rowCodes).toHaveText(['C1', 'C2']);
  await expect(page.getByRole('status')).toContainText(
    '2 referensi cocok. Total dan subtotal tetap dihitung dari semua referensi.',
  );
  await page.getByRole('button', { name: 'Total Debit', exact: true }).click();
  await expect(rowCodes).toHaveText(['C2', 'C1']);
  await expect(footer).toHaveText(totalsBefore, { useInnerText: true });

  await page.getByRole('radio', { name: 'Intern & Fiskal' }).click();
  await expect(rowCodes).toHaveText(['C1', 'C2', 'C4']);
  const comparisonTotals = await footer.innerText();
  const internDebit = page
    .locator('thead tr')
    .nth(1)
    .getByRole('columnheader', { name: 'Intern' })
    .nth(1);
  await internDebit.getByRole('button').click();
  await expect(rowCodes).toHaveText(['C4', 'C2', 'C1']);
  await expect(footer).toHaveText(comparisonTotals, { useInnerText: true });

  await rows.first().click();
  await page.waitForURL(/\/laporan\/buku-besar\?.*source_ref_id=ref-4/);
  await page.goBack();
  await expect(search).toHaveValue('toko');
  await expect(internDebit).toHaveAttribute('aria-sort', 'ascending');
  await expect(rowCodes).toHaveText(['C4', 'C2', 'C1']);
  await search.fill('C3');
  await expect(rowCodes).toHaveText(['C3']);
  await search.fill('tidak-mungkin-cocok');
  await expect(page.getByText('Tidak ada akun yang cocok.')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('0 referensi cocok');
  await expect(footer).toHaveText(comparisonTotals, { useInnerText: true });
});
