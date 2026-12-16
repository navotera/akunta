import { expect, type Locator } from '@playwright/test';

export async function chooseOption(trigger: Locator, label: string): Promise<void> {
  await trigger.click();
  const option = trigger.page().getByRole('option', { name: label, exact: true });
  await option.click();
  await expect(trigger).toHaveText(label);
}
