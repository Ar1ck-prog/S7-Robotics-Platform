import { expect, type Page, type Route, test } from '@playwright/test';

/**
 * Class quiz for the projector, opened from the lesson editor («Предпросмотр»). The backend is fully mocked.
 * Run:  npx playwright test e2e/quiz-player.spec.ts
 */

const b = (kk: string, ru: string) => ({ kk, ru });
const question = (n: number, options = 3) => ({
  question: b(`Сұрақ ${n}`, `Вопрос ${n}`),
  options: ['Дұрыс', 'Қате-1', 'Қате-2', 'Қате-3'].slice(0, options).map((x) => b(`${x} ${n}`, `${x}-ру ${n}`)),
  correct: 0,
  fact: b(`Факт ${n}`, `Факт-ру ${n}`),
});

async function open(page: Page, quiz: unknown[]) {
  await page.addInitScript(() => localStorage.removeItem('s7-quiz-lang'));
  const user = { id: 'u1', role: 'SUPER_ADMIN', fullName: 'Тест', phone: '+77010000001', status: 'active', createdAt: new Date().toISOString(), locale: 'ru' };
  const lesson = { id: 'm1', programId: 'p1', number: 12, topic: 'Дабыл', goals: '', skillIds: [], plan: [], equipment: '', parentSummary: '', homework: '', quiz, materials: [], skills: [], history: [], prev: null, next: null, program: { id: 'p1', name: 'WeDo' } };
  const GET: Record<string, unknown> = { '/me/counters': { chats: 0, tasks: 0, notifications: 0 }, '/skills': [], '/branches': [], '/methodology/lessons/m1': lesson };
  await page.routeWebSocket(/socket\.io/, (ws) => void ws.close());
  await page.route('**/api/**', (route: Route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api/, '');
    if (path === '/auth/refresh') return route.fulfill({ json: { accessToken: 'test-token', user } });
    return path in GET ? route.fulfill({ json: GET[path] }) : route.fulfill({ status: 404, json: { message: `Нет мока для ${path}` } });
  });
  await page.goto('/admin/methodology/lessons/m1');
  await page.getByRole('button', { name: 'Предпросмотр' }).click();
  await expect(page.getByRole('heading', { name: 'Дайынсыңдар ма?' })).toBeVisible();
}

const tower = (page: Page, team: 0 | 1) => page.locator(`.qz-team-${team} .qz-floor`);
const start = async (page: Page) => {
  await page.getByRole('button', { name: 'Бастаймыз!' }).click();
  await expect(page.getByRole('heading', { name: 'Сұрақ 1' })).toBeVisible();
};

test('a right answer adds a brick, a missed one can be stolen, the result counts both', async ({ page }) => {
  await open(page, [question(1), question(2), question(3)]);
  await start(page);

  // 1: blue answers right
  await expect(page.locator('.qz-team-0')).toContainText('Кезек!');
  await page.getByRole('button', { name: /^Дұрыс 1/ }).click();
  await expect(page.getByText('Көк команда +1')).toBeVisible();
  await expect(page.locator('.qz-fact')).toContainText('Факт 1');
  await expect(tower(page, 0)).toHaveCount(1);
  await page.getByRole('button', { name: 'Келесі' }).click();

  // 2: yellow misses, blue steals
  await expect(page.locator('.qz-team-1')).toContainText('Кезек!');
  await page.getByRole('button', { name: /^Қате-1 2/ }).click();
  await expect(page.getByText('Көк команда жауап бере алады!')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Қате-1 2/ })).toBeHidden();
  await page.getByRole('button', { name: /^Дұрыс 2/ }).click();
  await expect(tower(page, 0)).toHaveCount(2);
  await page.getByRole('button', { name: 'Келесі' }).click();

  // 3: both miss, the right answer is shown and nobody gets a brick
  await page.getByRole('button', { name: /^Қате-1 3/ }).click();
  await page.getByRole('button', { name: /^Қате-2 3/ }).click();
  await expect(page.getByText('Қате!')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Дұрыс 3/ })).toBeVisible();
  await page.getByRole('button', { name: 'Нәтиже' }).click();
  await expect(page.getByRole('heading', { name: 'Көк команда жеңді!' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '2 : 0' })).toBeVisible();

  await page.getByRole('button', { name: 'Қайта ойнау' }).click();
  await expect(page.getByRole('heading', { name: 'Сұрақ 1' })).toBeVisible();
  await expect(tower(page, 0)).toHaveCount(0);
});

test('the language switches in the middle of a question and Esc closes the quiz', async ({ page }) => {
  await open(page, [question(1, 4), question(2)]);
  await start(page);
  await page.getByRole('button', { name: 'Рус' }).click();
  await expect(page.getByRole('heading', { name: 'Вопрос 1' })).toBeVisible();
  await expect(page.locator('.qz-brick')).toHaveCount(4);
  await page.locator('.qz-brick', { hasText: 'Дұрыс-ру 1' }).click();
  await expect(page.getByText('Синяя команда +1')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Вопрос 2' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.qz-stage')).toHaveCount(0);
});

test('when the battery runs out the answer is shown; the timer can be switched off', async ({ page }) => {
  await page.clock.install();
  await open(page, [question(1), question(2)]);
  await page.getByRole('button', { name: 'Бастаймыз!' }).click();
  for (let k = 0; k < 4; k++) await page.clock.runFor(900);
  await expect(page.getByRole('timer')).toBeVisible();
  for (let k = 0; k < 27; k++) await page.clock.runFor(1000);
  await expect(page.getByText('Уақыт бітті!')).toBeVisible();
  await page.getByRole('button', { name: 'Келесі' }).click();
  await page.getByRole('button', { name: 'Таймер' }).click();
  await expect(page.getByRole('timer')).toHaveCount(0);
  for (let k = 0; k < 30; k++) await page.clock.runFor(1000);
  await expect(page.getByRole('heading', { name: 'Сұрақ 2' })).toBeVisible();
  await expect(page.locator('.qz-key')).toHaveCount(3);
});
