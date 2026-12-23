import { expect, test, type Page } from '@playwright/test';
import { chooseOption } from './support/select';

const ENTITY_ID = '01J00000000000000000000F01';

async function setup(page: Page) {
  await page.clock.setFixedTime(new Date('2026-05-20T05:00:00Z'));
  await page.addInitScript((id) => localStorage.setItem('akunta.active_entity_id', id), ENTITY_ID);
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/api/v1/me') {
        await route.fulfill({
          json: {
            data: {
              id: '01J00000000000000000000F02',
              name: 'Admin Contoh',
              email: 'admin@example.test',
              roles: ['admin'],
              is_sso_admin: true,
              is_admin: true,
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
                  date_format: 'DD MMM YYYY',
                },
              ],
            },
          },
        });
        return;
      }
      if (pathname === '/api/v1/spa/accounts') {
        await route.fulfill({
          json: {
            data: [
              {
                id: 'kas',
                code: '1101',
                name: 'Kas',
                type: 'asset',
                normal_balance: 'debit',
                description: 'Uang tunai di brankas.',
                parent_account_id: null,
                availability: 'both',
                is_active: true,
                is_postable: true,
                is_system: false,
                is_fake: false,
              },
            ],
          },
        });
        return;
      }
      await route.fulfill({
        json: { data: [], meta: { current_page: 1, last_page: 1, per_page: 50, total: 0 } },
      });
    },
  );
}

test('picks, navigates, and clears a date inside the journal filter dialog', async ({
  page,
}, testInfo) => {
  await setup(page);
  await page.goto('/journals');
  await page.getByTestId('journal-filter-button').click();
  const from = page.getByTestId('journal-filter-date-from');
  await expect(from).toHaveText('Pilih tanggal');

  await from.click();
  const picker = page.getByTestId('date-picker');
  await expect(picker).toContainText('Mei 2026');
  await page.screenshot({ path: testInfo.outputPath('date-picker.png') });
  await picker.getByRole('button', { name: 'Tahun sebelumnya' }).click();
  await picker.getByRole('button', { name: 'Bulan berikutnya' }).click();
  await expect(picker).toContainText('Juni 2025');
  await picker.getByRole('button', { name: /\b17 Juni 2025/ }).click();
  await expect(picker).toHaveCount(0);
  await expect(from).toHaveAttribute('data-value', '2025-06-17');
  await expect(from).toHaveText('17 Jun 2025');

  // Reopening shows the chosen month; Escape closes only the picker.
  await from.click();
  await expect(picker).toContainText('Juni 2025');
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(page.getByTestId('journal-filter-panel')).toBeVisible();

  await from.click();
  await picker.getByRole('button', { name: 'Hapus', exact: true }).click();
  await expect(from).toHaveAttribute('data-value', '');

  // Keyboard: the selected (or current) day has focus when the picker opens.
  await from.press('Enter');
  await expect(picker).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(from).toHaveAttribute('data-value', '2026-05-21');
  await expect(from).toBeFocused();
});

