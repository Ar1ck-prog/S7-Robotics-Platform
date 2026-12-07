import { buildCenter } from './fixtures';
import { createTestApp, TestCtx } from './helpers';

describe('Tasks for mentors (e2e)', () => {
  let ctx: TestCtx;
  let c: Awaited<ReturnType<typeof buildCenter>>;
  let taskId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    c = await buildCenter(ctx);
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('admin assigns a task; the mentor is notified and sees it', async () => {
    const due = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const r = await ctx
      .http()
      .post('/api/tasks')
      .set(c.admin.auth)
      .send({
        title: 'Проверить наборы LEGO',
        description: 'Пересчитать моторы',
        assigneeId: c.mentorA.user.id,
        priority: 'high',
        dueAt: due,
        groupId: c.groupA.id,
      })
      .expect(201);
    taskId = r.body.id;
    expect(r.body).toMatchObject({ status: 'new', priority: 'high', groupName: c.groupA.name, assigneeId: c.mentorA.user.id });
    const n = await ctx.ds.query(`SELECT title FROM notifications WHERE user_id = $1 AND type = 'task.assigned'`, [c.mentorA.user.id]);
    expect(n[0].title).toContain('Срочная задача');
    const mine = await ctx.http().get('/api/tasks').set(c.mentorA.auth).expect(200);
    expect(mine.body.map((t: { id: string }) => t.id)).toEqual([taskId]);
    expect((await ctx.http().get('/api/me/counters').set(c.mentorA.auth).expect(200)).body.tasks).toBe(1);
  });

  it("other mentors don't see it; mentors cannot create or edit fields", async () => {
    expect((await ctx.http().get('/api/tasks').set(c.mentorB.auth).expect(200)).body).toHaveLength(0);
    await ctx.http().get(`/api/tasks/${taskId}`).set(c.mentorB.auth).expect(403);
    await ctx.http().patch(`/api/tasks/${taskId}`).set(c.mentorB.auth).send({ status: 'done' }).expect(403);
    await ctx.http().post('/api/tasks').set(c.mentorA.auth).send({ title: 'x', assigneeId: c.mentorB.user.id }).expect(403);
    await ctx.http().patch(`/api/tasks/${taskId}`).set(c.mentorA.auth).send({ title: 'Другое' }).expect(403);
  });

  it('mentor comments and completes it; the admin sees the status and gets notified', async () => {
    await ctx.http().post(`/api/tasks/${taskId}/comments`).set(c.mentorA.auth).send({ text: 'Не хватает двух моторов' }).expect(201);
    const done = await ctx.http().patch(`/api/tasks/${taskId}`).set(c.mentorA.auth).send({ status: 'done' }).expect(200);
    expect(done.body.status).toBe('done');
    expect(done.body.completedAt).not.toBeNull();
    expect(done.body.comments).toHaveLength(1);
    const admin = await ctx.http().get(`/api/tasks/${taskId}`).set(c.admin.auth).expect(200);
    expect(admin.body.status).toBe('done');
    const n = await ctx.ds.query(`SELECT title FROM notifications WHERE user_id = $1 AND type = 'task.done'`, [c.admin.user.id]);
    expect(n[0].title).toContain('Выполнено');
    expect((await ctx.http().get('/api/me/counters').set(c.mentorA.auth).expect(200)).body.tasks).toBe(0);
  });

  it('reminders: due soon and overdue are sent once each', async () => {
    const svc = ctx.app.get((await import('../src/tasks/tasks.service')).TasksService);
    const soon = await ctx
      .http()
      .post('/api/tasks')
      .set(c.admin.auth)
      .send({ title: 'Сдать отчёт', assigneeId: c.mentorB.user.id, dueAt: new Date(Date.now() + 3 * 3600_000).toISOString() })
      .expect(201);
    expect((await svc.runReminders()).sent).toBe(1);
    expect((await svc.runReminders()).sent).toBe(0);
    await ctx.ds.query(`UPDATE tasks SET due_at = now() - interval '1 hour' WHERE id = $1`, [soon.body.id]);
    expect((await svc.runReminders()).sent).toBe(1);
    const n = await ctx.ds.query(`SELECT title FROM notifications WHERE user_id = $1 AND type = 'task.due' ORDER BY created_at`, [c.mentorB.user.id]);
    expect(n.map((x: { title: string }) => x.title)).toEqual([expect.stringContaining('завтра'), expect.stringContaining('Просрочена')]);
    const list = await ctx.http().get('/api/tasks').set(c.admin.auth).expect(200);
    expect(list.body.find((t: { id: string }) => t.id === soon.body.id).overdue).toBe(true);
  });
});
