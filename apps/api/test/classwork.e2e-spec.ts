import sharp from 'sharp';
import { localDate, localTime, todayLocal } from '../src/common/time';
import { buildCenter } from './fixtures';
import { createTestApp, TestCtx } from './helpers';

function slot(hoursFromNow: number) {
  const d = new Date(Date.now() + hoursFromNow * 3600_000);
  d.setUTCMinutes(Math.floor(d.getUTCMinutes() / 5) * 5, 0, 0);
  return { date: localDate(d), startTime: localTime(d) };
}

describe('Lesson screen: attendance, feedback, sending to parents (e2e)', () => {
  let ctx: TestCtx;
  let c: Awaited<ReturnType<typeof buildCenter>>;
  let now: { id: string };
  let parentId: string;

  const lesson = async (hours: number, groupId = c.groupA.id) =>
    (
      await ctx
        .http()
        .post('/api/lessons')
        .set(c.admin.auth)
        .send({ groupId, ...slot(hours), durationMin: 90 })
        .expect(201)
    ).body as { id: string };

  beforeAll(async () => {
    ctx = await createTestApp();
    c = await buildCenter(ctx);
    // children joined a month ago, so older lessons have them in the roster
    await ctx.ds.query(`UPDATE group_enrollments SET start_date = now()::date - 40`);
    now = await lesson(-0.5);
    [{ parent_id: parentId }] = await ctx.ds.query(`SELECT parent_id FROM parent_students WHERE student_id = $1`, [c.studentA.id]);
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('lesson list takes calendar days; a timestamp is a 400, not a server error', async () => {
    const day = todayLocal();
    await ctx.http().get(`/api/lessons?from=${day}&to=${day}`).set(c.mentorA.auth).expect(200);
    await ctx.http().get(`/api/lessons?from=${day}T00:00:00.000Z&to=${day}`).set(c.mentorA.auth).expect(400);
  });

  it('workspace: roster, edit window, methodology state, nav', async () => {
    const r = await ctx.http().get(`/api/lessons/${now.id}/workspace`).set(c.mentorA.auth).expect(200);
    expect(r.body.group.id).toBe(c.groupA.id);
    expect(r.body.students.map((s: { fullName: string }) => s.fullName)).toEqual(['Алихан Жумабаев']);
    expect(r.body.attendance.canEdit).toBe(true);
    expect(r.body.methodology.state).toBe('no_program');
    expect(r.body.feedback.templates.length).toBeGreaterThan(0);
    await ctx.http().get(`/api/lessons/${now.id}/workspace`).set(c.mentorB.auth).expect(403);
  });

  it('marks attendance, completes the lesson and tells parents about an absence once', async () => {
    const r = await ctx
      .http()
      .put(`/api/lessons/${now.id}/attendance`)
      .set(c.mentorA.auth)
      .send({ items: [{ studentId: c.studentA.id, status: 'absent' }] })
      .expect(200);
    expect(r.body).toMatchObject({ saved: 1, status: 'done' });
    // same mark again → nothing changes, no second notification
    await ctx
      .http()
      .put(`/api/lessons/${now.id}/attendance`)
      .set(c.mentorA.auth)
      .send({ items: [{ studentId: c.studentA.id, status: 'absent' }] })
      .expect(200);
    const n = await ctx.ds.query(`SELECT * FROM notifications WHERE user_id = $1 AND type = 'attendance.absent'`, [parentId]);
    expect(n).toHaveLength(1);
    expect(n[0].title).toContain('Алихан');
  });

  it('offline queue: an older device mark does not overwrite a newer one', async () => {
    await ctx
      .http()
      .put(`/api/lessons/${now.id}/attendance`)
      .set(c.mentorA.auth)
      .send({ items: [{ studentId: c.studentA.id, status: 'present', clientTs: new Date().toISOString() }] })
      .expect(200);
    const stale = await ctx
      .http()
      .put(`/api/lessons/${now.id}/attendance`)
      .set(c.mentorA.auth)
      .send({ items: [{ studentId: c.studentA.id, status: 'late', clientTs: new Date(Date.now() - 600_000).toISOString() }] })
      .expect(200);
    expect(stale.body.skipped).toEqual([c.studentA.id]);
    const [a] = await ctx.ds.query(`SELECT status FROM attendance WHERE lesson_id = $1`, [now.id]);
    expect(a.status).toBe('present');
    const audit = await ctx.ds.query(`SELECT action FROM audit_logs WHERE entity_id = $1 ORDER BY created_at`, [now.id]);
    expect(audit.map((x: { action: string }) => x.action)).toContain('attendance.correct');
  });

  it('mentor edit window: not earlier than 30 min before, not later than 24 h after; admins always', async () => {
    const old = await lesson(-30);
    const late = await ctx
      .http()
      .put(`/api/lessons/${old.id}/attendance`)
      .set(c.mentorA.auth)
      .send({ items: [{ studentId: c.studentA.id, status: 'present' }] })
      .expect(403);
    expect(late.body.message).toMatch(/администратор/);
    await ctx
      .http()
      .put(`/api/lessons/${old.id}/attendance`)
      .set(c.admin.auth)
      .send({ items: [{ studentId: c.studentA.id, status: 'excused' }] })
      .expect(200);
    const future = await lesson(5);
    await ctx
      .http()
      .put(`/api/lessons/${future.id}/attendance`)
      .set(c.mentorA.auth)
      .send({ items: [{ studentId: c.studentA.id, status: 'present' }] })
      .expect(403);
    // a child from another group cannot be marked
    await ctx
      .http()
      .put(`/api/lessons/${now.id}/attendance`)
      .set(c.mentorA.auth)
      .send({ items: [{ studentId: c.studentB.id, status: 'present' }] })
      .expect(400);
  });

  it('feedback: draft, send to parents, resend after edits notifies again', async () => {
    await ctx.http().post(`/api/lessons/${now.id}/feedback/send`).set(c.mentorA.auth).expect(400);
    await ctx
      .http()
      .put(`/api/lessons/${now.id}/feedback`)
      .set(c.mentorA.auth)
      .send({ group: { text: 'Собрали вентилятор и запрограммировали скорость.' }, students: [{ studentId: c.studentA.id, text: 'Молодец!', rating: 5 }] })
      .expect(200);
    const s1 = await ctx.http().post(`/api/lessons/${now.id}/feedback/send`).set(c.mentorA.auth).expect(201);
    expect(s1.body.notified).toBe(1);
    // sending again without changes → nothing new for parents
    const s2 = await ctx.http().post(`/api/lessons/${now.id}/feedback/send`).set(c.mentorA.auth).expect(201);
    expect(s2.body.notified).toBe(0);
    await new Promise((r) => setTimeout(r, 20));
    await ctx
      .http()
      .put(`/api/lessons/${now.id}/feedback`)
      .set(c.mentorA.auth)
      .send({ group: { text: 'Собрали вентилятор. Домашнее задание — нарисовать схему.' } })
      .expect(200);
    await ctx.http().post(`/api/lessons/${now.id}/feedback/send`).set(c.mentorA.auth).expect(201);
    const n = await ctx.ds.query(`SELECT title FROM notifications WHERE user_id = $1 AND type = 'feedback.sent' ORDER BY created_at`, [parentId]);
    expect(n).toHaveLength(2);
    expect(n[1].title).toMatch(/дополнил/);
    const ws = await ctx.http().get(`/api/lessons/${now.id}/workspace`).set(c.mentorA.auth).expect(200);
    expect(ws.body.feedback.sentAt).toBeTruthy();
    expect(ws.body.students[0].feedback).toMatchObject({ text: 'Молодец!', rating: 5 });
  });

  it('feedback photos are resized to WebP and served by a signed link', async () => {
    const png = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#47b1ee' } })
      .png()
      .toBuffer();
    const up = await ctx.http().post(`/api/lessons/${now.id}/feedback/media`).set(c.mentorA.auth).attach('file', png, 'photo.png').expect(201);
    expect(up.body.kind).toBe('image');
    const img = await ctx.http().get(up.body.url).expect(200);
    expect(img.headers['content-type']).toBe('image/webp');
    const meta = await sharp(img.body).metadata();
    expect(meta.width).toBe(1600);
    await ctx.http().get('/api/feedback-media/broken').expect(403);
    await ctx.http().delete(`/api/lessons/${now.id}/feedback/media`).query({ key: up.body.key }).set(c.mentorA.auth).expect(200);
  });

  it('day view: mentor sees own lessons only, admin sees all', async () => {
    const other = await lesson(1, c.groupB.id);
    const date = slot(-0.5).date;
    const a = await ctx.http().get('/api/classwork/day').query({ date }).set(c.mentorA.auth).expect(200);
    const ids = a.body.lessons.map((l: { id: string }) => l.id);
    expect(ids).toContain(now.id);
    expect(ids).not.toContain(other.id);
    const admin = await ctx
      .http()
      .get('/api/classwork/day')
      .query({ date: slot(1).date })
      .set(c.admin.auth)
      .expect(200);
    expect(admin.body.lessons.map((l: { id: string }) => l.id)).toContain(other.id);
    const parent = await ctx.http().get('/api/classwork/day').set(c.mentorA.auth).expect(200);
    expect(parent.body.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
