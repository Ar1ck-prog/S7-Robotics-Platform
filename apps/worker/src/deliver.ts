import { env } from './env';
import { db } from './infra';

/** Minutes since midnight in Asia/Almaty. */
function almatyMinutes(d = new Date()) {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Almaty', hour: '2-digit', minute: '2-digit', hour12: false })
    .format(d)
    .split(':')
    .map(Number);
  return (h % 24) * 60 + m;
}
const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

async function setting<T>(key: string, fallback: T): Promise<T> {
  const r = await db.query(`SELECT value FROM settings WHERE key = $1`, [key]).catch(() => ({ rows: [] as { value: T }[] }));
  return (r.rows[0]?.value as T) ?? fallback;
}

/** Milliseconds until quiet hours end, or 0 if now is not quiet. */
export async function quietDelayMs(now = new Date()) {
  const from = toMin(await setting('notifications.quietFrom', '22:00'));
  const to = toMin(await setting('notifications.quietTo', '08:00'));
  const cur = almatyMinutes(now);
  const quiet = from > to ? cur >= from || cur < to : cur >= from && cur < to;
  if (!quiet) return 0;
  const wait = (to - cur + 1440) % 1440;
  return wait * 60_000;
}

async function sendTelegram(chatId: string, text: string) {
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
  });
  if (!res.ok) throw new Error(`telegram ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

/**
 * Delivers one notification to an external channel. Channel choice:
 *  Telegram (user linked a chat) → otherwise the in-app notification is enough.
 * Returns a delay (ms) when it must be retried after quiet hours.
 */
export async function deliver(notificationId: string): Promise<{ delayed?: number; channel?: string }> {
  const { rows } = await db.query(
    `SELECT n.id, n.title, n.body, n.link, n.delivered_at, n.read_at, u.* FROM notifications n JOIN users u ON u.id = n.user_id WHERE n.id = $1`,
    [notificationId],
  );
  const n = rows[0];
  if (!n || n.delivered_at || n.read_at) return {};
  const delay = await quietDelayMs();
  if (delay > 0) return { delayed: delay };
  const text = `${n.title}${n.body ? `\n${n.body}` : ''}${n.link ? `\n${env.APP_URL.replace(/\/$/, '')}${n.link}` : ''}`;
  let channel = 'in-app';
  if (env.TELEGRAM_BOT_TOKEN && n.telegram_chat_id) {
    await sendTelegram(String(n.telegram_chat_id), text);
    channel = 'telegram';
  }
  await db.query(`UPDATE notifications SET delivered_at = now() WHERE id = $1`, [notificationId]);
  return { channel };
}
