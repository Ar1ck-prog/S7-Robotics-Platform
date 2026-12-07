import { Contract, ContractStatus, Tariff, TariffType } from '../src/finance/finance.entities';
import { Role } from '../src/users/user.entity';
import { acceptInvite, buildCenter } from './fixtures';
import { asRole, createTestApp, TestCtx } from './helpers';

/** Handing accounts to imported families: one-time links instead of generated passwords; removing a child stops billing. */
describe('Parent access and removing a student (e2e)', () => {
  let ctx: TestCtx;
  let c: Awaited<ReturnType<typeof buildCenter>>;

  beforeAll(async () => {
    ctx = await createTestApp();
    c = await buildCenter(ctx);
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('lists parents with their children and progress; links go only to those who have not signed in', async () => {
    const http = ctx.http;
    const mentor = await asRole(ctx, Role.MENTOR);
    await http().get('/api/users/parent-access').set(mentor.auth).expect(403);
    await http().post('/api/users/parent-invites').set(mentor.auth).send({}).expect(403);

    let list = (await http().get('/api/users/parent-access').set(c.admin.auth).expect(200)).body;
    expect(list.map((p: { children: string[]; linkActive: boolean; status: string }) => [p.children, p.linkActive, p.status]).sort()).toEqual([
      [['Алихан Жумабаев'], true, 'invited'],
      [['Дана Ким'], true, 'invited'],
    ]);

    await acceptInvite(ctx, c.inviteA.url);
    // everyone left already has a working link
    expect((await http().post('/api/users/parent-invites').set(c.admin.auth).send({ onlyWithoutLink: true }).expect(201)).body).toEqual([]);

    const fresh = (await http().post('/api/users/parent-invites').set(c.admin.auth).send({}).expect(201)).body;
    expect(fresh).toHaveLength(1);
    expect(fresh[0]).toMatchObject({ children: ['Дана Ким'] });
    expect(fresh[0].url).toMatch(/\/invite\//);
    // the previous link of that parent stops working, the new one works
    await http()
      .get(`/api/auth/invite/${c.inviteB.url.split('/invite/')[1]}`)
      .expect(400);
    await http()
      .get(`/api/auth/invite/${fresh[0].url.split('/invite/')[1]}`)
      .expect(200);

    list = (await http().get('/api/users/parent-access').set(c.admin.auth).expect(200)).body;
    const signedIn = list.find((p: { children: string[] }) => p.children.includes('Алихан Жумабаев'));
    expect(signedIn).toMatchObject({ status: 'active', linkActive: false });
    expect(signedIn.invitedAt).toBeTruthy();
  });

  it('removing a student ends the enrollment and terminates open contracts', async () => {
    const tariffs = ctx.ds.getRepository(Tariff);
    const tariff = await tariffs.save(tariffs.create({ name: 'LEGO A', type: TariffType.MONTHLY, price: 1_700_000 }));
    const [link] = await ctx.ds.query(`SELECT parent_id AS "parentId" FROM parent_students WHERE student_id = $1`, [c.studentB.id]);
    const contracts = ctx.ds.getRepository(Contract);
    const contract = await contracts.save(
      contracts.create({
        number: 'S7-TEST-0001',
        parentId: link.parentId,
        studentId: c.studentB.id,
        tariffId: tariff.id,
        startDate: '2026-12-01',
        status: ContractStatus.ACTIVE,
      }),
    );

    const res = await ctx.http().delete(`/api/students/${c.studentB.id}`).set(c.admin.auth).expect(200);
    expect(res.body).toMatchObject({ ok: true, contractsTerminated: 1 });
    expect(await contracts.findOneByOrFail({ id: contract.id })).toMatchObject({
      status: ContractStatus.TERMINATED,
      terminationReason: 'Ученик удалён из CRM',
    });
    const [e] = await ctx.ds.query(`SELECT end_date, end_reason FROM group_enrollments WHERE student_id = $1`, [c.studentB.id]);
    expect(e.end_date).toBeTruthy();

    const list = (await ctx.http().get('/api/users/parent-access').set(c.admin.auth).expect(200)).body;
    expect(list.flatMap((p: { children: string[] }) => p.children)).not.toContain('Дана Ким');
  });
});
