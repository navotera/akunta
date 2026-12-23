import { test, expect, type Page } from '@playwright/test';

const TEST_EMAIL = process.env.TEST_USER_EMAIL ?? 'demo@akunta.local';
const TEST_PASSWORD = process.env.TEST_USER_PASSWORD ?? 'password';

/**
 * Phase 1 — Form Jurnal happy path:
 *   login → /journals/new → fill header + 1 debit + 1 credit → Posting Jurnal
 *   → POST /api/v1/spa/journals (201) → POST /journals/{id}/post (200)
 *   → land back on /journals.
 *
 * Requires same env as smoke.spec.ts plus a tenant with at least 2 postable
 * accounts and an open period covering today.
 */
async function login(page: Page) {
  await page.goto('/login');
  await page.getByTestId('login-email').fill(TEST_EMAIL);
  await page.getByTestId('login-password').fill(TEST_PASSWORD);
  await page.getByTestId('login-submit').click();
  await page.waitForURL('**/dashboard');
}

async function pickFirstAccount(panel: ReturnType<Page['getByTestId']>, rowIndex = 0) {
  const select = panel.getByTestId('entry-account').nth(rowIndex);
  await select.waitFor();
  // Pick the first non-placeholder option.
  const value = await select.locator('option').nth(1).getAttribute('value');
  expect(value).toBeTruthy();
  await select.selectOption(value!);
}

async function fillAmount(
  panel: ReturnType<Page['getByTestId']>,
  rowIndex: number,
  amount: string,
) {
  const input = panel.getByTestId('entry-amount').nth(rowIndex);
  await input.fill(amount);
  const expectedDisplay = amount.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  await expect(input).toHaveValue(expectedDisplay);
  await input.blur();
}

test('creates a balanced draft journal and posts it', async ({ page }) => {
  await login(page);

  await page.goto('/journals/new');
  await expect(page.getByTestId('journal-date')).toBeVisible();

  const reference = `INV-E2E-${Date.now().toString().slice(-6)}`;

  await page.getByTestId('journal-date').click();
  await page.getByRole('button', { name: 'Hari ini', exact: true }).click();
  await page.getByTestId('journal-reference').fill(reference);
  await page.getByTestId('journal-memo').fill('E2E happy path');

  const debit = page.getByTestId('debit-panel');
  const credit = page.getByTestId('credit-panel');
  await expect(debit.getByTestId('entry-amount')).toHaveCount(1);
  const noAttachment = page.getByTestId('journal-no-attachment');
  await expect(noAttachment).toBeVisible();

  await pickFirstAccount(debit, 0);
  await fillAmount(debit, 0, '100000');

  await pickFirstAccount(credit, 0);
  await fillAmount(credit, 0, '100000');

  // Posting button must be enabled when balanced.
  const postingBtn = page.getByTestId('posting-jurnal');
  await expect(postingBtn).toBeEnabled();

  await postingBtn.click();
  await expect(page.getByTestId('error-attachments')).toHaveText(
    'Lampiran wajib diisi atau centang “Lampiran tidak ada”.',
  );
  await noAttachment.check();
  await expect(page.getByTestId('error-attachments')).toHaveCount(0);

  const createReq = page.waitForResponse(
    (r) =>
      r.url().includes('/api/v1/spa/journals') &&
      r.request().method() === 'POST' &&
      !r.url().endsWith('/post'),
  );
  const postReq = page.waitForResponse(
    (r) => r.url().includes('/api/v1/spa/journals/') && r.url().endsWith('/post'),
  );

  await postingBtn.click();

  const created = await createReq;
  expect(created.status()).toBe(201);
  const posted = await postReq;
  expect(posted.status()).toBe(200);

  await page.waitForURL('**/journals');
  await expect(page.locator(`text=${reference}`).first()).toBeVisible();
});

