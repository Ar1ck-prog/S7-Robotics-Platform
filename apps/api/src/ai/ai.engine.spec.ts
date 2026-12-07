import { AiRefusalError, AnthropicAiEngine } from './ai.engine';
import { BriefingSchema, firstName } from './ai.service';

/** A fake Messages API: remembers the request, answers with the given content. */
function fakeApi(content: unknown[], stop_reason = 'end_turn') {
  const sent: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
    const msg = {
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: 'claude-opus-5-5',
      content,
      stop_reason,
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 5 },
    };
    return new Response(JSON.stringify(msg), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { sent, engine: new AnthropicAiEngine('test-key', 'claude-opus-5-5', { fetch: fetch as typeof globalThis.fetch, maxRetries: 0 }) };
}

describe('AnthropicAiEngine', () => {
  it('text: low effort, server-side fallback on refusals, returns the text', async () => {
    const { sent, engine } = fakeApi([{ type: 'text', text: '  Отличный урок!  ' }]);
    const out = await engine.text({ system: 'sys', prompt: 'заметки' });
    expect(out).toBe('Отличный урок!');
    const req = sent[0];
    expect(req.url).toContain('/v1/messages');
    expect(req.headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');
    expect(req.body).toMatchObject({ model: 'claude-opus-5-5', fallbacks: 'default', system: 'sys', output_config: { effort: 'low' } });
    expect(req.body.thinking).toBeUndefined();
    expect(req.body.temperature).toBeUndefined();
  });

  it('json: sends the schema and parses the answer', async () => {
    const answer = { headline: 'Всё спокойно', items: [{ tone: 'success', title: 'Оплаты', text: 'Все оплатили.', link: null }] };
    const { sent, engine } = fakeApi([{ type: 'text', text: JSON.stringify(answer) }]);
    const out = await engine.json({ system: 's', prompt: 'p' }, BriefingSchema);
    expect(out).toEqual(answer);
    const format = (sent[0].body.output_config as { format: { type: string; schema: { properties: object } } }).format;
    expect(format.type).toBe('json_schema');
    expect(Object.keys(format.schema.properties)).toEqual(['headline', 'items']);
  });

  it('a refusal becomes a typed error, not empty text', async () => {
    const { engine } = fakeApi([], 'refusal');
    await expect(engine.text({ system: 's', prompt: 'p' })).rejects.toBeInstanceOf(AiRefusalError);
  });
});

describe('firstName', () => {
  it('keeps only the first word', () => {
    expect(firstName('Алихан Жумабаев')).toBe('Алихан');
    expect(firstName('  Дана  ')).toBe('Дана');
    expect(firstName(null)).toBe('');
  });
});
