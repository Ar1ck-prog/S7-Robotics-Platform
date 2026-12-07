import { expect, type Page, test } from '@playwright/test';

/** Demo accounts from apps/api/src/database/seed (password Demo123!). */
const USERS = {
  admin: '+77010000001',
  mentor: '+77020000001',
  parent: '+77030000001',
};

async function login(page: Page, phone: string) {
  await page.goto('/login', { waitUntil: 'networkidle' }); // login options decide whether the code/password tabs exist
  const passwordTab = page.getByRole('tab', { name: 'По паролю' });
  if (await passwordTab.count()) await passwordTab.click();
  await page.locator('#login').fill(phone);
  await page.locator('#password').fill('Demo123!');
  await page.locator('#password').press('Enter');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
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
    ['/admin/leads', 'Заявки'],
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
    ['/admin/settings', /Настройки/],
  ] as const) {
    await visit(page, path, heading);
  }
});

test('admin: leads board shows the funnel', async ({ page }) => {
  await login(page, USERS.admin);
  await visit(page, '/admin/leads', 'Заявки');
  for (const col of ['Новые', 'Связались', 'Пробное', 'Договор', 'Отказ']) {
    await expect(page.getByRole('heading', { level: 2, name: col })).toBeVisible();
  }
});

test('mentor: today, schedule and pay', async ({ page }) => {
  await login(page, USERS.mentor);
  await expect(page).toHaveURL(/\/mentor/);
  await visit(page, '/mentor/schedule', /расписание/i);
  await visit(page, '/mentor/pay', /зарплата/i);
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
