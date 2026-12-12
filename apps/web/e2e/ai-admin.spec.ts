import { expect, type Page, type Route, test } from '@playwright/test';

/**
 * «ИИ-администратор» with a fully mocked backend: every /api/** call is answered here, so no real server,
 * database, WhatsApp or DeepSeek is involved and nothing is ever sent to anyone.
 * Run (needs the web app served at PW_BASE_URL, default http://localhost:5173):  npx playwright test e2e/ai-admin.spec.ts
 */

const HOUR = 3600_000;
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();

interface Call {
  method: string;
  path: string;
  body: unknown;
}

function makeBackend() {
  const calls: Call[] = [];
  const conv = {
    c1: {
      id: 'c1',
      phone: '+77011112233',
      profileName: 'Айгерим Тест',
      mode: 'approval',
      needsHuman: false,
      handoffReason: null,
      unreadCount: 2,
      lastMessageAt: iso(5 * 60_000),
      lastMessagePreview: 'Сколько стоит робототехника?',
      lastInboundAt: iso(5 * 60_000),
      archived: false,
      language: 'ru',
      leadId: null,
      leadName: null,
      leadStatus: null,
      drafts: 1,
      recentFailures: 0,
      windowOpen: true,
      windowExpiresAt: new Date(Date.now() + 23 * HOUR).toISOString(),
    },
    c2: {
      id: 'c2',
      phone: '+77019998877',
      profileName: 'Дмитрий Закрытое-Окно',
      mode: 'manual',
      needsHuman: true,
      handoffReason: 'Вопрос о возврате денег',
      unreadCount: 0,
      lastMessageAt: iso(30 * HOUR),
      lastMessagePreview: 'Верните деньги',
      lastInboundAt: iso(30 * HOUR),
      archived: false,
      language: 'ru',
      leadId: null,
      leadName: null,
      leadStatus: null,
      drafts: 0,
      recentFailures: 0,
      windowOpen: false,
      windowExpiresAt: new Date(Date.now() - 6 * HOUR).toISOString(),
    },
  } as Record<string, Record<string, unknown>>;
  const messages: Record<string, Record<string, unknown>[]> = {
    c1: [
      {
        id: 'm1',
        direction: 'in',
        author: 'customer',
        type: 'text',
        body: 'Сколько стоит робототехника?',
        media: null,
        template: null,
        status: 'received',
        errorCode: null,
        errorMessage: null,
        createdAt: iso(6 * 60_000),
        sentAt: iso(6 * 60_000),
        deliveredAt: null,
        readAt: null,
        approvedAt: null,
        aiMeta: null,
      },
      {
        id: 'm2',
        direction: 'in',
        author: 'customer',
        type: 'image',
        body: null,
        media: { mime_type: 'image/jpeg' },
        template: null,
        status: 'received',
        errorCode: null,
        errorMessage: null,
        createdAt: iso(5.5 * 60_000),
        sentAt: iso(5.5 * 60_000),
        deliveredAt: null,
        readAt: null,
        approvedAt: null,
        aiMeta: null,
      },
      {
        id: 'm-draft',
        direction: 'out',
        author: 'ai',
        type: 'text',
        body: 'Здравствуйте! Месяц обучения стоит 25 000 ₸.',
        media: null,
        template: null,
        status: 'draft',
        errorCode: null,
        errorMessage: null,
        createdAt: iso(5 * 60_000),
        sentAt: null,
        deliveredAt: null,
        readAt: null,
        approvedAt: null,
        aiMeta: { usedFacts: ['K1'], leadSuggestion: { parentName: 'Айгерим', childName: 'Тимур', childAge: 9, interest: 'робототехника' } },
      },
    ],
    c2: [
      {
        id: 'n1',
        direction: 'in',
        author: 'customer',
        type: 'text',
        body: 'Верните деньги',
        media: null,
        template: null,
        status: 'received',
        errorCode: null,
        errorMessage: null,
        createdAt: iso(30 * HOUR),
        sentAt: iso(30 * HOUR),
        deliveredAt: null,
        readAt: null,
        approvedAt: null,
        aiMeta: null,
      },
    ],
  };
  const settings = {
    aiEnabled: false,
    autoSendEnabled: false,
    defaultMode: 'approval',
    model: 'deepseek-chat',
    persona: null,
    publishCatalog: true,
    createLeads: true,
    dailyBudgetUsd: 1,
    maxRepliesPerHour: 6,
    retentionDays: 180,
    updatedAt: iso(HOUR),
  };
  const detail = (id: string) => ({ ...conv[id], lead: null, messages: messages[id] });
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
    if (method !== 'GET') calls.push({ method, path, body });

    if (path === '/auth/refresh')
      return json(route, {
        accessToken: 'test-token',
        user: {
          id: 'u1',
          role: 'ADMIN',
          fullName: 'Тест Админ',
          phone: '+77010000001',
          email: null,
          status: 'active',
          avatarKey: null,
          lastLoginAt: null,
          consentAt: null,
          createdAt: iso(HOUR),
          locale: 'ru',
        },
      });
    if (path === '/me/counters') return json(route, { chats: 0, tasks: 0, notifications: 0 });
    if (path === '/ai-admin/overview')
      return json(route, {
        conversations: 2,
        unread: 1,
        needsHuman: 1,
        drafts: 1,
        failedToday: 0,
        openWindows: 1,
        pendingEvents: 0,
        leadsWeek: 0,
        spentTodayUsd: 0.12,
        dailyBudgetUsd: 1,
        aiEnabled: settings.aiEnabled,
        autoSendEnabled: false,
        defaultMode: 'approval',
        whatsapp: { configured: true, enabled: true, lastError: null, lastCheckedAt: iso(HOUR) },
        deepseek: { enabled: true, hasKey: true, lastError: null, lastCheckedAt: null },
        queue: { waiting: 0, active: 0, delayed: 0, failed: 0 },
      });
    if (path === '/ai-admin/settings') return json(route, settings);
    if (path === '/ai-admin/knowledge') return json(route, []);
    if (path === '/ai-admin/conversations' && method === 'GET') {
      const f = url.searchParams.get('filter') ?? 'all';
      const rows = Object.values(conv).filter((c) =>
        f === 'needs_human' ? c.needsHuman : f === 'unread' ? (c.unreadCount as number) > 0 : f === 'drafts' ? (c.drafts as number) > 0 : f !== 'archived',
      );
      return json(route, rows);
    }
    let m = path.match(/^\/ai-admin\/conversations\/([^/]+)$/);
    if (m && method === 'GET') return conv[m[1]] ? json(route, detail(m[1])) : json(route, { message: 'Диалог не найден' }, 404);
    m = path.match(/^\/ai-admin\/conversations\/([^/]+)\/read$/);
    if (m) {
      conv[m[1]].unreadCount = 0;
      return json(route, { ok: true, metaRead: false });
    }
    m = path.match(/^\/ai-admin\/conversations\/([^/]+)\/mode$/);
    if (m) {
      conv[m[1]].mode = (body as { mode: string }).mode;
      let cancelled = 0;
      if (conv[m[1]].mode === 'manual') {
        for (const x of messages[m[1]]) if (x.status === 'draft') ((x.status = 'cancelled'), cancelled++);
        conv[m[1]].drafts = 0;
      }
      return json(route, { ...detail(m[1]), cancelled });
    }
    m = path.match(/^\/ai-admin\/messages\/([^/]+)\/approve$/);
    if (m) {
      const msg = messages.c1.find((x) => x.id === m![1])!;
      msg.status = 'queued';
      if ((body as { body?: string } | null)?.body) msg.body = (body as { body: string }).body;
      conv.c1.drafts = 0;
      return json(route, { id: m[1], status: 'queued' });
    }
    m = path.match(/^\/ai-admin\/conversations\/([^/]+)\/lead$/);
    if (m) return json(route, { id: 'new-lead' });
    if (path === '/ai-admin/knowledge/preview') return json(route, [{ ref: 'K1', kind: 'schedule', title: 'Расписание', content: 'Вт и Чт, 17:00' }]);
    if (path === '/ai-admin/analytics')
      return json(route, {
        days: 30,
        inbound: 12,
        outbound: 9,
        aiDrafts: 5,
        aiApproved: 3,
        aiAuto: 0,
        aiEdited: 1,
        aiRejected: 1,
        failed: 1,
        delivered: 8,
        read: 6,
        conversations: 4,
        handoffs: 1,
        withLead: 1,
        medianFirstResponseMin: 3.5,
        daily: [{ day: new Date().toISOString().slice(0, 10), inbound: 12, outbound: 9 }],
        cost: { usd: 0.0123, calls: 7, errors: 0 },
        leads: [{ status: 'new', n: 1 }],
      });
    if (path === '/leads')
      return json(route, [
        {
          id: 'l1',
          name: 'Мама Айгерим',
          phone: '+77011112233',
          childName: 'Тимур',
          childAge: 9,
          source: 'WhatsApp',
          status: 'new',
          comment: null,
          courseName: null,
          createdAt: iso(HOUR),
        },
        {
          id: 'l2',
          name: 'С сайта',
          phone: '+77010000000',
          childName: null,
          childAge: null,
          source: 'Сайт',
          status: 'new',
          comment: null,
          courseName: null,
          createdAt: iso(HOUR),
        },
      ]);
    if (path === '/ai/providers' && method === 'GET')
      return json(route, [
        { provider: 'deepseek', model: null, enabled: true, hasApiKey: true, apiKeyMasked: '••••••••', lastCheckedAt: null, lastError: null, updatedAt: null },
      ]);
    if (path === '/ai/providers/deepseek')
      return json(route, {
        provider: 'deepseek',
        model: null,
        enabled: true,
        hasApiKey: true,
        apiKeyMasked: '••••••••',
        lastCheckedAt: null,
        lastError: null,
        updatedAt: null,
      });
    if (path === '/ai-admin/integrations/whatsapp' && method === 'GET')
      return json(route, {
        configured: true,
        enabled: true,
        phoneNumberId: '••••1234',
        businessAccountId: null,
        hasAccessToken: true,
        hasAppSecret: true,
        verifyTokenHint: '••••••••',
        webhookUrl: 'https://example.test/api/whatsapp/webhook',
        graphVersion: 'v21.0',
        lastCheckedAt: null,
        lastError: null,
      });
    if (path === '/ai-admin/integrations/whatsapp/test')
      return json(route, {
        connected: true,
        phoneNumber: '+7 701 000 00 00',
        verifiedName: 'Тест Центр',
        qualityRating: 'GREEN',
        checks: [
          { name: 'Meta API отвечает', ok: true, detail: 'Тест Центр' },
          { name: 'Интеграция включена', ok: false, detail: 'Пока выключена' },
        ],
      });
    if (path === '/ai-admin/templates')
      return json(route, [{ name: 'hello_ru', language: 'ru', status: 'APPROVED', category: 'UTILITY', bodyParams: 1, bodyText: 'Здравствуйте, {{1}}!' }]);
    if (path === '/ai-admin/test-chat')
      return json(route, {
        reply: 'Занятия проходят по вторникам и четвергам.',
        language: 'ru',
        handoff: false,
        handoffReason: null,
        intent: 'question',
        lead: null,
        usedFacts: ['K1'],
        blocked: [],
        costUsd: 0.0003,
        facts: [{ ref: 'K1', title: 'Расписание' }],
        outcome: 'draft',
        sandbox: true,
      });
    return json(route, { message: `Нет мока для ${method} ${path}` }, 404);
  }
  return { calls, handle, conv };
}

