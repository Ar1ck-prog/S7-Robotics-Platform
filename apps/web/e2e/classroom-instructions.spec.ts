import { expect, type Page, type Route, test } from '@playwright/test';
import { isUploaded, lessonLinks, splitPages, tabletUrl } from '../src/lib/lessonLinks';

/**
 * Building instructions in «Класс» → «Методика»: the PDF links of the card's «Нұсқаулық» line.
 * The parser is tested directly, the screen with a fully mocked backend (nothing real is read or written).
 * Run:  npx playwright test e2e/classroom-instructions.spec.ts
 */

const LEGO = 'https://assets.education.lego.com/v3/assets/x';
const pdf = (name: string) => `${LEGO}/${name}.pdf`;
const CLOUD = 'https://cloud.mail.ru/public/uMu2/7dkwpiqbW';

const brief = (text: string) => lessonLinks(text).map((x) => [x.instruction ?? 'link', x.title, x.url]);

test.describe('lessonLinks', () => {
  test('one instruction', () => {
    expect(brief(`Нұсқаулық: Alarm Device, 71 бет: ${pdf('alarm')}`)).toEqual([['main', 'Alarm Device, 71 бет', pdf('alarm')]]);
  });

  test('two instructions, a clean caption each', () => {
    expect(brief(`Нұсқаулық: Snail, 8 бет: ${pdf('snail')}, Drive, 18 бет: ${pdf('drive')}. Барлығы 26 бет`)).toEqual([
      ['main', 'Snail, 8 бет', pdf('snail')],
      ['main', 'Drive, 18 бет', pdf('drive')],
    ]);
  });

  test('a choice of three: the lead-in words stay out of the caption', () => {
    const text = `Нұсқаулық: Негіз ретінде біреуін таңдайды: Grab, 30 бет: ${pdf('grab')}, Push, 33 бет: ${pdf('push')}, Lift, 34 бет: ${pdf('lift')}`;
    expect(brief(text).map((x) => x[1])).toEqual(['Grab, 30 бет', 'Push, 33 бет', 'Lift, 34 бет']);
  });

  test('cloud.mail.ru is an instruction too, the official file after «Файл ашылмаса» is a backup', () => {
    const text =
      `Нұсқаулық: Satellite, 19 бет: ${pdf('sat')}, Антенна-локатор, 9 бет: ${CLOUD}. Барлығы 28 бет. ` +
      `Файл ашылмаса, LEGO-ның ресми қосалқы нұсқаулығы: Motion, 17 бет: ${pdf('motion')}, Tilt, 18 бет: ${pdf('tilt')}`;
    expect(brief(text)).toEqual([
      ['main', 'Satellite, 19 бет', pdf('sat')],
      ['main', 'Антенна-локатор, 9 бет', CLOUD],
      ['backup', 'Motion, 17 бет', pdf('motion')],
      ['backup', 'Tilt, 18 бет', pdf('tilt')],
    ]);
  });

  test('instructions come first, PDF outside the instruction line stays out', () => {
    const text = `Құрастыру бейнесі: Fan, сборка (https://youtu.be/abc)\nДайындау: үлгі (${pdf('extra')})\nНұсқаулық: Fan, 11 бет: ${pdf('fan')}`;
    expect(brief(text).map((x) => x[0])).toEqual(['main', 'link']);
    expect(lessonLinks(text)[1].youtube).toBe(true);
  });

  test('an uploaded instruction is recognised by the names used in the CRM', () => {
    const link = (title: string) => ({ url: pdf('x'), title, youtube: false, instruction: 'main' as const });
    expect(isUploaded(link('Snail, 8 бет'), ['Презентация · 1-сабақ. Ұлу-шам', 'Инструкция LEGO · Snail'])).toBe(true);
    expect(isUploaded(link('MILO Arm 1, 14 бет'), ['Инструкция LEGO · MILO Arm 1, қозғалыс датчигі'])).toBe(true);
    expect(isUploaded(link('Cody Tilt Sensor, 6 бет'), ['Инструкция LEGO · Еңкею датчигі бар Cody (кейін)'])).toBe(true);
    expect(isUploaded(link('MILO Arm 1, 14 бет'), ['Инструкция LEGO · MILO', 'Инструкция LEGO · MILO Arm 2, еңкею датчигі'])).toBe(false);
    expect(isUploaded({ url: CLOUD, title: 'Snail', youtube: false }, ['Инструкция LEGO · Snail'])).toBe(false);
    // the names with the number of pages, the spare file and the models that are not from LEGO
    expect(isUploaded(link('Alarm Device, 71 бет'), ['Инструкция LEGO · Alarm Device (71 стр.)'])).toBe(true);
    expect(isUploaded(link('Cody Tilt Sensor, 6 бет'), ['Инструкция LEGO · Еңкею датчигі бар Cody (кейін) (6 стр.)'])).toBe(true);
    expect(isUploaded(link('Motion, 17 бет'), ['Запасная · Motion'])).toBe(true);
    expect(isUploaded(link('Кран (Crane, Ł. Brodowski), 61 бет'), ['Инструкция · Кран (Crane, Ł. Brodowski) (61 стр.)'])).toBe(true);
    expect(isUploaded(link('Мұнаралы кран (Ganz crane), 58 бет'), ['Инструкция · Кран (Crane, Ł. Brodowski) (61 стр.)'])).toBe(false);
  });

  test('the number of pages is split from the name', () => {
    expect(splitPages('Alarm Device, 71 бет')).toEqual({ name: 'Alarm Device', pages: 71 });
    expect(splitPages('MILO Arm 1, 14 бет')).toEqual({ name: 'MILO Arm 1', pages: 14 });
    expect(splitPages('Нұсқаулық')).toEqual({ name: 'Нұсқаулық', pages: null });
  });

  test('only PDF files go through the viewer', () => {
    expect(tabletUrl(pdf('a'))).toBe(`https://docs.google.com/gview?embedded=1&url=${encodeURIComponent(pdf('a'))}`);
    expect(tabletUrl(CLOUD)).toBe(CLOUD);
  });
});

