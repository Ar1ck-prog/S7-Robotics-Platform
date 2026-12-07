import { Role } from '../src/users/user.entity';
import { buildCenter } from './fixtures';
import { asRole, createTestApp, TestCtx, uniquePhone } from './helpers';

/** The real-centre features: positions, interface language, several branches, partners' shares. */
describe('Centre: positions, language, branches, partners (e2e)', () => {
  let ctx: TestCtx;
  let c: Awaited<ReturnType<typeof buildCenter>>;

  beforeAll(async () => {
    ctx = await createTestApp();
    c = await buildCenter(ctx);
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('admins are invited with a position, which can be edited and cleared', async () => {
    const r = await ctx
      .http()
      .post('/api/users')
      .set(c.admin.auth)
      .send({ role: 'ADMIN', fullName: 'Батырхан Амантай', position: '  Генеральный директор (CEO) ', phone: uniquePhone() })
      .expect(201);
    expect(r.body.user.position).toBe('Генеральный директор (CEO)');
    const id = r.body.user.id;
    await ctx.http().patch(`/api/users/${id}`).set(c.admin.auth).send({ position: 'Партнёр' }).expect(200);
    const list = await ctx.http().get('/api/users').query({ role: 'ADMIN', pageSize: 50 }).set(c.admin.auth).expect(200);
    expect(list.body.items.find((u: { id: string }) => u.id === id).position).toBe('Партнёр');
    await ctx.http().patch(`/api/users/${id}`).set(c.admin.auth).send({ position: null }).expect(200);
    await ctx
      .http()
      .patch(`/api/users/${id}`)
      .set(c.admin.auth)
      .send({ position: 'x'.repeat(121) })
      .expect(400);
  });

  it('everyone keeps their interface language in the profile', async () => {
    const parent = await asRole(ctx, Role.PARENT);
    await ctx.http().patch('/api/users/me').set(parent.auth).send({ locale: 'kk' }).expect(200);
    expect((await ctx.http().get('/api/auth/me').set(parent.auth).expect(200)).body.locale).toBe('kk');
    await ctx.http().patch('/api/users/me').set(parent.auth).send({ locale: 'de' }).expect(400);
  });

  it('students and groups filter by branch', async () => {
    const other = (await ctx.http().post('/api/branches').set(c.admin.auth).send({ name: 'S7 Robotics · Space School' }).expect(201)).body;
    const inMain = await ctx.http().get('/api/students').query({ branchId: c.branch.id }).set(c.admin.auth).expect(200);
    expect(inMain.body.total).toBe(2);
    const inOther = await ctx.http().get('/api/students').query({ branchId: other.id }).set(c.admin.auth).expect(200);
    expect(inOther.body.total).toBe(0);
    const groups = await ctx.http().get('/api/groups').query({ branchId: other.id }).set(c.admin.auth).expect(200);
    expect(groups.body.items).toHaveLength(0);
    await ctx.http().get('/api/students').query({ branchId: 'nope' }).set(c.admin.auth).expect(400);
  });

  it("partners' shares: validated, shown on the whole-centre dashboard only, never to mentors", async () => {
    const period = `${new Date().toISOString().slice(0, 7)}-01`;
    expect((await ctx.http().get('/api/dashboard').query({ period }).set(c.admin.auth).expect(200)).body.partners).toBeNull();

    const shares = [
      { name: 'Батырхан Амантай', userId: c.admin.user.id, percent: 25 },
      { name: 'Бегболат Бегберген', userId: null, percent: 20 },
    ];
    await ctx
      .http()
      .patch('/api/settings')
      .set(c.admin.auth)
      .send({ 'partners.shares': [...shares, { name: 'Ещё', userId: null, percent: 60 }] })
      .expect(400);
    await ctx.http().patch('/api/settings').set(c.admin.auth).send({ 'partners.shares': shares }).expect(200);

    const d = (await ctx.http().get('/api/dashboard').query({ period }).set(c.admin.auth).expect(200)).body;
    expect(d.partners.map((p: { percent: number }) => p.percent)).toEqual([25, 20]);
    const base = Math.max(0, d.money.profit);
    expect(d.partners[0].amount).toBe(Math.round(base * 0.25));
    // a branch's profit is not what partners split
    expect((await ctx.http().get('/api/dashboard').query({ period, branchId: c.branch.id }).set(c.admin.auth).expect(200)).body.partners).toBeNull();
    await ctx.http().get('/api/dashboard').query({ period }).set(c.mentorA.auth).expect(403);
    const pub = (await ctx.http().get('/api/settings/public').set(c.mentorA.auth).expect(200)).body;
    expect(pub['partners.shares']).toBeUndefined();
  });
});
