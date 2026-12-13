import { issueSetupLinks } from '../src/auth/setup-links';
import { Role, User, UserStatus } from '../src/users/user.entity';
import { createTestApp, createUser, TestCtx } from './helpers';

/** First start on a new server: admins get personal links and enter their own phone, email and password. */
describe('Admin setup links (e2e)', () => {
  let ctx: TestCtx;
  const tokenOf = (url: string) => url.split('/invite/')[1];

  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('a placeholder admin sets their own phone and email through the link and signs in with them', async () => {
    const taken = await createUser(ctx.ds, Role.ADMIN);
    const users = ctx.ds.getRepository(User);
    const placeholder = await users.save(users.create({ role: Role.ADMIN, fullName: 'Дарий Тулешев', phone: '+70000000104', status: UserStatus.INVITED }));
    await createUser(ctx.ds, Role.MENTOR, { fullName: 'Расул', phone: '+70000000002', status: UserStatus.INVITED, passwordHash: null });

    const links = await issueSetupLinks(ctx.ds, { appUrl: 'https://crm.s7.kz/' });
    expect(links.map((l) => l.fullName)).toEqual(['Дарий Тулешев']);
    expect(links[0].url).toMatch(/^https:\/\/crm\.s7\.kz\/invite\//);
    expect(links[0].needsPhone).toBe(true);
    const token = tokenOf(links[0].url);

    const info = await ctx.http().get(`/api/auth/invite/${token}`).expect(200);
    expect(info.body).toMatchObject({ purpose: 'invite', fullName: 'Дарий Тулешев', phone: null, needsPhone: true });

    const accept = (body: object) => ctx.http().post(`/api/auth/invite/${token}/accept`).send({ password: 'Darii2026!', consent: true, ...body });
    expect((await accept({}).expect(400)).body.message).toContain('номер');
    expect((await accept({ phone: taken.phone }).expect(400)).body.message).toContain('занят');
    expect((await accept({ phone: '+7 000 000 11 22' }).expect(400)).body.message).toContain('формате');
    await accept({ phone: '8 (707) 555 12 34', email: 'Darii@Mail.kz' }).expect(200);

    const fresh = await users.findOneByOrFail({ id: placeholder.id });
    expect(fresh).toMatchObject({ phone: '+77075551234', email: 'darii@mail.kz', status: UserStatus.ACTIVE });
    await ctx.http().post('/api/auth/login').send({ login: '+77075551234', password: 'Darii2026!' }).expect(200);
    await ctx.http().post('/api/auth/login').send({ login: 'darii@mail.kz', password: 'Darii2026!' }).expect(200);
    // the link works once
    await accept({ phone: '+77075551234' }).expect(400);
    const audit = await ctx.ds.query(`SELECT action, actor_name AS "actorName" FROM audit_logs WHERE entity_id = $1 AND action LIKE 'user.invite%' ORDER BY created_at`, [placeholder.id]);
    expect(audit.map((a: { action: string }) => a.action)).toEqual(['user.invite', 'user.invite_accepted']);
    expect(audit[0].actorName).toBe('db:admin-links');
  });

  it('active people get links only with --all; mentors only with --mentors; a new link replaces the old one', async () => {
    expect(await issueSetupLinks(ctx.ds, { appUrl: 'http://x', names: ['Дарий'] })).toEqual([]);
    const again = await issueSetupLinks(ctx.ds, { appUrl: 'http://x', names: ['Дарий'], all: true });
    expect(again).toHaveLength(1);
    expect(again[0].needsPhone).toBe(false);
    const info = await ctx.http().get(`/api/auth/invite/${tokenOf(again[0].url)}`).expect(200);
    expect(info.body).toMatchObject({ phone: '+77075551234', email: 'darii@mail.kz', needsPhone: false });

    const mentors = await issueSetupLinks(ctx.ds, { appUrl: 'http://x', mentors: true, names: ['Расул'] });
    expect(mentors.map((l) => [l.fullName, l.role])).toEqual([['Расул', Role.MENTOR]]);
    const newer = await issueSetupLinks(ctx.ds, { appUrl: 'http://x', mentors: true, names: ['Расул'] });
    await ctx.http().get(`/api/auth/invite/${tokenOf(mentors[0].url)}`).expect(400);
    await ctx.http().get(`/api/auth/invite/${tokenOf(newer[0].url)}`).expect(200);
  });
  it('covers every administrator kind: the head admin (SUPER_ADMIN) and branch admins too', async () => {
    const users = ctx.ds.getRepository(User);
    await users.save(users.create({ role: Role.SUPER_ADMIN, fullName: 'Главный Тест', phone: '+77010000901', status: UserStatus.INVITED }));
    await users.save(users.create({ role: Role.BRANCH_ADMIN, fullName: 'Филиальный Тест', phone: '+77010000902', status: UserStatus.INVITED }));
    const links = await issueSetupLinks(ctx.ds, { appUrl: 'http://x', names: ['Тест'] });
    expect(links.map((l) => l.role).sort()).toEqual([Role.BRANCH_ADMIN, Role.SUPER_ADMIN].sort());
  });
});
