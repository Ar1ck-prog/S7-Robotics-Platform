import { addDays, isoWeekday, localDate, localTime, zonedToUtc } from '../src/common/time';
import { MethodologyAccessService } from '../src/methodology/methodology-access.service';
import { buildCenter } from './fixtures';
import { Role } from '../src/users/user.entity';
import { asRole, createTestApp, TestCtx } from './helpers';

function slot(hoursFromNow: number) {
  const d = new Date(Date.now() + hoursFromNow * 3600_000);
  d.setUTCMinutes(Math.ceil(d.getUTCMinutes() / 5) * 5, 0, 0);
  return { date: localDate(d), startTime: localTime(d) };
}

describe('Weekly programs: a new lesson every Saturday (e2e)', () => {
  let ctx: TestCtx;
  let c: Awaited<ReturnType<typeof buildCenter>>;
  let programId: string;
  let first: string;
  let second: string;
  const get = (url: string, auth: object) => ctx.http().get(url).set(auth).expect(200);

  beforeAll(async () => {
    ctx = await createTestApp();
    c = await buildCenter(ctx);
    const http = ctx.http;
    programId = (await http().post('/api/programs').set(c.admin.auth).send({ name: 'School', lessonsCount: 12 }).expect(201)).body.id;
    await http().post(`/api/programs/${programId}/assign`).set(c.admin.auth).send({ groupIds: [c.groupA.id], startNumber: 11 }).expect(201);
    // tomorrow (outside the 12 h window) and two weeks later
    for (const h of [24, 24 * 15]) {
      const l = await http().post('/api/lessons').set(c.admin.auth).send({ groupId: c.groupA.id, ...slot(h), durationMin: 60 }).expect(201);
      if (h === 24) first = l.body.id;
      else second = l.body.id;
    }
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('is off by default: the session is locked until 12 h before it', async () => {
    expect((await get(`/api/lessons/${first}/methodology`, c.mentorA.auth)).body.state).toBe('locked');
    expect((await get('/api/classwork/week', c.mentorA.auth)).body.lessons).toEqual([]);
  });

  it('when on, this week’s lesson is open and the next one is locked', async () => {
    await ctx.http().patch(`/api/programs/${programId}`).set(c.mentorA.auth).send({ weeklyRelease: true }).expect(403);
    await ctx.http().patch(`/api/programs/${programId}`).set(c.admin.auth).send({ weeklyRelease: true }).expect(200);
    const open = (await get(`/api/lessons/${first}/methodology`, c.mentorA.auth)).body;
    expect(open.state).toBe('open');
    expect(open.lesson.number).toBe(11);
    expect((await get(`/api/lessons/${second}/methodology`, c.mentorA.auth)).body).toMatchObject({ state: 'locked', programNumber: 12 });
  });

  it('shows the lesson of the week to the group’s mentor only', async () => {
    const mine = (await get('/api/classwork/week', c.mentorA.auth)).body.lessons;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ id: first, programNumber: 11, studentsCount: 1 });
    expect((await get('/api/classwork/week', c.mentorB.auth)).body.lessons).toEqual([]);
    expect((await get('/api/classwork/week', c.admin.auth)).body.lessons).toEqual([]);
    await ctx.http().get('/api/classwork/week').set((await asRole(ctx, Role.PARENT)).auth).expect(403);
  });

  it('the day list reports the same opening time', async () => {
    const { date } = slot(24);
    const day = (await get(`/api/classwork/day?date=${date}`, c.mentorA.auth)).body.lessons.find((l: { id: string }) => l.id === first);
    expect(new Date(day.methodologyAt).getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('once the next lesson is released it becomes the lesson of the week', async () => {
    // the first one was held on Wednesday of the previous week, so last Saturday opened the second
    const today = localDate(new Date());
    const wednesday = zonedToUtc(addDays(today, 3 - isoWeekday(today) - 7), '15:00');
    await ctx.ds.query(`UPDATE lessons SET starts_at = $2, ends_at = $2::timestamptz + interval '1 hour' WHERE id = $1`, [first, wednesday]);
    await ctx.ds.query(`UPDATE lessons SET starts_at = now() + interval '2 days', ends_at = now() + interval '49 hours' WHERE id = $1`, [second]);
    const week = (await get('/api/classwork/week', c.mentorA.auth)).body.lessons;
    expect(week.map((l: { id: string }) => l.id)).toEqual([second]);
    expect((await get(`/api/lessons/${first}/methodology`, c.mentorA.auth)).body.state).toBe('open');
  });

  it('notifies about the released lesson once', async () => {
    const svc = ctx.app.get(MethodologyAccessService);
    await svc.runReleaseNotifications();
    expect(await svc.runReleaseNotifications()).toBe(0);
    const items = (await get('/api/notifications', c.mentorA.auth)).body.items as { type: string; link: string }[];
    expect(items.filter((n) => n.type === 'methodology.released' && n.link === `/mentor/lesson/${second}`)).toHaveLength(1);
  });
});
