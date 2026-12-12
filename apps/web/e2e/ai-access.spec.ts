import { expect, type Page, type Route, test } from '@playwright/test';

/**
 * «ИИ-администратор → Доступ к данным», «Проверка доступа», «Журнал доступа» and «Спросить ИИ» (mentor)
 * with a fully mocked backend: every /api/** call is answered here, nothing real is read or written.
 * Run:  PW_CHROMIUM_PATH=/usr/bin/chromium npx playwright test e2e/ai-access.spec.ts
 */

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}

const iso = (msAgo = 0) => new Date(Date.now() - msAgo).toISOString();
const CATS = { students: 'Ученики', prices: 'Стоимость обучения', faq: 'FAQ' };
const baseSettings = {
  enabled: true,
  dataAccessEnabled: true,
  provider: 'deepseek',
  model: null,
  systemPrompt: null,
  language: 'auto',
  style: 'friendly',
  maxAnswerTokens: 800,
  maxRecords: 20,
  maxToolCalls: 6,
  dailyRequestLimit: 100,
  dailyBudgetUsd: 1,
  allowedTools: null,
  updatedAt: iso(),
};
const profile = (p: string, configured: Record<string, string>, effective: Record<string, string>, ceiling: Record<string, string>, tools: string[]) => ({
  profile: p,
  settings: baseSettings,
  configured,
  effective,
  ceiling,
  tools,
});
const overview = {
  global: { aiEnabled: true, dataAccessEnabled: true },
  profiles: [
    profile(
      'internal_admin',
      { students: 'read_limited', prices: 'read_full', faq: 'read_full' },
      { students: 'read_limited', prices: 'read_full', faq: 'read_full' },
      { students: 'read_full', prices: 'read_full', faq: 'read_full' },
      ['get_students', 'get_public_prices', 'get_faq'],
    ),
    profile(
      'mentor',
      { students: 'read_limited', prices: 'no_access', faq: 'read_full' },
      { students: 'read_limited', prices: 'no_access', faq: 'read_full' },
      { students: 'read_full', prices: 'read_limited', faq: 'read_full' },
      ['get_students', 'get_faq'],
    ),
    profile(
      'parent',
      { students: 'read_full', prices: 'read_limited', faq: 'read_full' },
      { students: 'read_full', prices: 'read_limited', faq: 'read_full' },
      { students: 'read_full', prices: 'read_limited', faq: 'read_full' },
      ['get_students', 'get_public_prices', 'get_faq'],
    ),
    // prices: configured read_limited but the code ceiling is aggregated → effective differs from configured
    profile(
      'whatsapp',
      { students: 'no_access', prices: 'read_limited', faq: 'read_full' },
      { students: 'no_access', prices: 'aggregated', faq: 'read_full' },
      { students: 'aggregated', prices: 'aggregated', faq: 'read_full' },
      ['get_public_prices', 'get_faq'],
    ),
  ],
  tools: [
    { name: 'get_students', category: 'students', minLevel: 'aggregated', description: 'Ученики и группы' },
    { name: 'get_public_prices', category: 'prices', minLevel: 'read_limited', description: 'Публичные цены' },
    { name: 'get_faq', category: 'faq', minLevel: 'read_full', description: 'Частые вопросы' },
  ],
  readerRole: false,
  labels: {
    categories: CATS,
    profiles: {
      internal_admin: 'Внутренний ИИ администратора',
      mentor: 'ИИ преподавателя',
      parent: 'ИИ в кабинете родителя',
      whatsapp: 'Внешний ИИ в WhatsApp',
    },
  },
  levels: ['no_access', 'aggregated', 'read_limited', 'read_full'],
};

const logRow = (i: number, allowed = true) => ({
  id: `l${i}`,
  createdAt: iso(i * 60_000 + 1000),
  profile: 'mentor',
  source: 'chat',
  tool: allowed ? 'get_students' : 'get_debts',
  category: allowed ? 'students' : 'debts',
  level: allowed ? 'read_limited' : 'no_access',
  records: allowed ? 3 : 0,
  allowed,
  reason: allowed ? null : 'нет доступа к категории',
  durationMs: 40,
  args: null,
  requestId: `r${i}`,
  userId: 'u2',
  userName: 'Ментор Тест',
  userRole: 'MENTOR',
});

