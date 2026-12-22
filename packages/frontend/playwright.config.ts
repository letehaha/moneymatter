import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';

const localEnv = new URL('./.env.local', import.meta.url);
if (existsSync(localEnv)) process.loadEnvFile(localEnv);

const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'https://localhost:8100';

export default defineConfig({
  testDir: './e2e/tests',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 5 : 0,
  workers: process.env.CI ? 3 : undefined,
  reporter: process.env.CI
    ? [
        ['html', { open: 'never', outputFolder: 'playwright-report' }],
        // Machine-readable stats consumed by the CI shard-summary PR comment
        ['json', { outputFile: 'playwright-results.json' }],
        ['github'],
        ['list'],
      ]
    : [['html', { open: 'on-failure' }], ['list']],
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL,
    ignoreHTTPSErrors: true,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'off',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  timeout: 60_000,
  expect: { timeout: 10_000 },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
