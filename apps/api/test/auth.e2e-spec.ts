import { Role, User, UserStatus } from '../src/users/user.entity';
import { asRole, createTestApp, createUser, login, TestCtx, uniquePhone } from './helpers';

describe('Auth, invitations, admin limit (e2e)', () => {
  let ctx: TestCtx;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('logs in by phone in any format and by email', async () => {
    const u = await createUser(ctx.ds, Role.MENTOR, { email: 'mentor.login@test.kz' });
    const d = u.phone.slice(2);
    const pretty = `8 ${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6, 8)} ${d.slice(8)}`;
    const r1 = await ctx.http().post('/api/auth/login').send({ login: pretty, password: 'Passw0rd!' }).expect(200);
    expect(r1.body.accessToken).toBeTruthy();
    expect(r1.body.user.passwordHash).toBeUndefined();
    expect(r1.headers['set-cookie'][0]).toMatch(/s7_refresh=.*HttpOnly/i);
    await ctx.http().post('/api/auth/login').send({ login: 'MENTOR.LOGIN@test.kz', password: 'Passw0rd!' }).expect(200);
  });

  it('rejects wrong password with a generic message and locks after repeated failures', async () => {
    const u = await createUser(ctx.ds, Role.PARENT);
    for (let i = 0; i < 4; i++) {
      const r = await ctx.http().post('/api/auth/login').send({ login: u.phone, password: 'nope' }).expect(401);
      expect(r.body.message).toBe('Неверный логин или пароль');
    }
    await ctx.http().post('/api/auth/login').send({ login: u.phone, password: 'nope' }).expect(401);
    // now locked even with the right password
    const locked = await ctx.http().post('/api/auth/login').send({ login: u.phone, password: 'Passw0rd!' }).expect(403);
    expect(locked.body.message).toMatch(/попыток/);
  });

  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const u = await createUser(ctx.ds, Role.PARENT);
    const r = await ctx.http().post('/api/auth/login').send({ login: u.phone, password: 'Passw0rd!' }).expect(200);
    const cookie1 = r.headers['set-cookie'][0].split(';')[0];
    const r2 = await ctx.http().post('/api/auth/refresh').set('Cookie', cookie1).expect(200);
    const cookie2 = r2.headers['set-cookie'][0].split(';')[0];
    expect(cookie2).not.toEqual(cookie1);
    // a parallel tab may reuse the old token within the grace window
    await ctx.http().post('/api/auth/refresh').set('Cookie', cookie1).expect(200);
    // after the grace window, reuse of a rotated token → 401 and the whole family is revoked
    await ctx.ds.query(`UPDATE refresh_tokens SET revoked_at = now() - interval '5 minutes' WHERE rotated = true`);
    await ctx.http().post('/api/auth/refresh').set('Cookie', cookie1).expect(401);
    await ctx.http().post('/api/auth/refresh').set('Cookie', cookie2).expect(401);
  });

  it('requires auth and enforces roles on the server', async () => {
    await ctx.http().get('/api/users').expect(401);
    const mentor = await asRole(ctx, Role.MENTOR);
    await ctx.http().get('/api/users').set(mentor.auth).expect(403);
    const parent = await asRole(ctx, Role.PARENT);
    await ctx.http().get('/api/settings').set(parent.auth).expect(403);
    await ctx.http().get('/api/settings/public').set(parent.auth).expect(200);
    await ctx.http().get('/api/audit').set(parent.auth).expect(403);
  });

  it('admin invites a parent; link works once; consent is required', async () => {
    const admin = await asRole(ctx, Role.ADMIN);
    const phone = uniquePhone();
    const created = await ctx.http().post('/api/users').set(admin.auth).send({ role: Role.PARENT, fullName: 'Айгерим Родитель', phone }).expect(201);
    expect(created.body.user.status).toBe(UserStatus.INVITED);
    const token = created.body.invite.url.split('/invite/')[1];

    const info = await ctx.http().get(`/api/auth/invite/${token}`).expect(200);
    expect(info.body).toMatchObject({ fullName: 'Айгерим Родитель', role: Role.PARENT, requiresConsent: true });

    // cannot log in before accepting
    await ctx.http().post('/api/auth/login').send({ login: phone, password: 'whatever1' }).expect(401);
    await ctx.http().post(`/api/auth/invite/${token}/accept`).send({ password: 'NewPass123' }).expect(400);
    const acc = await ctx.http().post(`/api/auth/invite/${token}/accept`).send({ password: 'NewPass123', consent: true }).expect(200);
    expect(acc.body.user.status).toBe(UserStatus.ACTIVE);
    expect(acc.body.user.consentAt).toBeTruthy();
    await ctx.http().post(`/api/auth/invite/${token}/accept`).send({ password: 'Again1234', consent: true }).expect(400);
    await ctx.http().post('/api/auth/login').send({ login: phone, password: 'NewPass123' }).expect(200);

    const audit = await ctx.http().get('/api/audit').query({ entityId: created.body.user.id }).set(admin.auth).expect(200);
    const actions = audit.body.items.map((a: { action: string }) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['user.create', 'user.invite', 'user.invite_accepted']));
  });

  it('expired invitation is rejected', async () => {
    const admin = await asRole(ctx, Role.ADMIN);
    const created = await ctx.http().post('/api/users').set(admin.auth).send({ role: Role.MENTOR, fullName: 'Ментор Тест', phone: uniquePhone() }).expect(201);
    const token = created.body.invite.url.split('/invite/')[1];
    await ctx.ds.query(`UPDATE user_invites SET expires_at = now() - interval '1 hour' WHERE user_id = $1`, [created.body.user.id]);
    await ctx.http().get(`/api/auth/invite/${token}`).expect(400);
  });

  it('blocking a user kills access immediately', async () => {
    const admin = await asRole(ctx, Role.ADMIN);
    const mentor = await asRole(ctx, Role.MENTOR);
    await ctx.http().get('/api/auth/me').set(mentor.auth).expect(200);
    await ctx.http().post(`/api/users/${mentor.user.id}/block`).set(admin.auth).expect(201);
    await ctx.http().get('/api/auth/me').set(mentor.auth).expect(401);
    await ctx.http().post('/api/auth/login').send({ login: mentor.user.phone, password: 'Passw0rd!' }).expect(403);
  });

  it('password reset link lets a user set a new password', async () => {
    const admin = await asRole(ctx, Role.ADMIN);
    const parent = await createUser(ctx.ds, Role.PARENT);
    const link = await ctx.http().post(`/api/users/${parent.id}/reset-password`).set(admin.auth).expect(201);
    expect(link.body.url).toContain('/reset/');
    const token = link.body.url.split('/reset/')[1];
    await ctx.http().post(`/api/auth/invite/${token}/accept`).send({ password: 'Brand-New-1' }).expect(200);
    await login(ctx, parent, 'Brand-New-1');
  });

  describe('admin limit', () => {
    beforeAll(async () => {
      // isolate: soft-delete all admins created by other tests
      await ctx.ds.query(`UPDATE users SET deleted_at = now() WHERE role = 'ADMIN'`);
    });

    it('default limit is 7 and the 8th admin cannot be created; raising the setting allows it', async () => {
      const root = await asRole(ctx, Role.ADMIN);
      const limit = await ctx.http().get('/api/users/admin-limit').set(root.auth).expect(200);
      expect(limit.body).toEqual({ current: 1, max: 7 });

      for (let i = 0; i < 6; i++) {
        await ctx
          .http()
          .post('/api/users')
          .set(root.auth)
          .send({ role: Role.ADMIN, fullName: `Админ ${i}`, phone: uniquePhone() })
          .expect(201);
      }
      const eighth = await ctx.http().post('/api/users').set(root.auth).send({ role: Role.ADMIN, fullName: 'Лишний', phone: uniquePhone() }).expect(409);
      expect(eighth.body.message).toMatch(/лимит администраторов \(7\)/);

      // promoting a mentor to admin is also blocked
      const m = await createUser(ctx.ds, Role.MENTOR);
      await ctx.http().patch(`/api/users/${m.id}`).set(root.auth).send({ role: Role.ADMIN }).expect(409);

      await ctx.http().patch('/api/settings').set(root.auth).send({ 'admins.maxActive': 8 }).expect(200);
      await ctx.http().post('/api/users').set(root.auth).send({ role: Role.ADMIN, fullName: 'Восьмой', phone: uniquePhone() }).expect(201);

      // invalid setting values are rejected
      await ctx.http().patch('/api/settings').set(root.auth).send({ 'admins.maxActive': 0 }).expect(400);
      await ctx.http().patch('/api/settings').set(root.auth).send({ 'unknown.key': 1 }).expect(400);
      await ctx.http().patch('/api/settings').set(root.auth).send({ 'admins.maxActive': 7 }).expect(200);
    });

    it('blocked admins free a slot; unblocking respects the limit', async () => {
      const admins: User[] = await ctx.ds.getRepository(User).find({ where: { role: Role.ADMIN } });
      const root = admins.find((a) => a.status === UserStatus.ACTIVE)!;
      const token = await login(ctx, root);
      const victim = admins.find((a) => a.id !== root.id)!;
      await ctx
        .http()
        .post(`/api/users/${victim.id}/block`)
        .set({ Authorization: `Bearer ${token}` })
        .expect(201);
      // 7 left (8 - 1) with limit 7 → unblocking would make 8
      await ctx
        .http()
        .post(`/api/users/${victim.id}/unblock`)
        .set({ Authorization: `Bearer ${token}` })
        .expect(409);
    });
  });
});