function makeBackend(role: 'ADMIN' | 'MENTOR') {
  const calls: Call[] = [];
  const gets: Call[] = [];
  let chatCount = 0;
  const json = (route: Route, data: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
  async function handle(route: Route) {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api/, '');
    const method = req.method();
    let body: unknown = null;
    try {
      body = req.postDataJSON();
    } catch {
      /* no body */
    }
    (method === 'GET' ? gets : calls).push({ method, path, query: url.searchParams, body });

    if (path === '/auth/refresh')
      return json(route, {
        accessToken: 'test-token',
        user: {
          id: 'u1',
          role,
          fullName: 'Тест',
          phone: '+77010000001',
          email: null,
          status: 'active',
          avatarKey: null,
          lastLoginAt: null,
          consentAt: null,
          createdAt: iso(),
          locale: 'ru',
        },
      });
    if (path === '/me/counters') return json(route, { chats: 0, tasks: 0, notifications: 0 });
    if (path === '/ai-admin/data-access' && method === 'GET') return json(route, overview);
    if (path === '/ai-admin/data-access/global') return json(route, { ...overview.global, ...(body as object) });
    if (/^\/ai-admin\/data-access\/[a-z_]+\/(permissions|settings)$/.test(path)) return json(route, overview.profiles[3]);
    if (path === '/ai-admin/data-access/log') {
      if (url.searchParams.get('before')) return json(route, [logRow(60), logRow(61, false)]);
      if (url.searchParams.get('allowed') === 'false') return json(route, [logRow(1, false)]);
      return json(
        route,
        Array.from({ length: 50 }, (_, i) => logRow(i + 1, i % 5 !== 0)),
      );
    }
    if (path === '/ai-admin/data-access/subjects') return json(route, [{ id: '11111111-1111-4111-8111-111111111111', fullName: 'Анна Ментор' }]);
    if (path === '/ai-admin/data-access/test')
      return json(route, {
        text: 'В вашей группе 8 учеников.',
        toolsUsed: ['get_students', 'get_debts'],
        calls: [
          { tool: 'get_students', category: 'students', level: 'read_limited', allowed: true, reason: null, records: 8, durationMs: 31 },
          { tool: 'get_debts', category: 'debts', level: 'no_access', allowed: false, reason: 'нет доступа к категории', records: 0, durationMs: 0 },
        ],
        blocked: [{ tool: 'get_debts', category: 'debts', level: 'no_access', allowed: false, reason: 'нет доступа к категории', records: 0, durationMs: 0 }],
        categories: ['students'],
        usage: { inputTokens: null, outputTokens: null, costUsd: null },
        durationMs: 1234,
        provider: 'anthropic',
        model: 'claude-test',
        profile: 'mentor',
        requestId: 'req-1',
      });
    if (path === '/ai/data-chat') {
      chatCount++;
      if (chatCount > 1) return json(route, { message: 'Дневной лимит вопросов к ИИ исчерпан' }, 429);
      return json(route, {
        text: 'Завтра у вас два занятия.',
        toolsUsed: [],
        calls: [],
        blocked: [],
        categories: [],
        usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.0001 },
        durationMs: 500,
        provider: 'deepseek',
        model: 'deepseek-chat',
        profile: 'mentor',
        requestId: 'r',
      });
    }
    return json(route, { message: `Нет мока для ${method} ${path}` }, 404);
  }
  return { calls, gets, handle };
}

async function setup(page: Page, role: 'ADMIN' | 'MENTOR' = 'ADMIN') {
  const backend = makeBackend(role);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.routeWebSocket(/socket\.io/, (ws) => void ws.close());
  await page.route('**/api/**', (r) => void backend.handle(r));
  return { ...backend, errors };
}

