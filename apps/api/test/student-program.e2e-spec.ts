import { localDate, localTime } from '../src/common/time';
import { buildCenter } from './fixtures';
import { createTestApp, TestCtx } from './helpers';

function slot(hoursFromNow: number) {
  const d = new Date(Date.now() + hoursFromNow * 3600_000);
  d.setUTCMinutes(Math.ceil(d.getUTCMinutes() / 5) * 5, 0, 0);
  return { date: localDate(d), startTime: localTime(d) };
}

describe('Per-student program lessons and the 5-per-group rule (e2e)', () => {
  let ctx: TestCtx;
  let c: Awaited<ReturnType<typeof buildCenter>>;
  const sessions: string[] = [];
  type Kid = { studentId: string; number: number | null; shift: number; isNew: boolean };
  const kid = (ov: { students: Kid[] }) => ov.students.find((k) => k.studentId === c.studentA.id)!;
  const overview = async (i: number) => (await ctx.http().get(`/api/lessons/${sessions[i]}/program`).set(c.mentorA.auth).expect(200)).body;

  beforeAll(async () => {
    ctx = await createTestApp();
    c = await buildCenter(ctx);
    const http = ctx.http;
    const programId = (await http().post('/api/programs').set(c.admin.auth).send({ name: 'WeDo', courseId: c.course.id, lessonsCount: 8 }).expect(201)).body.id;
    await http().post(`/api/programs/${programId}/assign`).set(c.admin.auth).send({ groupIds: [c.groupA.id] }).expect(201);
    for (const h of [2, 50, 98]) {
      sessions.push((await http().post('/api/lessons').set(c.admin.auth).send({ groupId: c.groupA.id, ...slot(h), durationMin: 90 }).expect(201)).body.id);
    }
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('lists the children of the session with their own lesson; a newcomer is marked', async () => {
    const ov = await overview(0);
    expect(ov.current).toBe(1);
    expect(kid(ov)).toMatchObject({ number: 1, shift: 0, isNew: true });
  });

  it('a child goes through another lesson and keeps their own order at the next sessions', async () => {
    await ctx.http().post(`/api/lessons/${sessions[0]}/program-pick-student`).set(c.mentorB.auth).send({ studentId: c.studentA.id, number: 4 }).expect(403);
    await ctx.http().post(`/api/lessons/${sessions[0]}/program-pick-student`).set(c.mentorA.auth).send({ studentId: c.studentB.id, number: 4 }).expect(404);
    await ctx.http().post(`/api/lessons/${sessions[0]}/program-pick-student`).set(c.mentorA.auth).send({ studentId: c.studentA.id, number: 99 }).expect(400);
    const ov = (await ctx.http().post(`/api/lessons/${sessions[0]}/program-pick-student`).set(c.mentorA.auth).send({ studentId: c.studentA.id, number: 4 }).expect(201)).body;
    expect(ov.current).toBe(1);
    expect(kid(ov)).toMatchObject({ number: 4, shift: 3 });
    const next = await overview(1);
    expect(next.current).toBe(2);
    expect(kid(next).number).toBe(5);
  });

  it("the mentor opens the child's lesson methodology, but not an unrelated one", async () => {
    const own = (await ctx.http().get(`/api/lessons/${sessions[0]}/methodology?number=4`).set(c.mentorA.auth).expect(200)).body;
    expect(own.programNumber ?? own.lesson?.number).toBe(4);
    await ctx.http().get(`/api/lessons/${sessions[0]}/methodology?number=3`).set(c.mentorA.auth).expect(403);
    await ctx.http().get(`/api/lessons/${sessions[0]}/methodology?number=abc`).set(c.mentorA.auth).expect(400);
    const admin = (await ctx.http().get(`/api/lessons/${sessions[0]}/methodology?number=4`).set(c.admin.auth).expect(200)).body;
    expect(admin).toMatchObject({ state: 'open', lesson: { number: 4 } });
  });

  it("changing the group's lesson keeps the child on theirs; reset puts them back with the group", async () => {
    const picked = (await ctx.http().post(`/api/lessons/${sessions[0]}/program-pick`).set(c.mentorA.auth).send({ number: 3 }).expect(201)).body;
    expect(picked.current).toBe(3);
    expect(kid(picked)).toMatchObject({ number: 4, shift: 1 });
    const back = (await ctx.http().post(`/api/lessons/${sessions[0]}/program-pick-student`).set(c.mentorA.auth).send({ studentId: c.studentA.id, number: null }).expect(201)).body;
    expect(kid(back)).toMatchObject({ number: 3, shift: 0 });
    const [log] = await ctx.ds.query(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'lesson.program_pick_student'`);
    expect(log.n).toBe(2);
  });

  it('a new group of the same course and branch opens only when the others are full (or on purpose)', async () => {
    const body = {
      name: 'LEGO A · Сб',
      courseId: c.course.id,
      branchId: c.groupA.branchId,
      schedule: [{ weekday: 6, startTime: '11:00', durationMin: 90 }],
    };
    const res = await ctx.http().post('/api/groups').set(c.admin.auth).send(body).expect(409);
    expect(res.body.code).toBe('GROUPS_HAVE_FREE_PLACES');
    expect(res.body.groups.map((g: { id: string }) => g.id)).toContain(c.groupA.id);
    const g = (await ctx.http().post('/api/groups').set(c.admin.auth).send({ ...body, allowWithFreePlaces: true }).expect(201)).body;
    expect(g.capacity).toBe(5);
  });
});
