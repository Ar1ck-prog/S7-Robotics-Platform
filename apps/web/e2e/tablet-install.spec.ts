import { expect, test, type Page } from '@playwright/test';

/** `/tablet/app/`: which way of installing a device is offered, and what a laptop sees instead of a dead «open» button. */
const UA = {
  android: 'Mozilla/5.0 (Linux; Android 16; SM-X115) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
  old: 'Mozilla/5.0 (Linux; Android 7.1.1; SM-T560) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/95.0.0.0 Safari/537.36',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
};
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${page.viewportSize()!.width}.png`, fullPage: true });
};
const noSideScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test.describe('Android', () => {
  test.use({ userAgent: UA.android });
  test('gets the APK, really an APK', async ({ page }) => {
    await page.goto('/tablet/app/index.html');
    const { versionName } = await (await page.request.get('/tablet/version.json')).json();
    const button = page.locator('#here #apk');
    await expect(button).toHaveText(`Скачать приложение · ${versionName}`);
    await expect(page.locator('#oldAndroid')).toBeHidden();
    const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
    expect(file.suggestedFilename()).toBe('S7-Class.apk');
    expect(await file.failure()).toBeNull();
    const body = await (await page.request.get('/tablet/s7-tablet.apk')).body();
    expect(body.subarray(0, 2).toString()).toBe('PK');
    await noSideScroll(page);
    await shot(page, 'install-android');
    await page.getByRole('button', { name: 'ҚАЗ' }).click();
    await expect(button).toContainText('Қосымшаны жүктеу');
    await page.reload();
    await expect(button).toContainText('Қосымшаны жүктеу');
  });
});

test.describe('Android 7', () => {
  test.use({ userAgent: UA.old });
  test('is told to use the browser', async ({ page }) => {
    await page.goto('/tablet/app/index.html');
    await expect(page.locator('#here #oldAndroid')).toBeVisible();
  });
});

test.describe('laptop', () => {
  test.use({ userAgent: UA.windows, isMobile: false, hasTouch: false });
  test('installs the page from the browser', async ({ page }) => {
    await page.goto('/tablet/app/index.html');
    await expect(page.locator('#here h2')).toHaveText('Ноутбук или компьютер');
    await expect(page.locator('#here #open')).toHaveAttribute('href', '/tablet/');
    await expect(page.locator('#apk')).toBeHidden();
    // Chrome says the page can be installed
    await page.evaluate(() => {
      const w = window as unknown as { asked: number };
      w.asked = 0;
      window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: () => void w.asked++ }));
    });
    await shot(page, 'install-laptop');
    await page.getByRole('button', { name: 'Установить на этот компьютер' }).click();
    expect(await page.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(1);
    // the APK is still there for somebody downloading it for a tablet
    await page.getByText('Планшет или телефон Android').click();
    await expect(page.locator('#apk')).toBeVisible();
    await noSideScroll(page);
  });

  for (const [app, title, href] of [['wedo', 'WeDo 2.0', null], ['ev3', 'EV3 Classroom', null], ['spike', 'SPIKE', 'https://spike.legoeducation.com/']] as const) {
    test(`pupil's screen: ${app}`, async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem('s7.tablet', 'test-token'));
      await page.route('**/api/classroom/device/me', (r) => r.fulfill({ json: { id: '1', name: 'Ноутбук 1', screen: { type: 'app', app, title, seq: 1, at: new Date().toISOString() } } }));
      await page.route('**/socket.io/**', (r) => r.abort());
      await page.goto('/tablet/index.html');
      await expect(page.locator('#appTitle')).toContainText(title);
      if (href) await expect(page.locator('#appBtn')).toHaveAttribute('href', href);
      else await expect(page.locator('#appBtn')).not.toHaveAttribute('href', /.*/);
      await expect(page.locator('#appOpen')).toBeVisible({ visible: !!href });
      await expect(page.locator('#app .hint')).toBeHidden();
      await page.evaluate(() => (document.querySelector('[data-l="ru"]') as HTMLElement | null)?.click());
      await shot(page, `laptop-${app}`);
    });
  }
});

test.describe('iPhone', () => {
  test.use({ userAgent: UA.iphone });
  test('is told about the home screen', async ({ page }) => {
    await page.goto('/tablet/app/index.html');
    await expect(page.locator('#here')).toContainText('На экран „Домой“');
    await expect(page.locator('#apk')).toBeHidden();
  });
});

test('the manifest and its icons are there', async ({ request }) => {
  const m = await (await request.get('/tablet/manifest.webmanifest')).json();
  expect(m).toMatchObject({ start_url: '/tablet/', scope: '/tablet/', display: 'standalone' });
  for (const i of m.icons) expect((await request.get(i.src)).headers()['content-type']).toBe('image/png');
});

for (const [w, h] of [[740, 360], [640, 360], [360, 740], [1340, 800]]) {
  test(`the code can be typed at ${w}×${h}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.route('**/socket.io/**', (r) => r.abort());
    let code = '';
    await page.route('**/api/classroom/device/pair', (r) => {
      code = r.request().postDataJSON().code;
      return r.fulfill({ status: 400, json: { message: 'Код не подошёл' } });
    });
    await page.goto('/tablet/index.html');
    // a real tap: fails when something covers the key
    await page.getByRole('button', { name: 'РУС' }).click();
    for (const d of '237150') await page.locator('#pair').getByRole('button', { name: d, exact: true }).click({ timeout: 3000 });
    await shot(page, `pair-${h}`);
    await page.getByRole('button', { name: 'Подключить' }).click();
    await expect(page.locator('#pairErr')).toHaveText('Код не подошёл');
    expect(code).toBe('237150');
    // nothing is cut off, whatever the language
    for (const l of ['РУС', 'ҚАЗ']) {
      await page.getByRole('button', { name: l }).click();
      for (const el of ['#pair h1', '#pairBtn', '#langs1', '#pad']) await expect(page.locator(el)).toBeInViewport({ ratio: 1 });
    }
    await noSideScroll(page);
  });
}