const EQUIPMENT =
  `Нұсқаулық: Satellite, 19 бет: ${pdf('sat')}, Антенна-локатор, 9 бет: ${CLOUD}, Grab, 30 бет: ${pdf('grab')}. Барлығы 58 бет. ` +
  `Файл ашылмаса, LEGO-ның ресми қосалқы нұсқаулығы: Motion, 17 бет: ${pdf('motion')}`;

async function setup(page: Page) {
  const shown: Record<string, unknown>[] = [];
  const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
  const lesson = { id: 'l1', startsAt: at(-10), endsAt: at(80), status: 'planned', programNumber: 9, groupId: 'g1', groupName: 'A1', courseName: 'WeDo', studentsCount: 4 };
  const material = (id: string, title: string) => ({ id, title, kind: 'document', status: 'ready', pages: 19, version: 1, isCurrent: true });
  const user = { id: 'u1', role: 'MENTOR', fullName: 'Тест', phone: '+77010000001', status: 'active', createdAt: at(0), locale: 'ru' };
  const tablet = { id: 't1', name: 'Планшет 1', branchId: null, sortOrder: 1, paired: true, online: true, screen: { type: 'idle', at: at(0), seq: 1 }, hold: { mine: true, by: 'Тест', groupId: 'g1', group: 'A1' } };
  const methodology = {
    state: 'open',
    releaseAt: at(-30),
    lesson: { id: 'm9', number: 9, topic: 'Жерсерік', equipment: EQUIPMENT, goals: null, homework: null, plan: [], quiz: [], materials: [material('p', 'Презентация · 9-сабақ'), material('i', 'Инструкция LEGO · Grab')], skills: [], program: { id: 'pr', name: 'WeDo' } },
  };
  const workspace = {
    lesson: { ...lesson, room: null, cancelReason: null, feedbackSentAt: null, substitution: false, mentorName: 'Тест' },
    group: { id: 'g1', name: 'A1', courseName: 'WeDo', courseColor: '#1E9BE6', branchName: null },
    attendance: { canEdit: true, editableUntil: null, reason: null },
    students: [],
    feedback: { text: '', skillIds: [], media: [], sentAt: null, updatedAt: null, templates: [] },
    skills: [],
    lessonSkillIds: [],
    methodology,
    nav: { prev: null, next: null },
  };
  const GET: Record<string, unknown> = {
    '/me/counters': { chats: 0, tasks: 0, notifications: 0 },
    '/classroom/tablets': [tablet],
    '/classroom/files': [],
    '/classwork/day': { date: at(0).slice(0, 10), lessons: [lesson] },
    '/classwork/week': { lessons: [] },
    '/lessons/l1/methodology': methodology,
    '/lessons/l1/workspace': workspace,
    '/lessons/l1/program': { programId: 'pr', programName: 'WeDo', description: null, current: 9, scheduled: 9, manual: null, canPick: false, lessons: [], students: [] },
    '/mentor/trials': [],
  };
  await page.routeWebSocket(/socket\.io/, (ws) => void ws.close());
  await page.route('**/api/**', (route: Route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api/, '');
    if (path === '/auth/refresh') return route.fulfill({ json: { accessToken: 'test-token', user } });
    if (path === '/classroom/show') {
      shown.push(route.request().postDataJSON() as Record<string, unknown>);
      return route.fulfill({ json: { ok: true, tablets: 1, online: 1 } });
    }
    return path in GET ? route.fulfill({ json: GET[path] }) : route.fulfill({ status: 404, json: { message: `Нет мока для ${path}` } });
  });
  return shown;
}

