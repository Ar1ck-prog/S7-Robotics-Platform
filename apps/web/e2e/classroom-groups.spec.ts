import { expect, type Page, type Route, test } from '@playwright/test';

/**
 * «Класс» with several groups at once: tablets are taken for a group, only they get the commands.
 * The backend is fully mocked. SHOTS=<folder> also saves screenshots.
 * Run:  npx playwright test e2e/classroom-groups.spec.ts
 */
type Hold = { mine: boolean; by: string; groupId: string | null; group: string | null } | null;
const OTHER: Hold = { mine: false, by: 'Асель К.', groupId: 'g2', group: 'Б2' };

async function setup(page: Page, role: 'MENTOR' | 'ADMIN' = 'MENTOR') {
  const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
  const lesson = (id: string, group: string, groupId: string, from: number, studentsCount: number) => ({
    id, startsAt: at(from), endsAt: at(from + 90), status: 'planned', programNumber: 9, groupId, groupName: group, courseName: 'WeDo 2.0', studentsCount,
  });
  const tablets = [1, 2, 3, 4, 5].map((n) => ({
    id: `t${n}`, name: `Планшет ${n}`, branchId: null, sortOrder: n, paired: true, online: n !== 5, lastSeenAt: at(-60),
    screen: { type: 'idle', at: at(0), seq: 1 } as Record<string, unknown>,
    info: { battery: 40 + n * 10, charging: false, app: '1.2.3', front: 's7', wedo: true, spike: true, ev3: true, owner: true, locked: true, bluetooth: true },
    hold: (n === 1 ? OTHER : null) as Hold,
  }));
  const sent: { path: string; body: { tabletIds?: string[]; groupId?: string | null; takeOver?: string[]; type?: string } }[] = [];
  const user = { id: 'u1', role, fullName: 'Тест', phone: '+77010000001', status: 'active', createdAt: at(0), locale: 'ru' };
  const GET: Record<string, unknown> = {
    '/me/counters': { chats: 0, tasks: 0, notifications: 0 },
    '/classroom/files': [],
    '/branches': [],
    '/classwork/day': { date: at(0).slice(0, 10), lessons: [lesson('l0', 'В3', 'g3', -200, 4), lesson('l1', 'А1', 'g1', -5, 2)] },
    '/classwork/week': { lessons: [] },
    '/lessons/l0/methodology': { state: 'none' },
    '/lessons/l1/methodology': { state: 'none' },
  };
  await page.routeWebSocket(/socket\.io/, (ws) => void ws.close());
  await page.route('**/api/**', (route: Route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api/, '');
    if (path === '/auth/refresh') return route.fulfill({ json: { accessToken: 'test-token', user } });
    if (path === '/classroom/tablets') return route.fulfill({ json: tablets });
    if (route.request().method() === 'POST' && path.startsWith('/classroom/')) {
      const body = route.request().postDataJSON();
      sent.push({ path: path.slice('/classroom/'.length), body });
      const mine = tablets.filter((t) => (body.tabletIds ? body.tabletIds.includes(t.id) : t.hold?.mine));
      if (path.endsWith('/take')) mine.forEach((t) => (t.hold = { mine: true, by: 'Тест', groupId: body.groupId, group: body.groupId === 'g1' ? 'А1' : null }));
      if (path.endsWith('/release')) mine.forEach((t) => (t.hold = null));
      if (path.endsWith('/show')) mine.forEach((t) => (t.screen = { ...body, title: 'WeDo 2.0', at: at(0), seq: 2 }));
      return route.fulfill({ json: { ok: true, tablets: mine.length, online: mine.length } });
    }
    return path in GET ? route.fulfill({ json: GET[path] }) : route.fulfill({ status: 404, json: { message: `Нет мока для ${path}` } });
  });
  return { sent, tablets };
}
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${page.viewportSize()!.width}.png`, fullPage: true });
};
const tile = (page: Page, n: number) => page.getByRole('button', { name: new RegExp(`^(Выбрать )?Планшет ${n}(\\.|$)`) });

test('two children — two tablets: commands go only to them, the lesson ends, they are free', async ({ page }) => {
  const { sent } = await setup(page);
  await page.goto('/mentor/class');
  // the lesson running now and as many free tablets as there are children; the busy one says whose it is
  await expect(page.getByRole('button', { name: 'Взять планшеты: 2' })).toBeEnabled();
  await expect(tile(page, 1)).toHaveAccessibleName('Планшет 1. Занят: Асель К. · Б2');
  await expect(tile(page, 2)).toHaveAttribute('aria-pressed', 'true');
  await expect(tile(page, 3)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Таймер')).toHaveCount(0);
  await shot(page, '1-take');

  // nothing can be sent before that
  await page.getByText('Приложения', { exact: true }).click();
  await page.locator('button', { hasText: 'WeDo 2.0' }).first().click();
  await expect(page.getByText('Сначала возьмите планшеты для группы')).toBeVisible();
  expect(sent).toEqual([]);

  await page.getByRole('button', { name: 'Взять планшеты: 2' }).click();
  await expect(page.getByRole('heading', { name: 'Группа А1' })).toBeVisible();
  expect(sent.at(-1)).toMatchObject({ path: 'take', body: { tabletIds: ['t2', 't3'], groupId: 'g1', takeOver: [] } });

  await page.locator('button', { hasText: 'WeDo 2.0' }).first().click();
  await expect.poll(() => sent.at(-1)).toMatchObject({ path: 'show', body: { type: 'app', tabletIds: ['t2', 't3'] } });
  // only one child
  await tile(page, 3).click();
  await page.locator('button', { hasText: 'WeDo 2.0' }).first().click();
  await expect.poll(() => sent.at(-1)!.body.tabletIds).toEqual(['t3']);
  await page.getByRole('button', { name: 'Вся группа', exact: true }).click();
  await shot(page, '2-lesson');

  // a child came later
  await page.getByRole('button', { name: 'Другие планшеты: 3' }).click();
  await tile(page, 4).click();
  await expect(page.getByRole('button', { name: 'Другие планшеты: 2' })).toBeVisible();
  expect(sent.at(-1)).toMatchObject({ path: 'take', body: { tabletIds: ['t4'], groupId: 'g1', takeOver: [] } });

  await page.getByRole('button', { name: 'Закончить урок' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Закончить урок' }).click();
  await expect(page.getByText('Возьмите планшеты для группы', { exact: true })).toBeVisible();
  expect(sent.at(-1)).toEqual({ path: 'release', body: {} });
});

test('a busy tablet is taken only after a question; nothing sticks out of the screen', async ({ page }) => {
  const { sent } = await setup(page);
  await page.goto('/mentor/class');
  await expect(page.getByRole('button', { name: 'Взять планшеты: 2' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await tile(page, 1).click();
  await expect(page.getByRole('dialog')).toContainText('Сейчас он занят: Асель К. · Б2');
  await shot(page, '3-busy');
  await page.getByRole('dialog').getByRole('button', { name: 'Отмена' }).click();
  await expect(tile(page, 1)).toHaveAttribute('aria-pressed', 'false');
  await tile(page, 1).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Забрать' }).click();
  await tile(page, 3).click(); // give one up
  await page.getByRole('button', { name: 'Взять планшеты: 2' }).click();
  await expect(page.getByRole('heading', { name: 'Группа А1' })).toBeVisible();
  expect(sent.at(-1)).toMatchObject({ path: 'take', body: { tabletIds: ['t1', 't2'], takeOver: ['t1'] } });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test('the admin still manages every tablet', async ({ page }) => {
  await setup(page, 'ADMIN');
  await page.goto('/admin/class');
  await expect(page.getByRole('button', { name: 'Действия с планшетом' })).toHaveCount(5);
  await page.getByRole('button', { name: 'Действия с планшетом' }).first().click();
  await expect(page.getByRole('menuitem', { name: 'Переименовать' })).toBeVisible();
  // a sound in the middle of another lesson would disturb it
  await expect(page.getByRole('menuitem', { name: 'Найти: подать сигнал' })).toHaveCount(0);
});

test('a mentor can get the app for a phone, a tablet and a laptop', async ({ page }) => {
  await setup(page);
  await page.goto('/mentor/class');
  await page.getByRole('button', { name: 'Скачать приложение' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByAltText('QR-код страницы установки')).toBeVisible();
  await expect(dialog.getByRole('link', { name: /Скачать APK \d/ })).toHaveAttribute('href', '/tablet/s7-tablet.apk');
  await expect(dialog.getByRole('link', { name: 'Для ноутбука' })).toHaveAttribute('href', /\/tablet\/app\/$/);
  await shot(page, '9-download');
});