const noSideScroll = async (page: Page) => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'horizontal page overflow').toBeLessThanOrEqual(1);
};

test('global switches, permission matrix with ceilings and the settings form', async ({ page }) => {
  const b = await setup(page);
  await page.goto('/admin/ai-admin/data-access');
  await expect(page.getByText('Права записи не существуют')).toBeVisible();
  await expect(page.getByText(/READ ONLY/)).toBeVisible(); // readerRole = false
  await noSideScroll(page);

  // global switch → PUT
  await page.getByRole('switch', { name: 'ИИ включён' }).click();
  await expect.poll(() => b.calls.find((c) => c.path === '/ai-admin/data-access/global')?.body).toEqual({ aiEnabled: false });

  // WhatsApp: personal data note, levels above the ceiling are disabled
  await page.getByRole('radio', { name: /Внешний ИИ в WhatsApp/ }).click();
  await expect(page.getByText(/заблокированы в коде/)).toBeVisible();
  const students = page.getByRole('radiogroup', { name: 'Ученики' });
  await expect(students.getByRole('radio', { name: 'Полное чтение' })).toBeDisabled();
  await expect(students.getByRole('radio', { name: 'Ограниченное чтение' })).toBeDisabled();
  await expect(students.getByRole('radio', { name: 'Полное чтение' })).toHaveAttribute('title', 'Недоступно для этого профиля (ограничение безопасности)');
  await expect(students.getByRole('radio', { name: 'Только статистика' })).toBeEnabled();
  // configured differs from effective
  await expect(page.getByText('Действует: Только статистика')).toBeVisible();

  // change one category → only it is sent
  await expect(page.getByRole('button', { name: 'Сохранить права' })).toBeDisabled();
  await students.getByRole('radio', { name: 'Только статистика' }).click();
  await page.getByRole('button', { name: 'Сохранить права' }).click();
  await expect.poll(() => b.calls.find((c) => c.path === '/ai-admin/data-access/whatsapp/permissions')?.body).toEqual({ levels: { students: 'aggregated' } });

  // settings: numbers validated, tools limited to those the profile can reach
  await page.getByLabel('Максимум записей за запрос').fill('500');
  await expect(page.getByText('Целое число от 1 до 100')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Сохранить настройки' })).toBeDisabled();
  await page.getByLabel('Максимум записей за запрос').fill('30');
  await expect(page.getByRole('option', { name: 'Anthropic (Claude)' })).toBeDisabled();
  await expect(page.getByRole('list', { name: 'Инструменты' }).getByText('get_public_prices')).toHaveCount(0); // prices ceiling is aggregated: that tool can never run
  await page.getByRole('switch', { name: 'Все разрешённые' }).click();
  await page.getByRole('checkbox', { name: /get_faq/ }).click(); // unselect one
  await page.getByRole('button', { name: 'Сохранить настройки' }).click();
  await expect.poll(() => b.calls.some((c) => c.path === '/ai-admin/data-access/whatsapp/settings')).toBe(true);
  const sent = b.calls.find((c) => c.path === '/ai-admin/data-access/whatsapp/settings')!.body as Record<string, unknown>;
  expect(sent.maxRecords).toBe(30);
  expect(sent.allowedTools).toEqual(['get_students']);
  expect(sent.provider).toBe('deepseek');
  await noSideScroll(page);
  expect(b.errors).toEqual([]);
});

test('access check chat: profile + subject, tools, blocked calls, tokens', async ({ page }) => {
  const b = await setup(page);
  await page.goto('/admin/ai-admin/test');
  await expect(page.getByText('Песочница: ничего не отправляется клиентам')).toBeVisible(); // default = WhatsApp sandbox
  await page.getByRole('tab', { name: 'Проверка доступа' }).click();
  await expect(page.getByText(/те же ограничения, что и настоящие чаты/)).toBeVisible();
  await page.getByLabel('Профиль ИИ').selectOption('mentor');
  // chat is locked until a subject is chosen
  await expect(page.getByRole('textbox', { name: 'Вопрос ИИ' })).toBeDisabled();
  await page.getByPlaceholder('Имя…').fill('Анна');
  await page.getByLabel('Проверить от имени преподавателя').selectOption({ label: 'Анна Ментор' });
  await page.getByRole('textbox', { name: 'Вопрос ИИ' }).fill('Сколько учеников в группе?');
  await page.getByRole('button', { name: 'Отправить вопрос' }).click();
  await expect(page.getByRole('log', { name: 'Проверка доступа' }).getByText('В вашей группе 8 учеников.')).toBeVisible();
  const d = page.getByLabel('Детали ответа');
  await expect(d.getByText('get_students')).toBeVisible();
  await expect(d.getByText('заблокировано')).toBeVisible();
  await expect(d.getByText('Причина: нет доступа к категории')).toBeVisible();
  await expect(d.getByText('нет данных').first()).toBeVisible(); // anthropic: no token data
  await expect(d.getByText('anthropic · claude-test')).toBeVisible();
  await expect(d.getByText(/1,2 с|1\.2 с/)).toBeVisible();
  expect(b.calls.find((c) => c.path === '/ai-admin/data-access/test')?.body).toEqual({
    profile: 'mentor',
    subjectUserId: '11111111-1111-4111-8111-111111111111',
    messages: [{ role: 'user', content: 'Сколько учеников в группе?' }],
  });
  await noSideScroll(page);
  expect(b.errors).toEqual([]);
});

test('access log: renders, filters and loads more with before', async ({ page }) => {
  const b = await setup(page);
  await page.goto('/admin/ai-admin/access-log');
  const list = page.getByRole('list', { name: 'Журнал доступа ИИ к данным' });
  await expect(list.getByRole('listitem')).toHaveCount(50);
  await expect(list.getByText('Ментор Тест').first()).toBeVisible();
  await expect(list.getByText('нет доступа к категории').first()).toBeVisible();
  await noSideScroll(page);

  await page.getByRole('button', { name: 'Показать ещё' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(52);
  expect(b.gets.some((g) => g.path === '/ai-admin/data-access/log' && !!g.query.get('before'))).toBe(true);

  await page.getByLabel('Результат').selectOption('false');
  await expect(list.getByRole('listitem')).toHaveCount(1);
  expect(b.gets.some((g) => g.path === '/ai-admin/data-access/log' && g.query.get('allowed') === 'false')).toBe(true);
  await page.getByRole('combobox', { name: 'Профиль', exact: true }).selectOption('mentor');
  await expect.poll(() => b.gets.some((g) => g.query.get('profile') === 'mentor' && g.query.get('allowed') === 'false')).toBe(true);
  expect(b.errors).toEqual([]);
});

test('mentor «Спросить ИИ» posts to /ai/data-chat and explains limits', async ({ page }) => {
  const b = await setup(page, 'MENTOR');
  await page.goto('/mentor/ask-ai');
  await expect(page.getByRole('heading', { name: 'Спросить ИИ' })).toBeVisible();
  await expect(page.getByText('ИИ видит только данные ваших групп и не может ничего изменить')).toBeVisible();
  await page.getByRole('textbox', { name: 'Вопрос ИИ' }).fill('Что у меня завтра?');
  await page.getByRole('button', { name: 'Отправить вопрос' }).click();
  await expect(page.getByText('Завтра у вас два занятия.')).toBeVisible();
  expect(b.calls.find((c) => c.path === '/ai/data-chat')?.body).toEqual({ messages: [{ role: 'user', content: 'Что у меня завтра?' }] });
  // the 2nd request hits the daily limit (429) → readable message
  await page.getByRole('textbox', { name: 'Вопрос ИИ' }).fill('А послезавтра?');
  await page.getByRole('button', { name: 'Отправить вопрос' }).click();
  await expect(page.getByRole('alert').getByText(/Лимит вопросов исчерпан/)).toBeVisible();
  // nothing about the conversation is kept in the browser
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('завтра');
  await noSideScroll(page);
  expect(b.errors).toEqual([]);
});
