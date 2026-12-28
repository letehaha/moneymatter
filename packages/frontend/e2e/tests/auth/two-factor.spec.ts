import { type APIRequestContext, type Locator, type Page, expect, test } from '@playwright/test';

import { API_BASE_URL, BASE_URL, apiGet, apiPost, completeOnboarding, signInViaApi } from '../../helpers/api-client';
import { loginViaUI, submitSignInForm } from '../../helpers/auth';
import { type TestCredentials, buildTestCredentials, signUpAndVerify } from '../../helpers/test-setup';
import { generateTotp } from '../../helpers/totp';

const CURRENCY = 'USD';
const TEST_TIMEOUT_MS = 240_000;
const USER_PLAN_PATH = '/api/v1/tests/user-plan';
const SETTINGS_PATH = '/settings/security/two-factor';

let user: TestCredentials;
let userApi: APIRequestContext;

/** Signs in as a browser the server has never seen; trusted-device rows stay on the server. */
const submitPassword = async ({ page }: { page: Page }) => {
  await page.context().clearCookies();
  await submitSignInForm({ page, email: user.email, password: user.password });
};

/** Keeps the trusted-device cookie, which survives sign-out. */
const signOutAndSubmitPassword = async ({ page }: { page: Page }) => {
  const response = await page.request.post(`${API_BASE_URL}/api/v1/auth/sign-out`, {
    headers: { Origin: BASE_URL },
    data: {},
  });
  expect(response.ok()).toBe(true);
  await submitSignInForm({ page, email: user.email, password: user.password });
};

const otpInput = ({ scope }: { scope: Page | Locator }) => scope.locator('input[autocomplete="one-time-code"]');

const verify = ({ page }: { page: Page }) => page.getByRole('button', { name: 'Verify' }).click();

const tickTrustDevice = ({ page }: { page: Page }) => page.getByRole('checkbox', { name: /Trust this device/ }).click();

const expectSignedIn = ({ page }: { page: Page }) =>
  expect(page).toHaveURL(/\/(welcome|dashboard)/, { timeout: 30_000 });

const postTwoFactor = ({ action, data }: { action: string; data: Record<string, string> }) =>
  userApi.post(`${API_BASE_URL}/api/v1/auth/two-factor/${action}`, { data });

const getTrustedDeviceCount = async () => {
  const { response } = await apiGet({ request: userApi, path: '/api/v1/user/trusted-devices' });
  return response.count as number;
};

