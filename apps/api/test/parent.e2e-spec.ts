import { localDate, localTime } from '../src/common/time';
import { acceptInvite, buildCenter } from './fixtures';
import { createTestApp, TestCtx } from './helpers';

function slot(hoursFromNow: number) {
  const d = new Date(Date.now() + hoursFromNow * 3600_000);
  d.setUTCMinutes(Math.floor(d.getUTCMinutes() / 5) * 5, 0, 0);
  return { date: localDate(d), startTime: localTime(d) };
}

describe('Parent cabinet: own child only, feedback after sending (e2e)', () => {
  let ctx: TestCtx;
  let c: Awaited<ReturnType<typeof buildCenter>>;
  let parentA: Awaited<ReturnType<typeof acceptInvite>>;
  let parentB: Awaited<ReturnType<typeof acceptInvite>>;
  let lessonId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    c = await buildCenter(ctx);
    await ctx.ds.query(`UPDATE group_enrollments SET start_date = now()::date - 40`);
    parentA = await acceptInvite(ctx, c.inviteA.url);
    parentB = await acceptInvite(ctx, c.inviteB.url);
    lessonId = (
      await ctx
        .http()
        .post('/api/lessons')
        .set(c.admin.auth)
        .send({ groupId: c.groupA.id, ...slot(-2), durationMin: 90 })
        .expect(201)
    ).body.id;
    await ctx
      .http()
      .put(`/api/lessons/${lessonId}/attendance`)
      .set(c.mentorA.auth)
      .send({ items: [{ studentId: c.studentA.id, status: 'present' }] })
      .expect(200);
    await ctx
      .http()
      .put(`/api/lessons/${lessonId}/feedback`)
      .set(c.mentorA.auth)
      .send({ group: { text: 'Собрали шлагбаум', skillIds: [] }, students: [{ studentId: c.studentA.id, text: 'Молодец!', skillIds: [], rating: 5 }] })
      .expect(200);
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('lists only own children with group and mentor', async () => {
    const r = await ctx.http().get('/api/parent/children').set(parentA.auth).expect(200);
    expect(r.body).toHaveLength(1);
    expect(r.body[0]).toMatchObject({ fullName: 'Алихан Жумабаев', lessonsAttended: 1, attendancePct: 100 });
    expect(r.body[0].groups[0].name).toBe(c.groupA.name);
  });

  it('hides feedback until the mentor sends it', async () => {
    const before = await ctx.http().get(`/api/parent/children/${c.studentA.id}/feed`).set(parentA.auth).expect(200);
    expect(before.body.items[0]).toMatchObject({ id: lessonId, attendance: 'present', feedback: null });
    await ctx.http().post(`/api/lessons/${lessonId}/feedback/send`).set(c.mentorA.auth).expect(201);
    const after = await ctx.http().get(`/api/parent/children/${c.studentA.id}/feed`).set(parentA.auth).expect(200);
    expect(after.body.items[0].feedback).toMatchObject({ text: 'Собрали шлагбаум', note: { text: 'Молодец!', rating: 5 } });
  });

  it('opening the lesson link marks its notification as read', async () => {
    await ctx.http().get(`/api/parent/children/${c.studentA.id}/lessons/${lessonId}`).set(parentA.auth).expect(200);
    const [{ n }] = await ctx.ds.query(`SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL AND type = 'feedback.sent'`, [
      parentA.user.id,
    ]);
    expect(n).toBe(0);
  });

  it("a parent cannot see another family's child; a mentor sees only own students' feed and progress", async () => {
    await ctx.http().get(`/api/parent/children/${c.studentA.id}/feed`).set(parentB.auth).expect(403);
    await ctx.http().get(`/api/parent/children/${c.studentA.id}/progress`).set(parentB.auth).expect(403);
    await ctx.http().get(`/api/parent/children/${c.studentA.id}/lessons/${lessonId}`).set(parentB.auth).expect(403);
    // mentor's student card
    await ctx.http().get(`/api/parent/children/${c.studentA.id}/feed`).set(c.mentorA.auth).expect(200);
    await ctx.http().get(`/api/parent/children/${c.studentA.id}/progress`).set(c.mentorA.auth).expect(200);
    await ctx.http().get(`/api/parent/children/${c.studentB.id}/feed`).set(c.mentorA.auth).expect(403);
    await ctx.http().get(`/api/parent/children/${c.studentA.id}/lessons/${lessonId}`).set(c.mentorA.auth).expect(403);
    await ctx.http().get('/api/parent/children').set(c.mentorA.auth).expect(403);
    await ctx.http().get(`/api/students/${c.studentA.id}`).set(parentB.auth).expect(403);
  });

  it('progress counts attended program lessons', async () => {
    const r = await ctx.http().get(`/api/parent/children/${c.studentA.id}/progress`).set(parentA.auth).expect(200);
    expect(r.body.summary).toMatchObject({ attendancePct: 100, lessonsAttended: 1, notes: 1 });
  });
});
