import { createHmac, timingSafeEqual } from 'crypto';

/** One idempotent unit of work from a Meta webhook delivery. */
export interface WebhookItem {
  /** unique per Meta event: `message:<phone_number_id>:<wamid>` / `status:<phone_number_id>:<wamid>:<status>` */
  key: string;
  type: 'message' | 'status';
  phoneNumberId: string;
  payload: Record<string, unknown>;
}

/** Constant-time check of `X-Hub-Signature-256: sha256=<hex>` over the exact bytes Meta sent. */
export function validSignature(raw: Buffer | undefined, header: string | undefined, appSecret: string | null): boolean {
  if (!raw || !appSecret || !header || !/^sha256=[0-9a-f]{64}$/i.test(header)) return false;
  const expected = Buffer.from(createHmac('sha256', appSecret).update(raw).digest('hex'), 'hex');
  const received = Buffer.from(header.slice(7), 'hex');
  return expected.length === received.length && timingSafeEqual(expected, received);
}

const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {});
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const id = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 160 ? v : null);

/** Splits a `whatsapp_business_account` delivery into messages and statuses. Unknown shapes are ignored, never thrown. */
export function parseWebhook(body: unknown): WebhookItem[] {
  const b = obj(body);
  if (b.object !== undefined && b.object !== 'whatsapp_business_account') return [];
  const out: WebhookItem[] = [];
  for (const entry of arr(b.entry)) {
    for (const change of arr(obj(entry).changes)) {
      const c = obj(change);
      if (c.field !== undefined && c.field !== 'messages') continue;
      const value = obj(c.value);
      const phoneNumberId = id(obj(value.metadata).phone_number_id);
      if (!phoneNumberId) continue;
      const contacts = arr(value.contacts).map((x) => ({ wa_id: id(obj(x).wa_id), name: String(obj(obj(x).profile).name ?? '').slice(0, 160) || null }));
      for (const m of arr(value.messages)) {
        const msgId = id(obj(m).id);
        if (!msgId || !id(obj(m).from)) continue;
        out.push({ key: `message:${phoneNumberId}:${msgId}`, type: 'message', phoneNumberId, payload: { message: m, contacts } });
      }
      for (const s of arr(value.statuses)) {
        const msgId = id(obj(s).id);
        const status = typeof obj(s).status === 'string' ? obj(s).status : null;
        if (!msgId || !status) continue;
        out.push({ key: `status:${phoneNumberId}:${msgId}:${status}`.slice(0, 220), type: 'status', phoneNumberId, payload: { status: s } });
      }
    }
  }
  return out;
}

export interface ParsedInbound {
  wamid: string;
  from: string;
  timestamp: Date;
  type: string;
  body: string | null;
  media: Record<string, unknown> | null;
  profileName: string | null;
}

const MEDIA_TYPES = ['image', 'audio', 'video', 'document', 'sticker'];

/** Normalises one inbound message. Media keeps metadata only; bytes are never fetched here. */
export function parseInbound(payload: Record<string, unknown>): ParsedInbound | null {
  const m = obj(payload.message);
  const wamid = id(m.id);
  const from = typeof m.from === 'string' && /^\d{6,20}$/.test(m.from) ? m.from : null;
  if (!wamid || !from) return null;
  const type = typeof m.type === 'string' ? m.type.slice(0, 24) : 'unsupported';
  const ts = Number(m.timestamp);
  const contact = arr(payload.contacts).find((c) => obj(c).wa_id === from) ?? arr(payload.contacts)[0];
  let body: string | null = null;
  let media: Record<string, unknown> | null = null;
  if (type === 'text') body = String(obj(m.text).body ?? '');
  else if (MEDIA_TYPES.includes(type)) {
    const x = obj(m[type]);
    media = {
      id: x.id ?? null,
      mime_type: x.mime_type ?? null,
      sha256: x.sha256 ?? null,
      filename: x.filename ?? null,
      caption: x.caption ?? null,
      animated: x.animated ?? undefined,
    };
    body = typeof x.caption === 'string' ? x.caption : null;
  } else if (type === 'location') {
    const l = obj(m.location);
    media = { latitude: l.latitude ?? null, longitude: l.longitude ?? null, name: l.name ?? null, address: l.address ?? null };
    body = [l.name, l.address].filter((v) => typeof v === 'string').join(', ') || null;
  } else if (type === 'interactive') {
    const i = obj(m.interactive);
    body = String(obj(i.button_reply).title ?? obj(i.list_reply).title ?? '') || null;
  } else if (type === 'button') body = String(obj(m.button).text ?? '') || null;
  else if (type === 'reaction') body = String(obj(m.reaction).emoji ?? '') || null;
  else if (type === 'contacts') body = `[контакт: ${arr(m.contacts).length}]`;
  return {
    wamid,
    from,
    timestamp: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000) : new Date(),
    type,
    body: body ? body.slice(0, 4096) : null,
    media,
    profileName: contact ? (obj(contact).name ?? null) : null,
  };
}

/** +7XXXXXXXXXX for Kazakhstan numbers, otherwise +<digits>. */
export function phoneFromWaId(waId: string) {
  return `+${waId.replace(/\D/g, '')}`.slice(0, 20);
}

export interface ParsedStatus {
  wamid: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  timestamp: Date;
  errorCode: string | null;
  errorMessage: string | null;
}

export function parseStatus(payload: Record<string, unknown>): ParsedStatus | null {
  const s = obj(payload.status);
  const wamid = id(s.id);
  const raw = s.status === 'played' ? 'read' : s.status;
  if (!wamid || !['sent', 'delivered', 'read', 'failed'].includes(raw)) return null;
  const err = obj(arr(s.errors)[0]);
  const ts = Number(s.timestamp);
  return {
    wamid,
    status: raw,
    timestamp: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000) : new Date(),
    errorCode: err.code !== undefined ? String(err.code).slice(0, 40) : null,
    errorMessage: err.title || err.message ? String(err.message ?? err.title).slice(0, 300) : null,
  };
}