test.describe('Two-factor authentication', () => {
  // The user has its own account: two-factor on a shared test user would block every other sign-in.
  test.beforeAll(async ({ playwright }) => {
    user = buildTestCredentials({ prefix: '2fa' });
    await signUpAndVerify({ creds: user });

    userApi = await signInViaApi({ playwright, email: user.email, password: user.password });
    await completeOnboarding({ request: userApi, currencyCode: CURRENCY });
  });

  test.afterAll(async () => {
    await userApi?.dispose();
  });

  test('turn on, sign in with a code and a backup code, trust a browser, turn off', async ({ page }) => {
    test.setTimeout(TEST_TIMEOUT_MS);

    // A new account has no plan, so this changes nothing where the route exists.
    const planProbe = await userApi.post(`${API_BASE_URL}${USER_PLAN_PATH}`, { data: { plan: null } });
    test.skip(
      planProbe.status() === 404,
      'Granting a plan needs the /tests routes, which production builds do not have',
    );

    // Two-factor is offered to paying accounts, and a new account starts on the trial.
    const trialResponse = await postTwoFactor({ action: 'enable', data: { password: user.password } });
    expect(trialResponse.status()).toBe(402);
    await apiPost({ request: userApi, path: USER_PLAN_PATH, data: { plan: 'essential' } });

    // Emailed codes work only at sign-in, so a signed-in user cannot turn two-factor on with them.
    for (const response of [
      await postTwoFactor({ action: 'send-otp', data: {} }),
      await postTwoFactor({ action: 'enable', data: { method: 'otp', password: user.password } }),
    ]) {
      expect(response.status()).toBe(403);
      expect(await response.json()).toMatchObject({ code: 'EMAIL_CODE_SIGN_IN_ONLY' });
    }

    await loginViaUI({ page, email: user.email, password: user.password });

    await page.goto(SETTINGS_PATH);
    await page.getByRole('button', { name: 'Turn on' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.locator('input[type="password"]').fill(user.password);
    await dialog.getByRole('button', { name: 'Continue' }).click();

    await dialog.getByRole('button', { name: "Can't scan the QR code?" }).click();
    const secret = (await dialog.getByTestId('two-factor-secret').innerText()).trim();
    expect(secret).toBeTruthy();
    await otpInput({ scope: dialog }).fill(generateTotp({ secret }));
    await dialog.getByRole('button', { name: 'Turn on' }).click();

    const backupCodes = dialog.locator('ul li');
    await expect(backupCodes.first()).toHaveText(/^\w{5}-\w{5}$/);
    const firstBackupCodes = await backupCodes.allInnerTexts();
    await dialog.getByRole('button', { name: "I've saved the codes" }).click();
    await expect(page.getByRole('button', { name: 'Turn off' })).toBeVisible();

    await page.getByRole('button', { name: 'Regenerate' }).click();
    await dialog.locator('input[type="password"]').fill(user.password);
    await dialog.getByRole('button', { name: 'Regenerate' }).click();
    await expect(backupCodes.first()).toHaveText(/^\w{5}-\w{5}$/);
    const newBackupCodes = await backupCodes.allInnerTexts();
    expect(newBackupCodes).not.toEqual(firstBackupCodes);
    await dialog.getByRole('button', { name: "I've saved the codes" }).click();

    await submitPassword({ page });
    await otpInput({ scope: page }).fill('000000');
    await verify({ page });
    await expect(page.getByText('Wrong code. Try again.')).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in/);
    await otpInput({ scope: page }).fill(generateTotp({ secret }));
    await verify({ page });
    await expectSignedIn({ page });

    await submitPassword({ page });
    await page.getByRole('button', { name: 'More options' }).click();
    await page.getByRole('button', { name: 'Backup code' }).click();
    await page.locator('input[name="code"]').fill(newBackupCodes[0]!);
    await tickTrustDevice({ page });
    await verify({ page });
    await expectSignedIn({ page });

    // The trusted browser skips the code step.
    await signOutAndSubmitPassword({ page });
    await expectSignedIn({ page });

    await page.goto(SETTINGS_PATH);
    await page.getByRole('button', { name: 'Forget all' }).click();
    await expect(page.getByRole('button', { name: 'Forget all' })).toBeHidden();

    // A forgotten browser is asked for a code again. Trusting it once more leaves a row to delete.
    await signOutAndSubmitPassword({ page });
    await otpInput({ scope: page }).fill(generateTotp({ secret }));
    await tickTrustDevice({ page });
    await verify({ page });
    await expectSignedIn({ page });

    // Turned off from a browser without the trust cookie: better-auth deletes only the row of the
    // browser that turns it off, so only the app's own hook can remove this one.
    await submitPassword({ page });
    await otpInput({ scope: page }).fill(generateTotp({ secret }));
    await verify({ page });
    await expectSignedIn({ page });
    expect(await getTrustedDeviceCount()).toBe(1);

    // An account that stopped paying can still turn it off, and then loses the tab.
    await apiPost({ request: userApi, path: USER_PLAN_PATH, data: { plan: null } });
    await page.goto(SETTINGS_PATH);
    await page.getByRole('button', { name: 'Turn off' }).click();
    await dialog.locator('input[type="password"]').fill(user.password);
    await dialog.getByRole('button', { name: 'Turn off' }).click();
    await expect(page).toHaveURL(/\/settings\/security\/login-methods/);
    expect(await getTrustedDeviceCount()).toBe(0);
  });
});
