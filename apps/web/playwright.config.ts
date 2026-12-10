import { defineConfig, devices } from '@playwright/test';

/**
 * Browser smoke tests against a running stack with demo data:
 *   npm run dev:api & npm run dev:web   (after npm run db:seed)
 *   npm run test:ui
 * Point at another stack with PW_BASE_URL.
 */
// PW_CHROMIUM_PATH=/usr/bin/chromium runs the specs with a locally installed Chromium instead of Google Chrome
const browser = process.env.PW_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH } } : { channel: 'chrome' as const };

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.PW_BASE_URL ?? 'http://localhost:5173',
    locale: 'ru-RU',
    timezoneId: 'Asia/Almaty',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], ...browser } },
    { name: 'mobile', use: { ...devices['Pixel 7'], ...browser } },
  ],
});
