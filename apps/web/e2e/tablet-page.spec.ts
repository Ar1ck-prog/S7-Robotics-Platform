import { expect, test, type Page } from '@playwright/test';

/** The tablet page inside the «S7 Планшет» app: who starts WeDo / SPIKE, and how a new screen gets in. */

type Screen = { type: string; seq: number; at: string } & Record<string, unknown>;

async function open(page: Page, app: 'old' | 'auto', screen: Screen) {
  await page.addInitScript((kind) => {
    localStorage.setItem('s7.tablet', 'test-token');
    const calls: string[] = [];
    const w = window as unknown as Record<string, unknown>;
    w.calls = calls;
    w.S7Android = {
      openApp: (p: string) => (calls.push('open ' + p), true),
      version: () => '1',
      ...(kind === 'auto' ? { auto: () => true, paired: () => calls.push('paired') } : {}),
    };
  }, app);
  await page.route('**/api/classroom/device/me', (r) => r.fulfill({ json: { id: '1', name: 'Планшет 1', screen } }));
  await page.route('**/socket.io/**', (r) => r.abort());
  await page.goto('/tablet/index.html');
}
const calls = (page: Page) => page.evaluate(() => (window as unknown as { calls: string[] }).calls);
const push = (page: Page, s: Screen) => page.evaluate((x) => (window as unknown as { S7Screen: (s: unknown) => void }).S7Screen(x), s);

const wedo = (seq: number): Screen => ({ type: 'app', app: 'wedo', title: 'WeDo 2.0', seq, at: `2026-12-22T10:00:0${seq}.000Z` });

test('app 1.1: the page never starts WeDo by itself, only by a tap', async ({ page }) => {
  await open(page, 'auto', wedo(5));
  await expect(page.locator('#app')).toBeVisible();
  expect(await calls(page)).toEqual([]);
  await page.locator('#appBtn').click();
  expect(await calls(page)).toEqual(['open com.lego.education.wedo']);
});

test('app 1.1: a new screen from the app is shown at once, an older one is ignored', async ({ page }) => {
  await open(page, 'auto', wedo(5));
  await expect(page.locator('#app')).toBeVisible();
  await push(page, { type: 'message', text: 'Смотрим на ментора', seq: 6, at: '2026-12-22T10:00:06.000Z' });
  await expect(page.locator('#msgText')).toHaveText('Смотрим на ментора');
  await push(page, wedo(5));
  await expect(page.locator('#message')).toBeVisible();
  await expect(page.locator('#app')).toBeHidden();
});

test('app 1.0 keeps working as before: the page starts the app', async ({ page }) => {
  await open(page, 'old', { ...wedo(3), app: 'spike' });
  await expect(page.locator('#app')).toBeVisible();
  expect(await calls(page)).toEqual(['open com.lego.education.spikenext']);
});
