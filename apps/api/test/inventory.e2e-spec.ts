import { buildCenter } from './fixtures';
import { createTestApp, TestCtx } from './helpers';

describe('Inventory (e2e)', () => {
  let ctx: TestCtx;
  let c: Awaited<ReturnType<typeof buildCenter>>;
  let otherBranch: { id: string };
  let kitId: string;
  let batteriesId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    c = await buildCenter(ctx);
    otherBranch = (await ctx.http().post('/api/branches').set(c.admin.auth).send({ name: 'Второй филиал' }).expect(201)).body;
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('admin puts things on record; the first move is written by itself', async () => {
    const kit = await ctx
      .http()
      .post('/api/inventory')
      .set(c.admin.auth)
      .send({ name: 'LEGO WeDo 2.0', category: 'kit', code: 'WD-01', branchId: c.branch.id, groupId: c.groupA.id, price: 9_500_000 })
      .expect(201);
    kitId = kit.body.id;
    expect(kit.body).toMatchObject({ quantity: 1, condition: 'ok', branchName: 'Главный филиал', groupName: c.groupA.name, low: false });
    const bat = await ctx
      .http()
      .post('/api/inventory')
      .set(c.admin.auth)
      .send({ name: 'Батарейки AA', category: 'spare', quantity: 10, minQuantity: 6, branchId: otherBranch.id })
      .expect(201);
    batteriesId = bat.body.id;
    const moves = await ctx.http().get(`/api/inventory/${kitId}/moves`).set(c.admin.auth).expect(200);
    expect(moves.body).toHaveLength(1);
    expect(moves.body[0]).toMatchObject({ kind: 'in', quantity: 1 });
  });

  it('moves change the stock and keep the history; impossible ones are refused', async () => {
    await ctx.http().post(`/api/inventory/${batteriesId}/moves`).set(c.admin.auth).send({ kind: 'out', quantity: 5, comment: 'В наборы' }).expect(201);
    const after = await ctx.http().get(`/api/inventory/${batteriesId}`).set(c.admin.auth).expect(200);
    expect(after.body).toMatchObject({ quantity: 5, low: true });
    await ctx.http().post(`/api/inventory/${batteriesId}/moves`).set(c.admin.auth).send({ kind: 'out', quantity: 50 }).expect(400);
    await ctx.http().post(`/api/inventory/${batteriesId}/moves`).set(c.admin.auth).send({ kind: 'in', quantity: 20 }).expect(201);
    await ctx.http().post(`/api/inventory/${batteriesId}/moves`).set(c.admin.auth).send({ kind: 'count', quantity: 24 }).expect(201);
    expect((await ctx.http().get(`/api/inventory/${batteriesId}`).set(c.admin.auth)).body).toMatchObject({ quantity: 24, low: false });

    const moved = await ctx.http().post(`/api/inventory/${kitId}/moves`).set(c.admin.auth).send({ kind: 'transfer', toBranchId: otherBranch.id, toGroupId: null }).expect(201);
    expect(moved.body.item).toMatchObject({ branchName: 'Второй филиал', groupId: null });
    await ctx.http().post(`/api/inventory/${kitId}/moves`).set(c.admin.auth).send({ kind: 'transfer', toBranchId: c.branch.id }).expect(201);

    const low = await ctx.http().get('/api/inventory?low=true').set(c.admin.auth).expect(200);
    expect(low.body).toEqual([]);
    const list = await ctx.http().get(`/api/inventory?branchId=${otherBranch.id}`).set(c.admin.auth).expect(200);
    expect(list.body.map((i: { name: string }) => i.name)).toEqual(['Батарейки AA']);
  });

  it('a mentor sees the stock of their branch without prices and reports a broken kit; admins get notified', async () => {
    const seen = await ctx.http().get('/api/inventory').set(c.mentorA.auth).expect(200);
    expect(seen.body.map((i: { id: string }) => i.id)).toEqual([kitId]);
    expect(seen.body[0].price).toBeUndefined();
    await ctx.http().post('/api/inventory').set(c.mentorA.auth).send({ name: 'x' }).expect(403);
    await ctx.http().get(`/api/inventory/${batteriesId}`).set(c.mentorA.auth).expect(403);

    await ctx
      .http()
      .post('/api/inventory/reports')
      .set(c.mentorA.auth)
      .send({ itemId: kitId, comment: 'Мотор не крутится, нет двух осей', broken: true })
      .expect(201);
    const item = await ctx.http().get(`/api/inventory/${kitId}`).set(c.admin.auth).expect(200);
    expect(item.body).toMatchObject({ condition: 'repair', openReports: 1 });
    const n = await ctx.ds.query(`SELECT title, body, link FROM notifications WHERE user_id = $1 AND type = 'inventory.report'`, [c.admin.user.id]);
    expect(n).toHaveLength(1);
    expect(n[0].body).toContain('Мотор не крутится');
    expect(n[0].link).toBe(`/admin/inventory?item=${kitId}`);

    const summary = await ctx.http().get('/api/inventory/summary').set(c.admin.auth).expect(200);
    expect(summary.body).toMatchObject({ needRepair: 1, openReports: 1, kitsOk: 0 });
    const main = summary.body.coverage.find((x: { branch: string }) => x.branch === 'Главный филиал');
    expect(main).toMatchObject({ kitsOk: 0, biggestGroup: 8, kitsNeeded: 4 });
  });

  it('fixing the kit closes the report; written-off things leave the list', async () => {
    await ctx.http().post(`/api/inventory/${kitId}/moves`).set(c.admin.auth).send({ kind: 'fixed', comment: 'Заменили мотор' }).expect(201);
    expect((await ctx.http().get('/api/inventory/reports').set(c.admin.auth)).body).toEqual([]);
    expect((await ctx.http().get(`/api/inventory/${kitId}`).set(c.admin.auth)).body).toMatchObject({ condition: 'ok', openReports: 0 });

    await ctx.http().post(`/api/inventory/${batteriesId}/moves`).set(c.admin.auth).send({ kind: 'write_off' }).expect(201);
    const list = await ctx.http().get('/api/inventory').set(c.admin.auth).expect(200);
    expect(list.body.map((i: { id: string }) => i.id)).toEqual([kitId]);
    const off = await ctx.http().get('/api/inventory?condition=written_off').set(c.admin.auth).expect(200);
    expect(off.body).toHaveLength(1);
    const audit = await ctx.ds.query(`SELECT action FROM audit_logs WHERE entity_id = $1 ORDER BY created_at`, [kitId]);
    expect(audit.map((a: { action: string }) => a.action)).toEqual(
      expect.arrayContaining(['inventory.create', 'inventory.transfer', 'inventory.report', 'inventory.fixed']),
    );
  });

  it('parents have no access', async () => {
    const { acceptInvite } = await import('./fixtures');
    const parent = await acceptInvite(ctx, c.inviteA.url);
    await ctx.http().get('/api/inventory').set(parent.auth).expect(403);
  });
});
