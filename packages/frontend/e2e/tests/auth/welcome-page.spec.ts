import { expect, test } from '../../fixtures';
import { loginViaUI } from '../../helpers/auth';

test.describe('Welcome page', () => {
  test('after login, user without base currency lands on /welcome', async ({ page, testUser }) => {
    await loginViaUI({
      page,
      email: testUser.email,
      password: testUser.password,
    });

    await expect(page).toHaveURL(/\/welcome/, { timeout: 30_000 });
  });

  test('user can pick a currency, skip the setup questions and reach the dashboard', async ({ page, testUser }) => {
    await loginViaUI({
      page,
      email: testUser.email,
      password: testUser.password,
    });

    await expect(page).toHaveURL(/\/welcome/, { timeout: 30_000 });

    // Continue stays disabled until currencies load and one is preselected.
    const continueButton = page.getByRole('button', { name: /^continue$/i });
    await expect(continueButton).toBeEnabled({ timeout: 15_000 });
    await continueButton.click();

    await page.getByRole('button', { name: /skip setup/i }).click();
    await page.getByRole('button', { name: /open my dashboard/i }).click();

    await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });
  });
});
