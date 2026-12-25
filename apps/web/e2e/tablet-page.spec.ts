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

test('EV3 Classroom has its own button', async ({ page }) => {
  await open(page, 'auto', { ...wedo(5), app: 'ev3', title: 'EV3 Classroom' });
  await expect(page.locator('#appTitle')).toHaveText('EV3 Classroom');
  await page.locator('#appBtn').click();
  expect(await calls(page)).toEqual(['open com.lego.education.ev3classroom']);
});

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

/* ───── 1.2 ───── */

const slide: Screen = { type: 'material', source: 'upload', id: 'a', title: 'Инструкция', kind: 'document', page: 1, groupLessonId: null, by: 'Ментор', seq: 7, at: '2026-12-22T10:00:07.000Z' };
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('a slide is requested once, not again and again', async ({ page }) => {
  let sessions = 0;
  let images = 0;
  await page.route('**/api/classroom/device/session', (r) => {
    sessions++;
    return r.fulfill({ json: { kind: 'document', pages: 2, urls: ['/api/classroom/media/p/one', '/api/classroom/media/p/two'], ttl: 60 } });
  });
  await page.route('**/api/classroom/media/p/*', (r) => {
    images++;
    return r.fulfill({ contentType: 'image/png', body: PIXEL });
  });
  await open(page, 'auto', slide);
  await expect(page.locator('#pageno')).toHaveText('1 / 2');
  await page.waitForTimeout(1500);
  expect([sessions, images]).toEqual([1, 1]);
  await page.locator('#next').click();
  await expect(page.locator('#pageno')).toHaveText('2 / 2');
  await page.waitForTimeout(500);
  expect([sessions, images]).toEqual([1, 2]);
});

test('a broken picture is asked for again calmly', async ({ page }) => {
  let sessions = 0;
  await page.route('**/api/classroom/device/session', (r) => {
    sessions++;
    return r.fulfill({ json: { kind: 'document', pages: 1, urls: ['/api/classroom/media/p/one'], ttl: 60 } });
  });
  await page.route('**/api/classroom/media/p/*', (r) => r.fulfill({ status: 502, body: '' }));
  await open(page, 'auto', slide);
  await page.waitForTimeout(3000);
  expect(sessions).toBeGreaterThan(1);
  expect(sessions).toBeLessThan(5);
});

test('the countdown runs by the server clock over any screen and says when time is up', async ({ page }) => {
  // the tablet clock is an hour behind the server
  const now = Date.now() + 3600_000;
  const timer = { startedAt: new Date(now - 57_000).toISOString(), seconds: 60 };
  await page.route('**/api/classroom/device/me', (r) =>
    r.fulfill({ json: { id: '1', name: 'Планшет 1', now: new Date(Date.now() + 3600_000).toISOString(), hand: false, screen: { type: 'idle', seq: 1, at: 'a', timer } } }),
  );
  await page.addInitScript(() => localStorage.setItem('s7.tablet', 'test-token'));
  await page.route('**/socket.io/**', (r) => r.abort());
  await page.goto('/tablet/index.html');
  await expect(page.locator('#timerText')).toHaveText(/00:0[123]/);
  await expect(page.locator('#done')).toBeVisible({ timeout: 6000 });
  await expect(page.locator('#timer')).toBeHidden();
});

test('with an older server there is no hand button', async ({ page }) => {
  await open(page, 'auto', { type: 'idle', seq: 1, at: 'a' });
  await expect(page.locator('#idleName')).toHaveText('Планшет 1');
  await expect(page.locator('#hand')).toBeHidden();
});
