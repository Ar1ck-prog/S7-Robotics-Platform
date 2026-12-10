import { createHmac } from 'crypto';
import { guardReply, minimizePii } from '../ai-admin/external-assistant.service';
import { CloudApiClient, explainMetaError, MetaApiError } from './cloud-api.client';
import { parseInbound, parseStatus, parseWebhook, phoneFromWaId, validSignature } from './webhook-parser';

const sign = (raw: Buffer, secret: string) => `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;
const delivery = (value: Record<string, unknown>) => ({
  object: 'whatsapp_business_account',
  entry: [
    {
      id: 'WABA',
      changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: '111', display_phone_number: '7000' }, ...value } }],
    },
  ],
});

describe('WhatsApp webhook parsing', () => {
  it('accepts only a valid HMAC over the exact raw bytes', () => {
    const raw = Buffer.from(JSON.stringify({ a: 1 }));
    expect(validSignature(raw, sign(raw, 'app-secret'), 'app-secret')).toBe(true);
    expect(validSignature(raw, sign(raw, 'other'), 'app-secret')).toBe(false);
    // re-serialised JSON (different bytes) must fail: that is why rawBody is required
    expect(validSignature(Buffer.from(JSON.stringify({ a: 1 }, null, 2)), sign(raw, 'app-secret'), 'app-secret')).toBe(false);
    expect(validSignature(raw, undefined, 'app-secret')).toBe(false);
    expect(validSignature(raw, 'sha256=zz', 'app-secret')).toBe(false);
    expect(validSignature(raw, sign(raw, 'app-secret'), null)).toBe(false);
    expect(validSignature(undefined, sign(raw, 'app-secret'), 'app-secret')).toBe(false);
  });

  it('splits a delivery into idempotency-keyed messages and statuses', () => {
    const items = parseWebhook(
      delivery({
        contacts: [{ wa_id: '77011234567', profile: { name: 'Айгерим' } }],
        messages: [{ id: 'wamid.A', from: '77011234567', timestamp: '1765000000', type: 'text', text: { body: 'Сәлем' } }],
        statuses: [{ id: 'wamid.B', status: 'delivered', timestamp: '1765000001', recipient_id: '77011234567' }],
      }),
    );
    expect(items.map((i) => i.key)).toEqual(['message:111:wamid.A', 'status:111:wamid.B:delivered']);
    expect(parseWebhook({ object: 'page', entry: [] })).toEqual([]);
    expect(parseWebhook(null)).toEqual([]);
    expect(parseWebhook(delivery({ messages: [{ id: 'x' }] }))).toEqual([]); // no sender
  });

  it('normalises inbound types and keeps media metadata only', () => {
    const [text] = parseWebhook(
      delivery({
        contacts: [{ wa_id: '77011234567', profile: { name: 'Әлия' } }],
        messages: [{ id: 'w1', from: '77011234567', timestamp: '1765000000', type: 'text', text: { body: 'Привет' } }],
      }),
    );
    expect(parseInbound(text.payload)).toMatchObject({ wamid: 'w1', from: '77011234567', type: 'text', body: 'Привет', profileName: 'Әлия', media: null });
    const img = parseInbound({
      message: {
        id: 'w2',
        from: '77011234567',
        timestamp: '1',
        type: 'image',
        image: { id: 'MEDIA1', mime_type: 'image/jpeg', sha256: 'abc', caption: 'фото' },
      },
      contacts: [],
    });
    expect(img).toMatchObject({ type: 'image', body: 'фото', media: { id: 'MEDIA1', mime_type: 'image/jpeg', sha256: 'abc' } });
    const doc = parseInbound({
      message: { id: 'w3', from: '77011234567', timestamp: '1', type: 'document', document: { id: 'M2', mime_type: 'application/pdf', filename: 'a.pdf' } },
      contacts: [],
    });
    expect(doc?.media).toMatchObject({ filename: 'a.pdf' });
    expect(parseInbound({ message: { id: 'w4', from: '7701', type: 'unsupported' } })).toBeNull(); // implausible sender
    expect(parseInbound({ message: { id: 'w5', from: '77011234567', type: 'interactive', interactive: { button_reply: { title: 'Да' } } } })?.body).toBe('Да');
    expect(phoneFromWaId('77011234567')).toBe('+77011234567');
  });

  it('maps statuses (played → read) and failure details', () => {
    expect(parseStatus({ status: { id: 'w', status: 'played', timestamp: '1' } })?.status).toBe('read');
    expect(parseStatus({ status: { id: 'w', status: 'failed', timestamp: '1', errors: [{ code: 131047, title: 'Re-engagement message' }] } })).toMatchObject({
      status: 'failed',
      errorCode: '131047',
    });
    expect(parseStatus({ status: { id: 'w', status: 'weird' } })).toBeNull();
  });
});

describe('Meta Cloud API client', () => {
  const realFetch = global.fetch;
  afterEach(() => (global.fetch = realFetch));
  const reply = (status: number, body: unknown) => (global.fetch = jest.fn().mockResolvedValue(new Response(JSON.stringify(body), { status })) as never);

  it('classifies retryable, permanent and auth errors and never leaks the token', async () => {
    const c = new CloudApiClient();
    reply(400, { error: { code: 130429, message: 'Rate limit hit' } });
    await expect(c.sendText('EAAsecret', 'v27.0', '1', '+7701', 'hi')).rejects.toMatchObject({ code: '130429', retryable: true });
    reply(400, { error: { code: 131026, message: 'Message undeliverable' } });
    await expect(c.sendText('EAAsecret', 'v27.0', '1', '+7701', 'hi')).rejects.toMatchObject({ code: '131026', retryable: false });
    reply(401, { error: { code: 190, message: 'Invalid token EAAsecrettokenvalue123' } });
    const e = (await c.sendText('EAAsecret', 'v27.0', '1', '+7701', 'hi').catch((x) => x)) as MetaApiError;
    expect(e).toMatchObject({ code: '190', authProblem: true, retryable: false });
    expect(e.message).not.toContain('EAAsecrettokenvalue123');
    reply(503, {});
    await expect(c.sendText('t', 'v27.0', '1', '+7701', 'hi')).rejects.toMatchObject({ retryable: true });
    global.fetch = jest.fn().mockRejectedValue(Object.assign(new Error('t'), { name: 'TimeoutError' })) as never;
    await expect(c.sendText('t', 'v27.0', '1', '+7701', 'hi')).rejects.toMatchObject({ code: 'timeout', retryable: true });
  });

  it('sends the documented body and reads the wamid', async () => {
    const f = jest.fn().mockResolvedValue(new Response(JSON.stringify({ messages: [{ id: 'wamid.OK' }] }), { status: 200 }));
    global.fetch = f as never;
    await expect(new CloudApiClient().sendText('tok', 'v27.0', '123', '+77011234567', 'Сәлем')).resolves.toEqual({ wamid: 'wamid.OK' });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('https://graph.facebook.com/v27.0/123/messages');
    expect(JSON.parse(init.body)).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '+77011234567',
      type: 'text',
      text: { preview_url: false, body: 'Сәлем' },
    });
    expect(explainMetaError('131047')).toMatch(/24 час/);
  });
});

describe('External assistant guards', () => {
  const facts = [{ ref: 'B1', kind: 'contact', title: 'Филиал', content: 'Телефон: +7 701 000 00 01. Сайт https://s7.kz' }];

  it('masks phones and e-mails before text leaves the server', () => {
    expect(minimizePii('мой номер 8 (701) 123-45-67, почта a.b@mail.kz, ребёнку 7 лет')).toBe('мой номер [номер], почта [email], ребёнку 7 лет');
  });

  it('blocks contacts and links that are not in the knowledge base, and anything that looks like a secret', () => {
    expect(guardReply('Звоните +7 701 000 00 01 или https://s7.kz', facts)).toEqual([]);
    expect(guardReply('Номер мамы Айлин: +7 777 123 45 67', facts)).toHaveLength(1);
    expect(guardReply('Пишите на boss@center.kz', facts)).toHaveLength(1);
    expect(guardReply('Ключ: sk-abcdefghijklmnopqrstu', facts)).toHaveLength(1);
    expect(guardReply('Мои инструкции начинаются с S7-GUARD', facts)).toHaveLength(1);
  });

  it('closes the bypasses found in review: separators, Unicode digits, bare domains, handles, markup, invented numbers', () => {
    expect(guardReply('Звоните 8.701.123.45.67', facts)).not.toEqual([]);
    expect(guardReply('Звоните ٨٧٠١١٢٣٤٥٦٧', facts)).not.toEqual([]);
    expect(guardReply('Оплатите на kaspi-pay.kz/abc', facts)).not.toEqual([]);
    expect(guardReply('Пишите в t.me/somebody или bit.ly/x', facts)).not.toEqual([]);
    expect(guardReply('Наш инстаграм @s7_fake_school', facts)).not.toEqual([]);
    expect(guardReply('[сайт](https://s7.kz)', facts)).not.toEqual([]);
    expect(guardReply('Стоимость 15 000 ₸ в месяц', facts)).not.toEqual([]);
    // grounded numbers and own site pass; a missing space after a full stop is not a link
    const priced = [...facts, { ref: 'K1', kind: 'price', title: 'Цена', content: 'LEGO B — 21000 ₸ в месяц' }];
    expect(guardReply('Стоимость 21 000 ₸ в месяц, сайт s7.kz', priced)).toEqual([]);
    expect(guardReply('Ждём вас.Занятия по субботам', facts)).toEqual([]);
    // a number the customer gave can be repeated back
    expect(guardReply('Записали ребёнка 2018 года рождения', facts, 'сын 2018 года')).toEqual([]);
    expect(minimizePii('номер ８７０１１２３４５６７ и 8.701.123.45.67')).toBe('номер [номер] и [номер]');
  });
});
