import { buildCenter } from './fixtures';
import { createTestApp, TestCtx } from './helpers';

describe('Methodology: take groups off a program (e2e)', () => {
  let ctx: TestCtx;
  let c: Awaited<ReturnType<typeof buildCenter>>;
  let programId: string;
  let otherId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    c = await buildCenter(ctx);
    const http = ctx.http;
    programId = (await http().post('/api/programs').set(c.admin.auth).send({ name: 'WeDo', courseId: c.course.id, lessonsCount: 2 }).expect(201)).body.id;
    otherId = (await http().post('/api/programs').set(c.admin.auth).send({ name: 'Other', courseId: c.course.id, lessonsCount: 1 }).expect(201)).body.id;
    await http().post(`/api/programs/${programId}/assign`).set(c.admin.auth).send({ groupIds: [c.groupA.id] }).expect(201);
    await http().post(`/api/programs/${otherId}/assign`).set(c.admin.auth).send({ groupIds: [c.groupB.id] }).expect(201);
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('mentors cannot detach groups', async () => {
    await ctx.http().post(`/api/programs/${programId}/detach`).set(c.mentorA.auth).send({ groupIds: [c.groupA.id] }).expect(403);
  });

  it('detaches only groups that follow this program and writes an audit record', async () => {
    const res = await ctx
      .http()
      .post(`/api/programs/${programId}/detach`)
      .set(c.admin.auth)
      .send({ groupIds: [c.groupA.id, c.groupB.id] })
      .expect(201);
    expect(res.body.groups).toHaveLength(0);
    const rows: { id: string; program_id: string | null }[] = await ctx.ds.query(`SELECT id, program_id FROM groups WHERE id = ANY($1)`, [
      [c.groupA.id, c.groupB.id],
    ]);
    expect(rows.find((r) => r.id === c.groupA.id)?.program_id).toBeNull();
    // group B follows another program and keeps it
    expect(rows.find((r) => r.id === c.groupB.id)?.program_id).toBe(otherId);
    const [log] = await ctx.ds.query(`SELECT data FROM audit_logs WHERE action = 'program.detach' AND entity_id = $1`, [programId]);
    expect(log.data.groupIds).toEqual([c.groupA.id]);
  });

  it('rejects bad ids', async () => {
    await ctx.http().post(`/api/programs/${programId}/detach`).set(c.admin.auth).send({ groupIds: ['nope'] }).expect(400);
  });
});
