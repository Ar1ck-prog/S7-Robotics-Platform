import { acceptInvite, buildCenter } from './fixtures';
import { createTestApp, TestCtx } from './helpers';

describe('Chats: parent ↔ mentor, parent ↔ administration (e2e)', () => {
  let ctx: TestCtx;
  let c: Awaited<ReturnType<typeof buildCenter>>;
  let parentA: Awaited<ReturnType<typeof acceptInvite>>;
  let parentB: Awaited<ReturnType<typeof acceptInvite>>;
  let threadId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    c = await buildCenter(ctx);
    parentA = await acceptInvite(ctx, c.inviteA.url);
    parentB = await acceptInvite(ctx, c.inviteB.url);
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('parent sees own child mentor in contacts and opens a thread (idempotent)', async () => {
    const contacts = await ctx.http().get('/api/chats/contacts').set(parentA.auth).expect(200);
    expect(contacts.body.mentors).toEqual([expect.objectContaining({ mentorId: c.mentorA.user.id, studentId: c.studentA.id })]);
    const body = { kind: 'mentor', mentorId: c.mentorA.user.id, studentId: c.studentA.id };
    threadId = (await ctx.http().post('/api/chats/open').set(parentA.auth).send(body).expect(201)).body.id;
    const again = await ctx.http().post('/api/chats/open').set(parentA.auth).send(body).expect(201);
    expect(again.body.id).toBe(threadId);
  });

  it('a parent cannot open a thread with a mentor of another child', async () => {
    await ctx.http().post('/api/chats/open').set(parentA.auth).send({ kind: 'mentor', mentorId: c.mentorB.user.id, studentId: c.studentA.id }).expect(403);
    await ctx.http().post('/api/chats/open').set(parentA.auth).send({ kind: 'mentor', mentorId: c.mentorB.user.id, studentId: c.studentB.id }).expect(403);
  });

  it('message → mentor gets one notification per unread batch and an unread counter', async () => {
    await ctx.http().post(`/api/chats/${threadId}/messages`).set(parentA.auth).send({ text: 'Здравствуйте! Как успехи?' }).expect(201);
    await ctx.http().post(`/api/chats/${threadId}/messages`).set(parentA.auth).send({ text: 'Он очень доволен занятиями' }).expect(201);
    const n = await ctx.ds.query(`SELECT * FROM notifications WHERE user_id = $1 AND type = 'chat.message'`, [c.mentorA.user.id]);
    expect(n).toHaveLength(1);
    const counters = await ctx.http().get('/api/me/counters').set(c.mentorA.auth).expect(200);
    expect(counters.body.chats).toBe(2);
    const list = await ctx.http().get('/api/chats').set(c.mentorA.auth).expect(200);
    expect(list.body[0]).toMatchObject({ id: threadId, unread: 2, parentName: 'Айгерим Жумабаева', studentName: 'Алихан Жумабаев' });
  });

  it('reading clears the counter and the next message notifies again', async () => {
    await ctx.http().post(`/api/chats/${threadId}/read`).set(c.mentorA.auth).expect(201);
    expect((await ctx.http().get('/api/me/counters').set(c.mentorA.auth).expect(200)).body.chats).toBe(0);
    const msgs = await ctx.http().get(`/api/chats/${threadId}/messages`).set(parentA.auth).expect(200);
    expect(msgs.body.items).toHaveLength(2);
    expect(msgs.body.othersReadAt).not.toBeNull();
    await ctx.http().post(`/api/chats/${threadId}/messages`).set(parentA.auth).send({ text: 'Ещё вопрос' }).expect(201);
    const n = await ctx.ds.query(`SELECT * FROM notifications WHERE user_id = $1 AND type = 'chat.message'`, [c.mentorA.user.id]);
    expect(n).toHaveLength(2);
  });

  it('strangers cannot read the thread; admin can', async () => {
    await ctx.http().get(`/api/chats/${threadId}/messages`).set(parentB.auth).expect(403);
    await ctx.http().get(`/api/chats/${threadId}/messages`).set(c.mentorB.auth).expect(403);
    await ctx.http().post(`/api/chats/${threadId}/messages`).set(c.mentorB.auth).send({ text: 'x' }).expect(403);
    await ctx.http().get(`/api/chats/${threadId}/messages`).set(c.admin.auth).expect(200);
    expect((await ctx.http().get('/api/chats').set(parentB.auth).expect(200)).body).toHaveLength(0);
  });

  it('administration thread: parent writes, admins are notified; mentor cannot open one', async () => {
    const t = (await ctx.http().post('/api/chats/open').set(parentB.auth).send({ kind: 'admin' }).expect(201)).body.id;
    await ctx.http().post(`/api/chats/${t}/messages`).set(parentB.auth).send({ text: 'Хотим перейти в другую группу' }).expect(201);
    const n = await ctx.ds.query(`SELECT * FROM notifications WHERE user_id = $1 AND type = 'chat.message'`, [c.admin.user.id]);
    expect(n.length).toBeGreaterThanOrEqual(1);
    await ctx.http().post('/api/chats/open').set(c.mentorA.auth).send({ kind: 'admin' }).expect(403);
    await ctx.http().post(`/api/chats/${t}/messages`).set(parentB.auth).send({ text: '   ' }).expect(400);
  });
});