test('«Класс» shows the instructions, marks the backup and does not repeat an uploaded one', async ({ page }) => {
  const shown = await setup(page);
  await page.goto('/mentor/class');
  await expect(page.getByText('Satellite, 19 бет')).toBeVisible();
  await expect(page.getByText('Антенна-локатор, 9 бет')).toBeVisible();
  await expect(page.getByText('Инструкция по сборке')).toHaveCount(2);
  await expect(page.getByText('Motion, 17 бет')).toBeVisible();
  await expect(page.getByText('Запасная инструкция')).toHaveCount(1);
  // Grab is uploaded: the material stays, the link is gone
  await expect(page.getByText('Инструкция LEGO · Grab')).toHaveCount(1);
  await expect(page.getByText('Grab, 30 бет')).toHaveCount(0);

  await page.locator('div.rounded-xl', { hasText: 'Satellite, 19 бет' }).last().getByRole('button').first().click();
  await expect.poll(() => shown.length).toBe(1);
  expect(shown[0]).toMatchObject({ type: 'link', url: tabletUrl(pdf('sat')), title: 'Satellite, 19 бет', tabletIds: ['t1'] });
});

test('the lesson page shows the instructions as buttons right under the title', async ({ page }) => {
  await setup(page);
  await page.goto('/mentor/lesson/l1');
  const block = page.getByRole('region', { name: 'Инструкция по сборке' });
  await expect(block).toBeVisible();
  // nothing sticks out of a phone screen
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  // a link opens the file itself in a new tab
  const satellite = block.getByRole('link', { name: 'Satellite 19 стр.' });
  await expect(satellite).toHaveAttribute('href', pdf('sat'));
  await expect(satellite).toHaveAttribute('target', '_blank');
  await expect(block.getByRole('link', { name: 'Антенна-локатор 9 стр.' })).toHaveAttribute('href', CLOUD);
  // the spare file stands apart
  await expect(block.getByText('Запасная инструкция')).toBeVisible();
  await expect(block.getByRole('link', { name: 'Motion 17 стр.' })).toBeVisible();
  // an uploaded one is a button that switches the viewer below
  await block.getByRole('button', { name: /^Grab/ }).click();
  await expect(page.getByRole('tab', { name: 'Инструкция LEGO · Grab' })).toHaveAttribute('aria-selected', 'true');
});
