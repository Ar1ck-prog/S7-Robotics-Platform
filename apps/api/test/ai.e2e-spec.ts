import { z } from 'zod';
import { AiEngine, AiPrompt } from '../src/ai/ai.engine';
import { localDate, localTime } from '../src/common/time';
import { buildCenter } from './fixtures';
import { createTestApp, TestCtx } from './helpers';

/** Records what would be sent to the model and answers with canned text. */
class FakeAi extends AiEngine {
  available = true;
  calls: AiPrompt[] = [];
  async text(p: AiPrompt) {
    this.calls.push(p);
    return 'Сегодня ребята собрали вентилятор и разобрались, как работает мотор.';
  }
  async json<T>(p: AiPrompt, schema: z.ZodType<T>) {
    this.calls.push(p);
    return schema.parse({
      headline: 'Два долга и одна новая заявка',
      items: [{ tone: 'danger', title: 'Долги', text: 'Позвоните двум семьям.', link: '/admin/finance' }],
    });
  }
  get last() {
    return this.calls[this.calls.length - 1];
  }
}

describe('AI assistant (e2e, fake model)', () => {
  let ctx: TestCtx;
  let c: Awaited<ReturnType<typeof buildCenter>>;
  const ai = new FakeAi();
  let lessonId: string;

  beforeAll(async () => {
    ctx = await createTestApp((b) => b.overrideProvider(AiEngine).useValue(ai));
    c = await buildCenter(ctx);
    const d = new Date(Date.now() - 20 * 60_000);
    d.setUTCMinutes(Math.floor(d.getUTCMinutes() / 5) * 5, 0, 0);
    lessonId = (
      await ctx
        .http()
        .post('/api/lessons')
        .set(c.admin.auth)
        .send({ groupId: c.groupA.id, date: localDate(d), startTime: localTime(d), durationMin: 90 })
        .expect(201)
    ).body.id;
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('status: on for staff, closed to parents', async () => {
    const r = await ctx.http().get('/api/ai/status').set(c.mentorA.auth).expect(200);
    expect(r.body).toEqual({ enabled: true, configured: true });
    const parent = (
      await ctx
        .http()
        .post(`/api/auth/invite/${c.inviteA.url.split('/invite/')[1]}/accept`)
        .send({ password: 'Parent123!', consent: true })
    ).body.accessToken;
    await ctx
      .http()
      .get('/api/ai/status')
      .set({ Authorization: `Bearer ${parent}` })
      .expect(403);
  });

  it('report draft: mentor of the group only; the child is named by first name, no surname', async () => {
    const r = await ctx
      .http()
      .post(`/api/ai/lessons/${lessonId}/feedback-draft`)
      .set(c.mentorA.auth)
      .send({ notes: 'собрали вентилятор, Алихан сам запрограммировал скорость', studentId: c.studentA.id })
      .expect(201);
    expect(r.body.text).toContain('вентилятор');
    expect(ai.last.prompt).toContain('Алихан');
    expect(ai.last.prompt).not.toContain('Жумабаев');
    expect(ai.last.prompt).toContain('LEGO A');

    await ctx.http().post(`/api/ai/lessons/${lessonId}/feedback-draft`).set(c.mentorB.auth).send({ notes: 'собрали вентилятор' }).expect(403);
    await ctx.http().post(`/api/ai/lessons/${lessonId}/feedback-draft`).set(c.mentorA.auth).send({ notes: '' }).expect(400);
    // a child from another group
    await ctx.http().post(`/api/ai/lessons/${lessonId}/feedback-draft`).set(c.mentorA.auth).send({ notes: 'молодец', studentId: c.studentB.id }).expect(403);
  });

  it('lead reply: admin only, picks the goal from the funnel, sends no phone or surname', async () => {
    const lead = (
      await ctx
        .http()
        .post('/api/leads')
        .set(c.admin.auth)
        .send({ name: 'Сауле Нурланова', phone: '+77011234567', childName: 'Тимур Нурланов', childAge: 9, source: 'Instagram', comment: 'удобно по субботам' })
        .expect(201)
    ).body;
    const r = await ctx.http().post(`/api/ai/leads/${lead.id}/reply`).set(c.admin.auth).send({}).expect(201);
    expect(r.body.goal).toBe('first_contact');
    expect(ai.last.prompt).toContain('Сауле');
    expect(ai.last.prompt).toContain('Тимур, 9 лет');
    expect(ai.last.prompt).toContain('по субботам');
    expect(ai.last.prompt).not.toMatch(/Нурланов|1234567/);
    await ctx.http().post(`/api/ai/leads/${lead.id}/reply`).set(c.mentorA.auth).send({}).expect(403);
  });

  it('briefing: numbers only, cached; admins can switch the assistant off', async () => {
    const r = await ctx.http().get('/api/ai/briefing').set(c.admin.auth).expect(200);
    expect(r.body.headline).toBeTruthy();
    expect(r.body.items[0].link).toBe('/admin/finance');
    expect(ai.last.prompt).toMatch(/Занятий сегодня: \d+/);
    expect(ai.last.prompt).not.toContain('Алихан');
    const calls = ai.calls.length;
    await ctx.http().get('/api/ai/briefing').set(c.admin.auth).expect(200);
    expect(ai.calls.length).toBe(calls);
    await ctx.http().get('/api/ai/briefing').set(c.mentorA.auth).expect(403);

    // written in the admin's interface language, cached separately per language
    await ctx.http().get('/api/ai/briefing').query({ lang: 'kk' }).set(c.admin.auth).expect(200);
    expect(ai.last.system).toMatch(/казахский/);
    expect(ai.calls.length).toBe(calls + 1);
    await ctx.http().get('/api/ai/briefing').query({ lang: 'de' }).set(c.admin.auth).expect(400);

    await ctx.http().patch('/api/settings').set(c.admin.auth).send({ 'ai.enabled': false }).expect(200);
    expect((await ctx.http().get('/api/ai/status').set(c.admin.auth).expect(200)).body).toEqual({ enabled: false, configured: true });
    await ctx.http().post(`/api/ai/lessons/${lessonId}/feedback-draft`).set(c.mentorA.auth).send({ notes: 'собрали вентилятор' }).expect(503);
    await ctx.http().patch('/api/settings').set(c.admin.auth).send({ 'ai.enabled': true }).expect(200);
  });
});
