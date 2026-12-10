import { z } from 'zod';
import { demoJson } from '../src/ai/ai.demo';
import { AgentRequest, AgentResult, AiEngine, AiPrompt } from '../src/ai/ai.engine';
import { localDate, localTime } from '../src/common/time';
import { acceptInvite, buildCenter } from './fixtures';
import { createTestApp, TestCtx } from './helpers';

/** Answers structured requests with the demo shapes and, as the assistant, calls every tool it is given. */
class FakeAi extends AiEngine {
  available = true;
  calls: AiPrompt[] = [];
  toolOutput = '';
  toolNames: string[] = [];
  async text() {
    return 'текст';
  }
  async json<T>(p: AiPrompt, schema: z.ZodType<T>) {
    this.calls.push(p);
    const base = demoJson(p.task!, p.prompt) as Record<string, unknown>;
    if (p.task === 'contract') base.body = `${base.body as string}\nИИН: {{student.iin}}`;
    return schema.parse(base);
  }
  async agent(r: AgentRequest): Promise<AgentResult> {
    const out: string[] = [];
    for (const t of r.tools) {
      const input = {};
      out.push(`## ${t.name}\n${await t.run(t.input.parse(input))}`);
    }
    this.toolOutput = out.join('\n');
    this.toolNames = r.tools.map((t) => t.name);
    return { text: 'Готово', toolsUsed: this.toolNames };
  }
  get last() {
    return this.calls[this.calls.length - 1];
  }
}

