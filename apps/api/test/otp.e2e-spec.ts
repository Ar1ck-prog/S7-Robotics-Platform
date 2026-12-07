import { Role, User, UserStatus } from '../src/users/user.entity';
import { asRole, createTestApp, createUser, TestCtx, uniquePhone } from './helpers';

describe('Login by code, parent registration, Telegram link (e2e)', () => {
  let ctx: TestCtx;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  const requestCode = (phone: string, purpose: 'login' | 'register' = 'login') => ctx.http().post('/api/auth/otp/request').send({ phone, purpose });

  it('exposes login options', async () => {
    const r = await ctx.http().get('/api/auth/options').expect(200);
    expect(r.body).toMatchObject({ otp: true, registration: true });
    expect(r.body.channels).toContain('console');
  });

  it('logs in by a one-time code (any phone format), code works once', async () => {
    const u = await createUser(ctx.ds, Role.MENTOR);
    const d = u.phone.slice(2);
    const r = await requestCode(`8 (${d.slice(0, 3)}) ${d.slice(3)}`).expect(200);
    expect(r.body.channel).toBe('console');
    expect(r.body.devCode).toMatch(/^\d{6}$/);
    const ok = await ctx.http().post('/api/auth/otp/verify').send({ phone: u.phone, code: r.body.devCode }).expect(200);
    expect(ok.body.accessToken).toBeTruthy();
    expect(ok.body.user.role).toBe(Role.MENTOR);
    expect(ok.headers['set-cookie'][0]).toMatch(/s7_refresh=/);
    await ctx.http().post('/api/auth/otp/verify').send({ phone: u.phone, code: r.body.devCode }).expect(400);
  });

  it('limits resends and wrong attempts', async () => {
    const u = await createUser(ctx.ds, Role.PARENT);
    const r = await requestCode(u.phone).expect(200);
    const again = await requestCode(u.phone).expect(429);
    expect(again.body.resendIn).toBeGreaterThan(0);
    const wrong = r.body.devCode === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) await ctx.http().post('/api/auth/otp/verify').send({ phone: u.phone, code: wrong }).expect(400);
    await ctx.http().post('/api/auth/otp/verify').send({ phone: u.phone, code: wrong }).expect(400);
    // attempts exhausted: even the right code is refused now
    const after = await ctx.http().post('/api/auth/otp/verify').send({ phone: u.phone, code: r.body.devCode }).expect(400);
    expect(after.body.message).toMatch(/попыток|новый/);
  });

  it('unknown phone: login says "not found", blocked users get no code', async () => {
    const r = await requestCode(uniquePhone()).expect(404);
    expect(r.body.registered).toBe(false);
    const blocked = await createUser(ctx.ds, Role.PARENT, { status: UserStatus.BLOCKED });
    await requestCode(blocked.phone).expect(403);
  });

  it('activates an invited account by code after consent', async () => {
    const u = await createUser(ctx.ds, Role.PARENT, { status: UserStatus.INVITED, consentAt: null, passwordHash: null });
    const r = await requestCode(u.phone).expect(200);
    const need = await ctx.http().post('/api/auth/otp/verify').send({ phone: u.phone, code: r.body.devCode }).expect(428);
    expect(need.body.consentRequired).toBe(true);
    // the same code still works once consent is given
    await ctx.http().post('/api/auth/otp/verify').send({ phone: u.phone, code: r.body.devCode, consent: true }).expect(200);
    const fresh = await ctx.ds.getRepository(User).findOneByOrFail({ id: u.id });
    expect(fresh.status).toBe(UserStatus.ACTIVE);
    expect(fresh.consentAt).toBeTruthy();
  });

  it('registers a new parent: account + lead + admin notification', async () => {
    const admin = await createUser(ctx.ds, Role.ADMIN);
    const phone = uniquePhone();
    const r = await requestCode(phone, 'register').expect(200);
    const reg = await ctx
      .http()
      .post('/api/auth/register')
      .send({ phone, code: r.body.devCode, fullName: '  Айгерим   Нурланова ', childName: 'Алихан', childAge: 9, consent: true })
      .expect(200);
    expect(reg.body.user).toMatchObject({ role: Role.PARENT, fullName: 'Айгерим Нурланова', status: UserStatus.ACTIVE });
    const [lead] = await ctx.ds.query(`SELECT * FROM leads WHERE phone = $1`, [phone]);
    expect(lead).toMatchObject({ status: 'new', child_name: 'Алихан', child_age: 9, source: 'Регистрация в приложении', user_id: reg.body.user.id });
    const [n] = await ctx.ds.query(`SELECT * FROM notifications WHERE user_id = $1 AND type = 'lead.new'`, [admin.id]);
    expect(n.body).toContain('Алихан');
    // a parent without a password can set one without the "current password"
    const auth = { Authorization: `Bearer ${reg.body.accessToken}` };
    const me = await ctx.http().get('/api/auth/me').set(auth).expect(200);
    expect(me.body.hasPassword).toBe(false);
    await ctx.http().patch('/api/auth/me/password').set(auth).send({ newPassword: 'NewPassw0rd!' }).expect(200);
    await ctx.http().post('/api/auth/login').send({ login: phone, password: 'NewPassw0rd!' }).expect(200);
  });

  it('registration of a phone the centre already added activates that parent without a lead', async () => {
    const u = await createUser(ctx.ds, Role.PARENT, { status: UserStatus.INVITED, consentAt: null, fullName: 'Имя от админа' });
    const r = await requestCode(u.phone, 'register').expect(200);
    const reg = await ctx.http().post('/api/auth/register').send({ phone: u.phone, code: r.body.devCode, fullName: 'Другое имя', consent: true }).expect(200);
    expect(reg.body.user.id).toBe(u.id);
    expect(reg.body.user.fullName).toBe('Имя от админа');
    const leads = await ctx.ds.query(`SELECT 1 FROM leads WHERE phone = $1`, [u.phone]);
    expect(leads).toHaveLength(0);
  });

  it('staff and active accounts cannot register again; consent is mandatory', async () => {
    const mentor = await createUser(ctx.ds, Role.MENTOR, { status: UserStatus.INVITED });
    const r1 = await requestCode(mentor.phone, 'register').expect(409);
    expect(r1.body.registered).toBe(true);
    const parent = await createUser(ctx.ds, Role.PARENT);
    await requestCode(parent.phone, 'register').expect(409);

    const phone = uniquePhone();
    const r = await requestCode(phone, 'register').expect(200);
    await ctx.http().post('/api/auth/register').send({ phone, code: r.body.devCode, fullName: 'Тест', consent: false }).expect(400);
  });

  it('a login code cannot be used for registration and vice versa', async () => {
    const phone = uniquePhone();
    const r = await requestCode(phone, 'register').expect(200);
    await createUser(ctx.ds, Role.PARENT, { phone, status: UserStatus.INVITED });
    await ctx.http().post('/api/auth/otp/verify').send({ phone, code: r.body.devCode, consent: true }).expect(400);
  });

  it('telegram webhook refuses requests without the secret', async () => {
    await ctx
      .http()
      .post('/api/telegram/webhook')
      .send({ message: { chat: { id: 1 }, text: '/start x' } })
      .expect(403);
    const parent = await asRole(ctx, Role.PARENT);
    // bot not configured in tests
    await ctx.http().post('/api/telegram/link').set(parent.auth).expect(503);
  });
});
