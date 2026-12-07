import { expect, type Page, test } from '@playwright/test';

/** Demo accounts from apps/api/src/database/seed (password Demo123!). Login is limited to 10/min, so each test logs in once. */
const USERS = {
  admin: '+77010000001',
  mentor: '+77020000001',
  parent: '+77030000001',
};

/** Logs in through the form and returns the access token (for preparing data through the API). */
async function login(page: Page, phone: string): Promise<string> {
  await page.goto('/login', { waitUntil: 'networkidle' }); // login options decide whether the code/password tabs exist
  const passwordTab = page.getByRole('tab', { name: 'По паролю' });
  if (await passwordTab.count()) await passwordTab.click();
  await page.locator('#login').fill(phone);
  await page.locator('#password').fill('Demo123!');
  const res = page.waitForResponse((r) => r.url().endsWith('/api/auth/login'));
  await page.locator('#password').press('Enter');
  const { accessToken } = await (await res).json();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  return accessToken;
}

/** Opens a page and checks it rendered its heading without runtime errors. */
async function visit(page: Page, path: string, heading: string | RegExp) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  await expect(page.getByText('Unexpected Application Error')).toHaveCount(0);
  expect(errors, `runtime errors on ${path}`).toEqual([]);
  // the page itself never scrolls sideways (wide tables and the kanban scroll inside their own box)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(1);
}

test('admin: every section opens', async ({ page }) => {
  await login(page, USERS.admin);
  await visit(page, '/admin', 'Дашборд');
  await expect(page.getByText('Начислено').first()).toBeVisible();
  for (const [path, heading] of [
    ['/admin/students', /Ученики/],
    ['/admin/groups', /Группы/],
    ['/admin/schedule', /Расписание/],
    ['/admin/mentors', /Менторы/],
    ['/admin/tasks', /Задачи/],
    ['/admin/methodology', /Методика/],
    ['/admin/finance', 'Финансы'],
    ['/admin/contracts', /Договоры/],
    ['/admin/payroll', /Зарплат/],
    ['/admin/expenses', /Расходы/],
    ['/admin/reports', 'Отчёты'],
    ['/admin/users', /./],
    ['/admin/settings', 'Настройки'],
    ['/admin/audit', 'Журнал аудита'],
  ] as const) {
    await visit(page, path, heading);
  }
  await visit(page, '/admin/leads', 'Заявки');
  for (const col of ['Новые', 'Связались', 'Пробное', 'Договор', 'Отказ']) {
    await expect(page.getByRole('heading', { level: 2, name: col })).toBeVisible();
  }
});

test('admin: a settings change is saved and lands in the audit log', async ({ page }) => {
  await login(page, USERS.admin);
  await visit(page, '/admin/settings', 'Настройки');
  const name = page.getByLabel('Название центра');
  const original = await name.inputValue();
  const changed = `${original} ✓`;

  await name.fill(changed);
  await expect(page.getByText('Изменено: 1')).toBeVisible();
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.getByText('Настройка сохранена')).toBeVisible();
  await expect(page.getByText('Изменено:')).toHaveCount(0);

  await visit(page, '/admin/audit', 'Журнал аудита');
  await page.getByLabel('Объект').selectOption('settings');
  const row = page.getByRole('link', { name: 'Название центра' }).first();
  await expect(row).toBeVisible();

  // put it back
  await page.goto('/admin/settings');
  await page.getByLabel('Название центра').fill(original);
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.getByText('Настройка сохранена')).toBeVisible();
});

test('mentor: today, schedule, pay and a student card', async ({ page }) => {
  const token = await login(page, USERS.mentor);
  await expect(page).toHaveURL(/\/mentor/);
  await visit(page, '/mentor/schedule', /расписание/i);
  await visit(page, '/mentor/pay', /зарплата/i);

  // a student of this mentor, found through the mentor's own lessons
  const auth = { Authorization: `Bearer ${token}` };
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Almaty' });
  const from = day(-30);
  const to = day(14);
  const lessons: { id: string }[] = await (await page.request.get(`/api/lessons?from=${from}&to=${to}`, { headers: auth })).json();
  expect(lessons.length).toBeGreaterThan(0);
  const ws = await (await page.request.get(`/api/lessons/${lessons[0].id}/workspace`, { headers: auth })).json();
  const student = ws.students[0] as { id: string; fullName: string };
  await visit(page, `/mentor/students/${student.id}`, new RegExp(student.fullName));
  await expect(page.getByRole('tab', { name: 'Занятия и фидбэк' })).toBeVisible();
  await page.getByRole('tab', { name: 'Прогресс' }).click();
  await expect(page.getByText('Посещаемость').first()).toBeVisible();

  // money of the centre is not for mentors
  await page.goto('/admin/finance');
  await expect(page).not.toHaveURL(/\/admin\/finance/);
});

test('parent: child, schedule and payments', async ({ page }) => {
  await login(page, USERS.parent);
  await expect(page).toHaveURL(/\/parent/);
  await visit(page, '/parent/payments', /Оплат/);
  await visit(page, '/parent/schedule', /Расписание/);
});