test('opens a combined Intern and Fiskal journal with the combined mode selected', async ({
  page,
}) => {
  await login(page);

  await page.goto('/journals/new');
  await expect(page.getByTestId('journal-date')).toBeVisible();

  const reference = `DUAL-E2E-${Date.now().toString().slice(-6)}`;
  await page.getByTestId('journal-date').click();
  await page.getByRole('button', { name: 'Hari ini', exact: true }).click();
  await page.getByTestId('journal-reference').fill(reference);
  await page.getByTestId('journal-memo').fill('E2E combined journal mode');
  await page.getByRole('radio', { name: 'Intern & Fiskal' }).click();

  const debit = page.getByTestId('debit-panel');
  const credit = page.getByTestId('credit-panel');
  await pickFirstAccount(debit, 0);
  await fillAmount(debit, 0, '100000');
  await pickFirstAccount(credit, 0);
  await fillAmount(credit, 0, '100000');
  await page.getByTestId('journal-no-attachment').check();

  const createReq = page.waitForResponse(
    (response) =>
      response.url().includes('/api/v1/spa/journals') &&
      response.request().method() === 'POST' &&
      !response.url().endsWith('/post'),
  );
  await page.getByTestId('save-draft').click();
  const created = await createReq;
  expect(created.status()).toBe(201);
  const body = await created.json();

  await page.goto(`/journals/${body.data.id}`);
  await expect(page.getByTestId('journal-mode-toggle')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Intern & Fiskal' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

test('shows a red indicator for active journal filters and clears it when filters are removed', async ({
  page,
}) => {
  await login(page);
  await page.goto('/journals');

  await page.getByTestId('journal-filter-button').click();
  await expect(page.getByTestId('journal-filter-panel')).toBeVisible();
  await page.getByTestId('journal-filter-search').fill(`FILTER-E2E-${Date.now()}`);
  await page.getByTestId('journal-filter-apply').click();

  await expect(page.getByTestId('journal-filter-active-dot')).toBeVisible();
  await page.getByTestId('journal-filter-button').click();
  await page.getByTestId('journal-filter-clear').click();
  await expect(page.getByTestId('journal-filter-active-dot')).toHaveCount(0);
});

test('deletes a saved attachment while editing a draft journal', async ({ page }) => {
  await login(page);

  await page.goto('/journals/new');
  await expect(page.getByTestId('journal-date')).toBeVisible();

  const reference = `ATTACH-E2E-${Date.now().toString().slice(-6)}`;
  await page.getByTestId('journal-date').click();
  await page.getByRole('button', { name: 'Hari ini', exact: true }).click();
  await page.getByTestId('journal-reference').fill(reference);
  await page.getByTestId('journal-memo').fill('E2E attachment deletion');

  const debit = page.getByTestId('debit-panel');
  const credit = page.getByTestId('credit-panel');
  await pickFirstAccount(debit, 0);
  await fillAmount(debit, 0, '100000');
  await pickFirstAccount(credit, 0);
  await fillAmount(credit, 0, '100000');
  await page.getByTestId('journal-attachments-input').setInputFiles({
    name: 'bukti-e2e.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 attachment e2e'),
  });

  const createReq = page.waitForResponse(
    (r) =>
      r.url().includes('/api/v1/spa/journals') &&
      r.request().method() === 'POST' &&
      !r.url().endsWith('/post'),
  );
  await page.getByTestId('save-draft').click();
  expect((await createReq).status()).toBe(201);

  await page.waitForURL('**/journals/*');
  const deleteButton = page.getByTestId(/delete-saved-attachment-/);
  await expect(deleteButton).toHaveCount(1);

  const deleteReq = page.waitForResponse(
    (r) => r.url().includes('/api/v1/spa/attachments/') && r.request().method() === 'DELETE',
  );
  await deleteButton.click();
  await page.getByTestId('app-dialog-confirm').click();
  expect((await deleteReq).status()).toBe(204);
  await expect(deleteButton).toHaveCount(0);
});

test('does not duplicate a newly uploaded attachment after saving an existing draft', async ({
  page,
}) => {
  await login(page);

  await page.goto('/journals/new');
  await expect(page.getByTestId('journal-date')).toBeVisible();

  const reference = `ATTACH-RESET-E2E-${Date.now().toString().slice(-6)}`;
  await page.getByTestId('journal-date').click();
  await page.getByRole('button', { name: 'Hari ini', exact: true }).click();
  await page.getByTestId('journal-reference').fill(reference);
  await page.getByTestId('journal-memo').fill('E2E attachment reset');

  const debit = page.getByTestId('debit-panel');
  const credit = page.getByTestId('credit-panel');
  await pickFirstAccount(debit, 0);
  await fillAmount(debit, 0, '100000');
  await pickFirstAccount(credit, 0);
  await fillAmount(credit, 0, '100000');
  await page.getByTestId('journal-no-attachment').check();
  await page.getByTestId('save-draft').click();
  await page.waitForURL('**/journals/*');

  await page.getByTestId('journal-attachments-input').setInputFiles({
    name: 'bukti-reset-e2e.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 attachment reset e2e'),
  });
  await page.getByTestId('save-draft').click();

  await expect(page.getByTestId('saved-attachments').locator('li')).toHaveCount(1);
  await expect(page.getByTestId('journal-attachment-preview-0')).toHaveCount(0);
});

test('blocks posting when unbalanced and surfaces server error', async ({ page }) => {
  await login(page);

  await page.goto('/journals/new');
  const debit = page.getByTestId('debit-panel');
  const credit = page.getByTestId('credit-panel');

  await page.getByTestId('journal-reference').fill('INV-E2E-UNB');
  await page.getByTestId('journal-memo').fill('Unbalanced E2E');

  await pickFirstAccount(debit, 0);
  await fillAmount(debit, 0, '100000');
  await pickFirstAccount(credit, 0);
  await fillAmount(credit, 0, '50000');

  const postingBtn = page.getByTestId('posting-jurnal');
  await expect(postingBtn).toBeDisabled();

  // Save Draft path — server should reject as 422 (entries unbalanced).
  const draftRes = page.waitForResponse(
    (r) => r.url().includes('/api/v1/spa/journals') && r.request().method() === 'POST',
  );
  await page.getByTestId('save-draft').click();
  const res = await draftRes;
  expect(res.status()).toBe(422);
  await expect(page.getByTestId('form-banner')).toBeVisible();
});

test('trashes a draft journal and restores it as draft', async ({ page }) => {
  await login(page);

  await page.goto('/journals/new');
  await expect(page.getByTestId('journal-date')).toBeVisible();

  const reference = `TRASH-E2E-${Date.now().toString().slice(-6)}`;
  await page.getByTestId('journal-date').click();
  await page.getByRole('button', { name: 'Hari ini', exact: true }).click();
  await page.getByTestId('journal-reference').fill(reference);
  await page.getByTestId('journal-memo').fill('E2E trash and restore');

  const debit = page.getByTestId('debit-panel');
  const credit = page.getByTestId('credit-panel');
  await pickFirstAccount(debit, 0);
  await fillAmount(debit, 0, '100000');
  await pickFirstAccount(credit, 0);
  await fillAmount(credit, 0, '100000');
  await page.getByTestId('journal-no-attachment').check();

  const createReq = page.waitForResponse(
    (r) =>
      r.url().includes('/api/v1/spa/journals') &&
      r.request().method() === 'POST' &&
      !r.url().endsWith('/post'),
  );
  await page.getByTestId('save-draft').click();
  const created = await createReq;
  expect(created.status()).toBe(201);
  const journalId = (await created.json()).data.id as string;

  await page.waitForURL('**/journals/*');
  await expect(page.getByTestId('delete-journal')).toBeVisible();

  await page.getByTestId('delete-journal').click();
  await page.getByTestId('app-dialog-confirm').click();
  await page.waitForURL('**/journals');

  await page.getByRole('button', { name: 'Terhapus' }).click();
  await expect(page.getByText(reference).first()).toBeVisible();
  const restoreButton = page.getByTestId(`restore-journal-${journalId}`);
  await expect(restoreButton).toHaveText('Restore as Draft');

  const restoreReq = page.waitForResponse((r) =>
    r.url().endsWith(`/api/v1/spa/journals/${journalId}/restore`),
  );
  await restoreButton.click();
  expect((await restoreReq).status()).toBe(200);
  await expect(page.getByText(reference)).toHaveCount(0);

  await page.getByRole('button', { name: 'Diajukan' }).click();
  await expect(page.getByText(reference).first()).toBeVisible();
});