describe('AI studio and assistant (e2e, fake model)', () => {
  let ctx: TestCtx;
  let c: Awaited<ReturnType<typeof buildCenter>>;
  const ai = new FakeAi();
  let programId: string;
  let lessonIds: string[];

  beforeAll(async () => {
    ctx = await createTestApp((b) => b.overrideProvider(AiEngine).useValue(ai));
    c = await buildCenter(ctx);
    const p = await ctx.http().post('/api/programs').set(c.admin.auth).send({ name: 'LEGO WeDo', courseId: c.course.id, lessonsCount: 3 }).expect(201);
    programId = p.body.id;
    const full = await ctx.http().get(`/api/programs/${programId}`).set(c.admin.auth).expect(200);
    lessonIds = full.body.lessons.sort((a: { number: number }, b: { number: number }) => a.number - b.number).map((l: { id: string }) => l.id);
    await ctx
      .http()
      .patch(`/api/methodology/lessons/${lessonIds[0]}`)
      .set(c.admin.auth)
      .send({
        topic: 'Улитка-фонарик',
        goals: 'Цель: собрать первую модель',
        plan: [
          { title: 'Знакомство', minutes: 30 },
          { title: 'Сборка', minutes: 40 },
          { title: 'Игра', minutes: 20 },
        ],
      })
      .expect(200);
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('lesson draft: written in the style of the previous lesson, plan fits the lesson length', async () => {
    const r = await ctx.http().post(`/api/ai/methodology/lessons/${lessonIds[1]}/draft`).set(c.admin.auth).send({ instructions: 'про вентилятор' }).expect(201);
    expect(r.body.minutes).toBe(90);
    expect(r.body.plan.reduce((s: number, x: { minutes: number }) => s + x.minutes, 0)).toBe(90);
    expect(r.body.goals).toContain('Тема:');
    expect(ai.last.prompt).toContain('Номер урока: 2 из 3');
    expect(ai.last.prompt).toContain('Пример стиля — урок 1 «Улитка-фонарик»');
    expect(ai.last.prompt).toContain('Пожелания: про вентилятор');
    // nothing is saved by the draft itself
    const l = await ctx.http().get(`/api/methodology/lessons/${lessonIds[1]}`).set(c.admin.auth).expect(200);
    expect(l.body.goals).toBeNull();
    await ctx.http().post(`/api/ai/methodology/lessons/${lessonIds[1]}/draft`).set(c.mentorA.auth).send({}).expect(403);
  });

  it('program outline: preview, then apply fills placeholders and keeps lessons written by hand', async () => {
    const r = await ctx.http().post(`/api/ai/methodology/programs/${programId}/outline`).set(c.admin.auth).send({ count: 4, startNumber: 1 }).expect(201);
    expect(r.body.lessons.map((l: { number: number }) => l.number)).toEqual([1, 2, 3, 4]);
    const applied = await ctx
      .http()
      .post(`/api/ai/methodology/programs/${programId}/outline/apply`)
      .set(c.admin.auth)
      .send({ lessons: r.body.lessons })
      .expect(201);
    expect(applied.body).toEqual({ created: 1, updated: 2, kept: 1 });
    const full = await ctx.http().get(`/api/programs/${programId}`).set(c.admin.auth).expect(200);
    const byNumber = Object.fromEntries(full.body.lessons.map((l: { number: number; topic: string }) => [l.number, l.topic]));
    expect(byNumber[1]).toBe('Улитка-фонарик');
    expect(byNumber[4]).toBe(r.body.lessons[3].topic);
  });

  it('slides: a PDF deck becomes a lesson material; an empty lesson is refused', async () => {
    const empty = await ctx.http().post(`/api/programs/${programId}/lessons`).set(c.admin.auth).send({ number: 9, topic: 'Урок 9' }).expect(201);
    await ctx.http().post(`/api/ai/methodology/lessons/${empty.body.id}/slides`).set(c.admin.auth).send({}).expect(400);
    const r = await ctx.http().post(`/api/ai/methodology/lessons/${lessonIds[0]}/slides`).set(c.admin.auth).send({}).expect(201);
    expect(r.body.title).toBe('Презентация ИИ · Улитка-фонарик');
    expect(r.body.originalName).toBe('Урок 1 — презентация ИИ.pdf');
    expect(ai.last.prompt).toContain('План урока:\n- Знакомство (30 мин)');
  });

  it('contract template: only known placeholders pass, unknown ones are flagged; review returns issues', async () => {
    const t = await ctx
      .http()
      .post('/api/ai/contracts/template')
      .set(c.admin.auth)
      .send({ instructions: 'Договор на учебный год с оплатой помесячно' })
      .expect(201);
    expect(t.body.body).toContain('{{contract.number}}');
    expect(t.body.unknownPlaceholders).toEqual(['student.iin']);
    expect(ai.last.prompt).toContain('{{price.final}}');
    const r = await ctx.http().post('/api/ai/contracts/review').set(c.admin.auth).send({ body: t.body.body }).expect(201);
    expect(r.body.issues.length).toBeGreaterThan(0);
    expect(r.body.unknownPlaceholders).toEqual(['student.iin']);
  });

  it('assistant: tools go through the data-access gate; default admin profile reads first names only, no parents', async () => {
    await ctx
      .http()
      .post('/api/inventory')
      .set(c.admin.auth)
      .send({ name: 'LEGO WeDo 2.0', code: 'WD-01', branchId: c.branch.id, condition: 'repair' })
      .expect(201);
    // the profile's tool list: get_parents is listed but still not offered (its category is «no access»)
    await ctx
      .http()
      .put('/api/ai-admin/data-access/internal_admin/settings')
      .set(c.admin.auth)
      .send({ allowedTools: ['get_students', 'get_groups', 'get_inventory', 'get_methodology', 'get_parents'], maxToolCalls: 8 })
      .expect((res) => {
        if (res.status !== 200) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
      });
    const r = await ctx
      .http()
      .post('/api/ai/assistant')
      .set(c.admin.auth)
      .send({ messages: [{ role: 'user', content: 'Как дела в центре?' }], lang: 'ru' })
      .expect(201);
    expect(r.body).toMatchObject({
      text: 'Готово',
      profile: 'internal_admin',
      toolsUsed: expect.arrayContaining(['get_students', 'get_groups', 'get_inventory']),
    });
    // parents are «no access» by default for the admin AI: the tool is not even offered
    expect(ai.toolNames).not.toContain('get_parents');
    expect(r.body.blocked).toEqual([]);
    const out = ai.toolOutput;
    expect(out).toContain('Алихан');
    expect(out).toContain(c.groupA.name);
    expect(out).toContain('LEGO WeDo 2.0');
    expect(out).not.toContain('WD-01'); // inventory codes are READ_FULL only
    expect(out).not.toContain('Жумабаев');
    expect(out).not.toMatch(/\+7\d{10}/);
    const audit = await ctx.ds.query(`SELECT data FROM audit_logs WHERE action = 'ai.assistant'`);
    expect(audit[0].data.question).toBe('Как дела в центре?');
    const log = await ctx.ds.query(`SELECT tool, allowed FROM ai_data_access_log WHERE source = 'chat' AND tool <> '__request__'`);
    expect(log.length).toBe(ai.toolNames.length);
    expect(log.every((x: { allowed: boolean }) => x.allowed)).toBe(true);
    await ctx
      .http()
      .post('/api/ai/assistant')
      .set(c.mentorA.auth)
      .send({ messages: [{ role: 'user', content: 'x' }] })
      .expect(403);

    // the per-request tool-call limit applies to every profile
    await ctx.http().put('/api/ai-admin/data-access/internal_admin/settings').set(c.admin.auth).send({ maxToolCalls: 2 }).expect(200);
    const limited = await ctx
      .http()
      .post('/api/ai/assistant')
      .set(c.admin.auth)
      .send({ messages: [{ role: 'user', content: 'ещё' }] })
      .expect(201);
    expect(limited.body.calls.filter((x: { allowed: boolean }) => x.allowed)).toHaveLength(2);
    expect(limited.body.blocked.every((x: { reason: string }) => x.reason === 'лимит вызовов инструментов')).toBe(true);
    await ctx.http().put('/api/ai-admin/data-access/internal_admin/settings').set(c.admin.auth).send({ allowedTools: null, maxToolCalls: 8 }).expect(200);
  });

  it('parent digest: only for the own child, built from sent reports, first name only', async () => {
    const d = new Date(); // Keep the lesson on the enrolment's current centre-local day; this test can run after midnight.
    d.setUTCMinutes(0, 0, 0);
    const lesson = (
      await ctx
        .http()
        .post('/api/lessons')
        .set(c.admin.auth)
        .send({ groupId: c.groupA.id, date: localDate(d), startTime: localTime(d), durationMin: 90 })
        .expect(201)
    ).body;
    await ctx.ds.query(`UPDATE lessons SET status = 'done', program_number = 1, feedback_sent_at = now() WHERE id = $1`, [lesson.id]);
    await ctx.ds.query(`UPDATE groups SET program_id = $1 WHERE id = $2`, [programId, c.groupA.id]);
    await ctx.ds.query(`INSERT INTO attendance (lesson_id, student_id, status) VALUES ($1, $2, 'present')`, [lesson.id, c.studentA.id]);
    await ctx.ds.query(`INSERT INTO lesson_feedback (lesson_id, student_id, text) VALUES ($1, NULL, 'Собрали улитку и запустили мотор')`, [lesson.id]);

    const parent = await acceptInvite(ctx, c.inviteA.url);
    expect((await ctx.http().get('/api/ai/parent/status').set(parent.auth).expect(200)).body).toEqual({ enabled: true });
    const month = localDate(d).slice(0, 7);
    const r = await ctx.http().get(`/api/ai/parent/children/${c.studentA.id}/digest?month=${month}&lang=ru`).set(parent.auth).expect(200);
    expect(r.body.empty).toBe(false);
    expect(r.body.summary).toContain('Алихан');
    expect(ai.last.prompt).toContain('Собрали улитку и запустили мотор');
    expect(ai.last.prompt).toContain('«Улитка-фонарик», был');
    expect(ai.last.prompt).not.toContain('Жумабаев');

    const none = await ctx.http().get(`/api/ai/parent/children/${c.studentA.id}/digest?month=2020-01`).set(parent.auth).expect(200);
    expect(none.body).toEqual({ empty: true });
    await ctx.http().get(`/api/ai/parent/children/${c.studentB.id}/digest?month=${month}`).set(parent.auth).expect(403);
    await ctx.http().get(`/api/ai/parent/children/${c.studentA.id}/digest?month=${month}`).set(c.admin.auth).expect(403);
  });
});