async function setup(page: Page) {
  const backend = makeBackend();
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

async function openThread(page: Page, name: string) {
  await page.goto('/admin/ai-admin/conversations');
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await expect(page.getByRole('log', { name: 'Сообщения' })).toBeVisible();
}

test('inbox renders conversations with badges and the thread', async ({ page }) => {
  const b = await setup(page);
  await page.goto('/admin/ai-admin/conversations');
  await expect(page.getByRole('heading', { level: 1, name: 'ИИ-администратор' })).toBeVisible();
  const list = page.getByRole('complementary', { name: 'Переписки' });
  await expect(list.getByText('Айгерим Тест')).toBeVisible();
  await expect(list.getByText('Дмитрий Закрытое-Окно')).toBeVisible();
  await expect(list.getByRole('listitem').getByText('Нужен человек')).toBeVisible(); // badge (the filter chip has the same words)
  await expect(list.getByText('Окно закрыто')).toBeVisible();
  await noSideScroll(page);

  await list.getByRole('button', { name: /Айгерим/ }).click();
  await expect(page).toHaveURL(/conversations\/c1/);
  const log = page.getByRole('log', { name: 'Сообщения' });
  await expect(log.getByText('Сколько стоит робототехника?')).toBeVisible();
  await expect(log.getByText('📎 image/jpeg')).toBeVisible();
  await expect(log.getByText('Черновик ИИ')).toBeVisible();
  await expect(log.getByText('Факты: K1')).toBeVisible();
  await noSideScroll(page);
  // opening marks the dialogue as read
  await expect.poll(() => b.calls.some((c) => c.path === '/ai-admin/conversations/c1/read')).toBe(true);
  // phone: back returns to the list
  if ((page.viewportSize()?.width ?? 1280) < 1024) {
    await page.getByRole('button', { name: 'К списку переписок' }).click();
    await expect(page).toHaveURL(/conversations$/);
  }
  expect(b.errors).toEqual([]);
});

test('AI lead suggestion card opens the create-lead dialog prefilled; the admin confirms', async ({ page }) => {
  const b = await setup(page);
  await openThread(page, 'Айгерим');
  const card = page.getByRole('region', { name: 'ИИ предлагает создать заявку' });
  await expect(card).toBeVisible();
  await expect(card.getByText(/Тимур/)).toBeVisible();
  expect(b.calls.some((c) => c.path.endsWith('/lead'))).toBe(false); // nothing is created automatically
  await card.getByRole('button', { name: 'Создать заявку' }).click();
  const dlg = page.getByRole('dialog', { name: 'Создать заявку' });
  await expect(dlg.getByLabel('Имя родителя')).toHaveValue('Айгерим');
  await expect(dlg.getByLabel('Имя ребёнка')).toHaveValue('Тимур');
  await expect(dlg.getByLabel('Возраст ребёнка')).toHaveValue('9');
  await expect(dlg.getByLabel('Комментарий')).toHaveValue('Интерес: робототехника');
  await dlg.getByRole('button', { name: 'Создать заявку' }).click();
  await expect
    .poll(() => b.calls.find((c) => c.path === '/ai-admin/conversations/c1/lead')?.body)
    .toEqual({ name: 'Айгерим', childName: 'Тимур', childAge: 9, comment: 'Интерес: робототехника' });
});

test('approving a draft calls the approve endpoint', async ({ page }) => {
  const b = await setup(page);
  await openThread(page, 'Айгерим');
  await page.getByRole('button', { name: 'Одобрить и отправить' }).click();
  await expect.poll(() => b.calls.find((c) => c.path === '/ai-admin/messages/m-draft/approve')?.method).toBe('POST');
  await expect(page.getByText('Ответ поставлен в очередь на отправку')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Одобрить и отправить' })).toHaveCount(0);
});

test('editing a draft sends the edited text', async ({ page }) => {
  const b = await setup(page);
  await openThread(page, 'Айгерим');
  await page.getByRole('button', { name: 'Изменить' }).click();
  await page.getByRole('textbox', { name: 'Текст ответа' }).fill('Исправленный ответ');
  await page.getByRole('button', { name: 'Отправить правку' }).click();
  await expect.poll(() => b.calls.find((c) => c.path.endsWith('/approve'))?.body).toEqual({ body: 'Исправленный ответ' });
});

test('switching to MANUAL calls the mode endpoint and reports cancelled drafts; AUTO asks for confirmation', async ({ page }) => {
  const b = await setup(page);
  await openThread(page, 'Айгерим');
  await page.getByRole('tab', { name: 'Авто' }).click();
  await expect(page.getByRole('dialog', { name: /Включить режим «Авто»/ })).toBeVisible();
  expect(b.calls.some((c) => c.path.endsWith('/mode'))).toBe(false); // nothing happens before confirming
  await page.getByRole('button', { name: 'Отмена' }).click();

  await page.getByRole('tab', { name: 'Вручную' }).click();
  await expect.poll(() => b.calls.find((c) => c.path === '/ai-admin/conversations/c1/mode')).toMatchObject({ method: 'PUT', body: { mode: 'manual' } });
  await expect(page.getByText('Отменено черновиков ИИ: 1')).toBeVisible();
});

test('composer is disabled with an explanation when the 24-hour window is closed', async ({ page }) => {
  const b = await setup(page);
  await openThread(page, 'Дмитрий');
  await expect(page.getByRole('textbox', { name: 'Сообщение клиенту' })).toBeDisabled();
  await expect(page.getByText(/Окно 24 часа закрыто/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Отправить сообщение' })).toBeDisabled();
  await expect(page.getByText('Вопрос о возврате денег')).toBeVisible(); // needsHuman banner
  // the template picker is the way to write
  await page.getByRole('button', { name: 'Отправить шаблон WhatsApp' }).click();
  await expect(page.getByRole('dialog', { name: 'Отправить шаблон WhatsApp' })).toBeVisible();
  await page.getByRole('combobox').selectOption('hello_ru|ru');
  await page.getByLabel(/Параметр/).fill('Дмитрий');
  await expect(page.getByText('Здравствуйте, Дмитрий!')).toBeVisible();
  await page.getByRole('button', { name: 'Отправить шаблон', exact: true }).click();
  await expect
    .poll(() => b.calls.find((c) => c.path === '/ai-admin/conversations/c2/template')?.body)
    .toEqual({ name: 'hello_ru', language: 'ru', params: ['Дмитрий'] });
});

test('test chat shows the sandbox banner and the AI reply', async ({ page }) => {
  const b = await setup(page);
  await page.goto('/admin/ai-admin/test');
  await expect(page.getByText('Песочница: ничего не отправляется клиентам и заявки не создаются')).toBeVisible();
  await page.getByRole('textbox', { name: 'Сообщение клиента' }).fill('Когда занятия?');
  await page.getByRole('button', { name: 'Отправить в песочницу' }).click();
  await expect(page.getByRole('region', { name: 'Ответ ИИ' }).getByText('Занятия проходят по вторникам и четвергам.')).toBeVisible();
  await expect(page.getByText('Появился бы черновик')).toBeVisible();
  await expect(page.getByLabel('Разбор ответа').getByText(/K1.*Расписание/)).toBeVisible(); // used fact
  const call = b.calls.find((c) => c.path === '/ai-admin/test-chat');
  expect(call?.body).toEqual({ messages: [{ role: 'customer', text: 'Когда занятия?' }], mode: 'approval' });
  // the reply can continue the dialogue locally
  await page.getByRole('button', { name: 'Использовать как реплику центра' }).click();
  await expect(page.getByRole('log', { name: 'Тестовый диалог' }).getByText('Центр', { exact: true })).toBeVisible();
  await noSideScroll(page);
  expect(b.errors).toEqual([]);
});

test('overview shows status cards without horizontal scroll', async ({ page }) => {
  const b = await setup(page);
  await page.goto('/admin/ai-admin');
  await expect(page.getByText('ИИ ничего не пишет')).toBeVisible();
  await expect(page.getByText('Расходы на ИИ сегодня')).toBeVisible();
  await expect(page.getByText('Настройка ИИ-администратора')).toBeVisible(); // knowledge base is empty
  await noSideScroll(page);
  expect(b.errors).toEqual([]);
});

test('other sections render: leads, knowledge, behavior, integrations, analytics', async ({ page }) => {
  const b = await setup(page);
  await page.goto('/admin/ai-admin/leads');
  await expect(page.getByText('Мама Айгерим')).toBeVisible();
  await expect(page.getByText('С сайта')).toHaveCount(0); // only WhatsApp-sourced leads
  await noSideScroll(page);

  await page.goto('/admin/ai-admin/knowledge');
  await expect(page.getByText('База знаний пуста')).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Что видит ИИ' }).getByText('Вт и Чт, 17:00')).toBeVisible();
  await noSideScroll(page);

  await page.goto('/admin/ai-admin/behavior');
  await expect(page.getByRole('button', { name: 'Сохранить' })).toBeDisabled(); // nothing changed yet
  await page.getByLabel('Бюджет в сутки, $').fill('abc');
  await expect(page.getByText(/От 0 до 100 долларов/)).toBeVisible();
  await noSideScroll(page);

  await page.goto('/admin/ai-admin/integrations');
  await page.getByRole('button', { name: 'Проверить подключение' }).click();
  await expect(page.getByRole('list', { name: 'Результаты проверки' }).getByText('Интеграция включена')).toBeVisible();
  // the DeepSeek key is write-only: it is sent once and never shown again
  await page.getByLabel(/API-ключ/).fill('sk-test-secret-key');
  await page.getByRole('button', { name: 'Сохранить' }).last().click();
  await expect.poll(() => b.calls.find((c) => c.path === '/ai/providers/deepseek')?.body).toEqual({ apiKey: 'sk-test-secret-key' });
  await expect(page.getByLabel(/API-ключ/)).toHaveValue('');
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('sk-test-secret-key');
  await noSideScroll(page);

  await page.goto('/admin/ai-admin/analytics');
  await expect(page.getByText('Работа ИИ')).toBeVisible();
  await expect(page.getByText('3,5 мин').or(page.getByText('3.5 мин'))).toBeVisible();
  await noSideScroll(page);
  expect(b.errors).toEqual([]);
});
