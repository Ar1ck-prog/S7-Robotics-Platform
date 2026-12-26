import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/** S7 for Windows tablets (apps/tablet-windows): its script and the page together, with a stand-in for the C# side. */
const cs = readFileSync(new URL('../../tablet-windows/src/S7.cs', import.meta.url), 'utf8');
const shim = /const string Shim =\s*@"([\s\S]*?)";\r?\n/.exec(cs)![1].replace(/""/g, '"');

type Screen = { type: string; seq: number; at: string } & Record<string, unknown>;
const at = (n: number) => `2026-12-26T10:00:0${n}.000Z`;

/** The server's side of socket.io, so that commands of the mentor can be sent. */
async function open(page: Page, screen: Screen) {
  let send: (event: string, data: unknown) => void = () => {};
  await page.routeWebSocket(/socket\.io/, (ws) => {
    ws.onMessage((m) => {
      if (String(m).startsWith('40')) ws.send('40/classroom,{"sid":"x"}');
    });
    send = (event, data) => ws.send(`42/classroom,${JSON.stringify([event, data])}`);
    ws.send('0{"sid":"x","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}');
  });
  await page.route('**/api/classroom/device/me', (r) => r.fulfill({ json: { id: '1', name: 'Dell 1', screen } }));
  await page.addInitScript(() => {
    localStorage.setItem('s7.tablet', 'test-token');
    const calls: string[] = [];
    const w = window as unknown as Record<string, unknown>;
    w.calls = calls;
    const s7 = {
      OpenApp: (p: string) => (calls.push('open ' + p), true),
      Event: (n: string, j: string) => void calls.push(`${n} ${j}`),
      Battery: () => '{"level":55,"charging":false}',
      Installed: () => 'wedo spike ev3',
      Version: () => '1.0',
    };
    const chrome = (w.chrome ??= {}) as Record<string, unknown>;
    chrome.webview = { hostObjects: { sync: { s7 } } };
  });
  await page.addInitScript(shim);
  await page.goto('/tablet/index.html');
  await expect(page.locator('#barState')).toHaveText(/байланыста|на связи/);
  return { send: (e: string, d: unknown) => send(e, d) };
}
const calls = (page: Page) => page.evaluate(() => (window as unknown as { calls: string[] }).calls.splice(0));

test('the mentor opens WeDo, SPIKE and EV3 from the CRM, then a slide brings S7 back', async ({ page }) => {
  const { send } = await open(page, { type: 'idle', seq: 1, at: at(1) });
  await expect(page.locator('#batt')).toHaveText('55%');
  expect(await calls(page)).toEqual(['screen {"type":"idle"}']);
  let seq = 2;
  for (const [app, pkg] of [['wedo', 'com.lego.education.wedo'], ['spike', 'com.lego.education.spikenext'], ['ev3', 'com.lego.education.ev3classroom']]) {
    send('screen', { type: 'app', app, title: app, seq, at: at(seq) });
    await expect.poll(() => calls(page)).toEqual([`screen {"type":"app","app":"${app}"}`, `open ${pkg}`]);
    // the same command again after a reconnect must not open the app once more
    send('screen', { type: 'app', app, title: app, seq, at: at(seq) });
    seq++;
  }
  send('screen', { type: 'message', text: 'Смотрим на ментора', seq, at: at(seq) });
  await expect.poll(() => calls(page)).toEqual(['screen {"type":"message"}']);
  await expect(page.locator('#msgText')).toHaveText('Смотрим на ментора');
});

test('links, sound, sleep and «find the tablet» reach the program', async ({ page }) => {
  const { send } = await open(page, { type: 'idle', seq: 1, at: at(1) });
  await calls(page);
  send('screen', { type: 'link', url: 'https://example.com/a', title: 'Сайт', seq: 2, at: at(2) });
  await expect.poll(() => calls(page)).toEqual(['screen {"type":"link","url":"https://example.com/a"}']);
  send('screen', { type: 'link', url: 'https://youtu.be/dQw4w9WgXcQ', title: 'Видео', seq: 3, at: at(3) });
  await expect.poll(() => calls(page)).toEqual(['screen {"type":"link"}']); // the page plays it itself
  send('command', { command: 'volume', value: 40 });
  await expect.poll(() => calls(page)).toEqual(['command {"command":"volume","value":40}']);
  send('command', { command: 'sleep', value: null });
  await expect(page.locator('#sleep')).toBeVisible();
  send('command', { command: 'wake', value: null });
  await expect(page.locator('#sleep')).toBeHidden();
  await calls(page);
  send('command', { command: 'find', value: null });
  await expect(page.locator('#found')).toBeVisible();
  await page.locator('#found').click();
  expect(await calls(page)).toEqual(['command {"command":"find","value":null}', 'found {}']);
});

test('five quick taps in the corner open the mentor’s panel, ordinary taps do not', async ({ page }) => {
  await open(page, { type: 'idle', seq: 1, at: at(1) });
  await calls(page);
  for (let i = 0; i < 4; i++) await page.mouse.click(20, 20);
  await page.mouse.click(400, 300);
  await page.mouse.click(20, 20);
  expect(await calls(page)).toEqual([]);
  for (let i = 0; i < 4; i++) await page.mouse.click(20, 20);
  expect(await calls(page)).toEqual(['panel ']);
});
