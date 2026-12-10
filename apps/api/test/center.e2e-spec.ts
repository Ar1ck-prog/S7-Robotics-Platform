import { createTestApp, TestCtx } from './helpers';
import { acceptInvite, buildCenter } from './fixtures';

/**
 * Dates relative to the run day: students are enrolled "today" by the API, so lessons must be in the future.
 * D(0) is the Monday after today (the old fixed dates 2026-12-07… broke once that week had passed).
 */
const BASE = (() => {
  const d = new Date(Date.now() + 5 * 3600_000); // Asia/Almaty
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7));
  return d;
})();
const D = (days: number) => new Date(BASE.getTime() + days * 86_400_000).toISOString().slice(0, 10);

describe('Center structure & access (e2e)', () => {
  let ctx: TestCtx;
  let c: Awaited<ReturnType<typeof buildCenter>>;
  let parentA: Awaited<ReturnType<typeof acceptInvite>>;

  beforeAll(async () => {
    ctx = await createTestApp();
    c = await buildCenter(ctx);
    parentA = await acceptInvite(ctx, c.inviteA.url);
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('creating a child with a new parent returns an invitation link and links the family', async () => {
    expect(c.inviteA.url).toContain('/invite/');
    expect(c.studentA.parents).toHaveLength(1);
    expect(c.studentA.enrollments[0].group.id).toBe(c.groupA.id);
  });

  it('generates lessons from the weekly template (idempotent) and numbers them', async () => {
    // Dec 7 2026 is Monday → Mon/Wed slots in two weeks = 4 lessons
    const r = await ctx
      .http()
      .post(`/api/groups/${c.groupA.id}/lessons/generate`)
      .set(c.admin.auth)
      .send({ from: D(0), to: D(13) })
      .expect(201);
    expect(r.body.created).toBe(4);
    const again = await ctx
      .http()
      .post(`/api/groups/${c.groupA.id}/lessons/generate`)
      .set(c.admin.auth)
      .send({ from: D(0), to: D(13) })
      .expect(201);
    expect(again.body.created).toBe(0);
    const list = await ctx
      .http()
      .get('/api/lessons')
      .query({ from: D(0), to: D(13), groupId: c.groupA.id })
      .set(c.admin.auth)
      .expect(200);
    expect(list.body.map((l: { programNumber: number }) => l.programNumber)).toEqual([1, 2, 3, 4]);
    expect(list.body[0]).toMatchObject({ date: D(0), startTime: '16:00', groupName: 'LEGO A · Пн/Ср', studentsCount: 1 });
  });

  it('cancelling a lesson shifts the program: the next lesson takes its methodology number', async () => {
    const list = await ctx
      .http()
      .get('/api/lessons')
      .query({ from: D(0), to: D(13), groupId: c.groupA.id })
      .set(c.admin.auth)
      .expect(200);
    await ctx.http().post(`/api/lessons/${list.body[1].id}/cancel`).set(c.admin.auth).send({ reason: 'Карантин', byCenter: true }).expect(201);
    const after = await ctx
      .http()
      .get('/api/lessons')
      .query({ from: D(0), to: D(13), groupId: c.groupA.id })
      .set(c.admin.auth)
      .expect(200);
    expect(after.body.map((l: { programNumber: number | null }) => l.programNumber)).toEqual([1, null, 2, 3]);
    await ctx.http().post(`/api/lessons/${list.body[1].id}/restore`).set(c.admin.auth).expect(201);
    const restored = await ctx
      .http()
      .get('/api/lessons')
      .query({ from: D(0), to: D(13), groupId: c.groupA.id })
      .set(c.admin.auth)
      .expect(200);
    expect(restored.body.map((l: { programNumber: number }) => l.programNumber)).toEqual([1, 2, 3, 4]);
  });

  it('mentor A sees only own groups and lessons; cannot open mentor B group', async () => {
    const groups = await ctx.http().get('/api/groups').set(c.mentorA.auth).expect(200);
    expect(groups.body.items.map((g: { id: string }) => g.id)).toEqual([c.groupA.id]);
    await ctx.http().get(`/api/groups/${c.groupB.id}`).set(c.mentorA.auth).expect(403);
    await ctx.http().get(`/api/groups/${c.groupA.id}`).set(c.mentorA.auth).expect(200);
    await ctx.http().get(`/api/students/${c.studentB.id}`).set(c.mentorA.auth).expect(403);
    await ctx.http().get(`/api/students/${c.studentA.id}`).set(c.mentorA.auth).expect(200);
    await ctx.http().get('/api/students').set(c.mentorA.auth).expect(403);
    // mentor cannot generate or cancel
    await ctx
      .http()
      .post(`/api/groups/${c.groupA.id}/lessons/generate`)
      .set(c.mentorA.auth)
      .send({ from: D(-6), to: D(-5) })
      .expect(403);
  });

  it('parent sees only own child and the child’s lessons', async () => {
    await ctx.http().get(`/api/students/${c.studentA.id}`).set(parentA.auth).expect(200);
    await ctx.http().get(`/api/students/${c.studentB.id}`).set(parentA.auth).expect(403);
    const kids = await ctx.http().get('/api/me/children').set(parentA.auth).expect(200);
    expect(kids.body.map((k: { id: string }) => k.id)).toEqual([c.studentA.id]);
    await ctx
      .http()
      .post(`/api/groups/${c.groupB.id}/lessons/generate`)
      .set(c.admin.auth)
      .send({ from: D(0), to: D(6) })
      .expect(201);
    const lessons = await ctx
      .http()
      .get('/api/lessons')
      .query({ from: D(0), to: D(6) })
      .set(parentA.auth)
      .expect(200);
    expect(lessons.body.length).toBeGreaterThan(0);
    expect(lessons.body.every((l: { groupId: string }) => l.groupId === c.groupA.id)).toBe(true);
    await ctx.http().get(`/api/groups/${c.groupA.id}`).set(parentA.auth).expect(403);
  });

  it('enrollment respects capacity and transfer keeps history', async () => {
    const extra = await ctx.http().post('/api/students').set(c.admin.auth).send({ fullName: 'Ерасыл Нурланов', groupId: c.groupB.id }).expect(201);
    const third = await ctx.http().post('/api/students').set(c.admin.auth).send({ fullName: 'Мадина Ахметова' }).expect(201);
    const full = await ctx.http().post(`/api/groups/${c.groupB.id}/students`).set(c.admin.auth).send({ studentId: third.body.student.id }).expect(409);
    expect(full.body.message).toMatch(/заполнена/);
    await ctx
      .http()
      .post(`/api/groups/${c.groupB.id}/transfer`)
      .set(c.admin.auth)
      .send({ studentId: extra.body.student.id, toGroupId: c.groupA.id, date: D(3) })
      .expect(201);
    const s = await ctx.http().get(`/api/students/${extra.body.student.id}`).set(c.admin.auth).expect(200);
    expect(s.body.history).toHaveLength(2);
    expect(s.body.history.find((h: { endDate: string | null }) => h.endDate === D(2)).endReason).toMatch(/Перевод/);
  });

  it('substitution: lesson moves to another mentor who then sees it', async () => {
    const list = await ctx
      .http()
      .get('/api/lessons')
      .query({ from: D(0), to: D(13), groupId: c.groupA.id })
      .set(c.admin.auth)
      .expect(200);
    const target = list.body[3];
    const upd = await ctx.http().patch(`/api/lessons/${target.id}`).set(c.admin.auth).send({ mentorId: c.mentorB.user.id }).expect(200);
    expect(upd.body.isSubstitution).toBe(true);
    const bLessons = await ctx
      .http()
      .get('/api/lessons')
      .query({ from: D(0), to: D(13) })
      .set(c.mentorB.auth)
      .expect(200);
    expect(bLessons.body.map((l: { id: string }) => l.id)).toContain(target.id);
    const aLessons = await ctx
      .http()
      .get('/api/lessons')
      .query({ from: D(0), to: D(13) })
      .set(c.mentorA.auth)
      .expect(200);
    expect(aLessons.body.map((l: { id: string }) => l.id)).not.toContain(target.id);
  });

  it('rescheduling keeps the original slot and renumbers by real order', async () => {
    const list = await ctx
      .http()
      .get('/api/lessons')
      .query({ from: D(0), to: D(13), groupId: c.groupA.id })
      .set(c.admin.auth)
      .expect(200);
    const first = list.body[0];
    const moved = await ctx
      .http()
      .patch(`/api/lessons/${first.id}`)
      .set(c.admin.auth)
      .send({ date: D(12), startTime: '11:00' })
      .expect(200);
    expect(moved.body.originalStartsAt).toBeTruthy();
    expect(moved.body.programNumber).toBe(4);
  });

  it('admin lists students with relations, search by parent name and pagination', async () => {
    const all = await ctx.http().get('/api/students').query({ pageSize: 1 }).set(c.admin.auth).expect(200);
    expect(all.body.items).toHaveLength(1);
    expect(all.body.total).toBeGreaterThanOrEqual(2);
    expect(all.body.items[0].parents[0].parent.fullName).toBeTruthy();
    const byParent = await ctx.http().get('/api/students').query({ q: 'Айгерим' }).set(c.admin.auth).expect(200);
    expect(byParent.body.items.map((x: { id: string }) => x.id)).toContain(c.studentA.id);
    const users = await ctx.http().get('/api/users').query({ role: 'MENTOR', pageSize: 1 }).set(c.admin.auth).expect(200);
    expect(users.body.items).toHaveLength(1);
  });

  it('counters endpoint works before chat/tasks/notifications modules exist', async () => {
    const r = await ctx.http().get('/api/me/counters').set(c.admin.auth).expect(200);
    expect(r.body).toEqual({ notifications: 0, tasks: 0, chats: 0 });
  });
});