test('jumps to a month from the calendar heading', async ({ page }, testInfo) => {
  await setup(page);
  await page.goto('/journals/new');
  const date = page.getByTestId('journal-date');
  await date.click();
  const picker = page.getByTestId('date-picker');
  // Today is selected here: its number must stay readable on the filled background.
  await expect(picker.getByRole('button', { name: /\b20 Mei 2026/ })).toHaveCSS(
    'color',
    'rgb(255, 255, 255)',
  );
  const dayView = (await picker.boundingBox())!;
  await picker.getByRole('button', { name: 'Mei 2026', exact: true }).click();
  const months = picker.getByRole('group', { name: 'Pilih bulan' });
  await expect(months.getByRole('button')).toHaveCount(12);
  await expect(months.getByRole('button', { name: 'Mei' })).toHaveAttribute('aria-pressed', 'true');
  // The popup keeps its size, so nothing jumps under the pointer.
  const monthView = (await picker.boundingBox())!;
  expect(Math.abs(monthView.height - dayView.height)).toBeLessThan(2);
  expect(Math.abs(monthView.width - dayView.width)).toBeLessThan(2);
  await page.screenshot({ path: testInfo.outputPath('month-choice.png') });

  await picker.getByRole('button', { name: 'Tahun sebelumnya' }).click();
  await months.getByRole('button', { name: 'November' }).click();
  await expect(months).toHaveCount(0);
  const heading = picker.getByRole('button', { name: 'November 2025', exact: true });
  await expect(heading).toBeFocused();

  // Keyboard: Enter opens the months and picks one without choosing a day.
  await page.keyboard.press('Enter');
  await months.getByRole('button', { name: 'Februari' }).focus();
  await page.keyboard.press('Enter');
  await expect(picker.getByRole('button', { name: 'Februari 2025', exact: true })).toBeVisible();
  await expect(date).toHaveAttribute('data-value', '2026-05-20');

  await picker.getByRole('button', { name: /\b14 Februari 2025/ }).click();
  await expect(date).toHaveAttribute('data-value', '2025-02-14');

  // Reopening starts on the days again, even after closing on the months.
  await date.click();
  await picker.getByRole('button', { name: 'Februari 2025', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await date.click();
  await expect(months).toHaveCount(0);
});

test('keeps the required journal date and describes the journal mode', async ({
  page,
}, testInfo) => {
  await setup(page);
  await page.goto('/journals/new');
  const date = page.getByTestId('journal-date');
  await date.click();
  const picker = page.getByTestId('date-picker');
  await expect(picker).toBeVisible();
  await expect(picker.getByRole('button', { name: 'Hapus', exact: true })).toHaveCount(0);
  await picker.getByRole('button', { name: 'Hari ini', exact: true }).click();
  await expect(date).toHaveAttribute('data-value', '2026-05-20');

  const mode = page.getByTestId('journal-mode-toggle');
  await expect(mode).toHaveAccessibleDescription(/Mode Jurnal: Intern/);
  await mode.getByRole('radio', { name: 'Intern', exact: true }).hover();
  await expect(page.getByTestId('journal-mode-tooltip')).toContainText('pembukuan internal');
  await page.screenshot({ path: testInfo.outputPath('mode-tooltip.png') });
  await page.mouse.move(0, 0);
  await expect(page.getByTestId('journal-mode-tooltip')).toHaveCount(0);
});

test('shows the account description from anywhere on the row', async ({ page }, testInfo) => {
  await setup(page);
  await page.goto('/akun');
  const tooltip = page.getByTestId('account-description-tooltip');
  const row = page.getByRole('row').filter({ hasText: '1101' });
  await row.getByRole('cell').last().hover();
  await expect(tooltip).toHaveText('Uang tunai di brankas.');
  const name = (await page.locator('#account-name-kas').boundingBox())!;
  const box = (await tooltip.boundingBox())!;
  expect(box.x - (name.x + name.width)).toBeLessThan(20);
  await page.screenshot({ path: testInfo.outputPath('account-tooltip.png') });
  await page.mouse.move(0, 0);
  await expect(tooltip).toHaveCount(0);

  await page
    .getByRole('button', { name: 'Tree', exact: true })
    .or(page.getByRole('radio', { name: 'Tree', exact: true }))
    .click();
  await page.mouse.move(0, 0);
  const node = page.getByRole('button', { name: /^1101 Kas/ });
  await node.focus();
  await expect(tooltip).toBeVisible();
  await node.click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('filters auto mapping by a date shown in the workspace format', async ({ page }) => {
  await setup(page);
  await page.goto('/auto-mapping');
  const filter = page.getByRole('button', { name: /^Filter tanggal/ });
  await filter.click();
  await page.getByRole('button', { name: 'Hari ini', exact: true }).click();
  await expect(filter).toHaveText('20 Mei 2026');
});

test('keeps the workspace theme and the custom color in step', async ({ page }, testInfo) => {
  await setup(page);
  let created: Record<string, unknown> | undefined;
  await page.route('**/api/v1/spa/workspaces', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    created = route.request().postDataJSON();
    await route.fulfill({ status: 201, json: { data: { id: 'baru', ...created } } });
  });
  await page.goto('/settings?section=workspace');
  await page.getByRole('button', { name: '+ Workspace', exact: true }).click();
  const theme = page.getByTestId('workspace-theme');
  const color = page.getByTestId('workspace-custom-color');
  await expect(theme).toHaveText('Ocean');
  await expect(color).toHaveValue('#1b84ff');

  await chooseOption(theme, 'Forest');
  await expect(color).toHaveValue('#10b981');
  await page.screenshot({ path: testInfo.outputPath('theme-preset.png') });

  // Choosing Custom starts from the color on screen.
  await chooseOption(theme, 'Custom');
  await expect(color).toHaveValue('#10b981');

  // A color that belongs to a preset selects that preset; any other color is Custom.
  await color.fill('#f97316');
  await expect(theme).toHaveText('Sunset');
  await color.fill('#3b5a80');
  await expect(theme).toHaveText('Custom');
  await page.screenshot({ path: testInfo.outputPath('theme-custom.png') });

  await page.getByLabel('Nama workspace').fill('Vantage');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^(Simpan|Buat|Tambah)/ })
    .click();
  await expect.poll(() => created?.theme_color).toBe('#3b5a80');
});
