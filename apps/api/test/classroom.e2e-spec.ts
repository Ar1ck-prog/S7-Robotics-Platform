import sharp from 'sharp';
import { io, Socket } from 'socket.io-client';
import { localDate, localTime } from '../src/common/time';
import { StorageService } from '../src/storage/storage.service';
import { Role } from '../src/users/user.entity';
import { buildCenter } from './fixtures';
import { asRole, createTestApp, TestCtx } from './helpers';

function slot(hoursFromNow: number) {
  const d = new Date(Date.now() + hoursFromNow * 3600_000);
  d.setUTCMinutes(Math.ceil(d.getUTCMinutes() / 5) * 5, 0, 0);
  return { date: localDate(d), startTime: localTime(d) };
}

const next = <T>(s: Socket, event: string) => new Promise<T>((resolve) => s.once(event, resolve));

describe('Classroom: tablets follow the mentor (e2e)', () => {
  let ctx: TestCtx;
  let c: Awaited<ReturnType<typeof buildCenter>>;
  let url: string;
  let tabletId: string;
  let tabletToken: string;
  let materialId: string;
  let lessonId: string;
  const sockets: Socket[] = [];
  const connect = (auth: object) => {
    const s = io(`${url}/classroom`, { path: '/socket.io', transports: ['websocket'], auth, forceNew: true });
    sockets.push(s);
    return s;
  };

  beforeAll(async () => {
    ctx = await createTestApp();
    await ctx.app.listen(0);
    url = await ctx.app.getUrl();
    url = url.replace('[::1]', '127.0.0.1');
    c = await buildCenter(ctx);
    const http = ctx.http;
    const program = (await http().post('/api/programs').set(c.admin.auth).send({ name: 'WeDo', courseId: c.course.id, lessonsCount: 2 }).expect(201)).body;
    await http()
      .post(`/api/programs/${program.id}/assign`)
      .set(c.admin.auth)
      .send({ groupIds: [c.groupA.id] })
      .expect(201);
    lessonId = (
      await http()
        .post('/api/lessons')
        .set(c.admin.auth)
        .send({ groupId: c.groupA.id, ...slot(1), durationMin: 90 })
        .expect(201)
    ).body.id;
    const png = await sharp({ create: { width: 640, height: 360, channels: 3, background: '#1E9BE6' } })
      .png()
      .toBuffer();
    materialId = (
      await http().post(`/api/methodology/lessons/${program.lessons[0].id}/materials`).set(c.admin.auth).attach('file', png, '01 Инструкция.png').expect(201)
    ).body.id;
    const [row] = await ctx.ds.query(`SELECT original_key FROM materials WHERE id = $1`, [materialId]);
    const prefix = row.original_key.replace(/\/[^/]+$/, '') + '/out';
    await ctx.app.get(StorageService).put(`${prefix}/p/1.webp`, await sharp(png).webp().toBuffer(), 'image/webp');
    await ctx.ds.query(`UPDATE materials SET status = 'ready', pages = 1, output_prefix = $2 WHERE id = $1`, [materialId, prefix]);
  });
  afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await ctx.app.close();
  });

  it('only admins add tablets; parents see nothing', async () => {
    await ctx.http().post('/api/classroom/tablets').set(c.mentorA.auth).send({ name: 'Планшет 1' }).expect(403);
    const parent = await asRole(ctx, Role.PARENT);
    await ctx.http().get('/api/classroom/tablets').set(parent.auth).expect(403);
    const t = await ctx.http().post('/api/classroom/tablets').set(c.admin.auth).send({ name: 'Планшет 1' }).expect(201);
    tabletId = t.body.id;
    expect(t.body).toMatchObject({ name: 'Планшет 1', paired: false, online: false });
    expect(t.body.tokenHash).toBeUndefined();
    const list = await ctx.http().get('/api/classroom/tablets').set(c.mentorA.auth).expect(200);
    expect(list.body.map((x: { id: string }) => x.id)).toEqual([tabletId]);
  });

  it('a tablet pairs once with a 6-digit code', async () => {
    const { body } = await ctx.http().post(`/api/classroom/tablets/${tabletId}/pair-code`).set(c.admin.auth).expect(201);
    expect(body.code).toMatch(/^\d{6}$/);
    const wrong = body.code === '000000' ? '111111' : '000000';
    await ctx.http().post('/api/classroom/device/pair').send({ code: wrong }).expect(400);
    const ok = await ctx.http().post('/api/classroom/device/pair').send({ code: body.code }).expect(201);
    tabletToken = ok.body.token;
    // single use
    await ctx.http().post('/api/classroom/device/pair').send({ code: body.code }).expect(400);
    const me = await ctx.http().get('/api/classroom/device/me').set('X-Tablet-Token', tabletToken).expect(200);
    expect(me.body).toMatchObject({ id: tabletId, name: 'Планшет 1', screen: { type: 'idle' } });
    await ctx.http().get('/api/classroom/device/me').set('X-Tablet-Token', 'nope').expect(401);
  });

  it('the mentor sees the tablet online and the tablet gets every command in realtime', async () => {
    const staff = connect({ token: c.mentorA.token });
    await next(staff, 'connect');
    const online = next<{ id: string; online: boolean }>(staff, 'tablet');
    const tablet = connect({ tablet: tabletToken });
    await next(tablet, 'screen');
    expect(await online).toEqual({ id: tabletId, online: true });
    const list = await ctx.http().get('/api/classroom/tablets').set(c.mentorA.auth).expect(200);
    expect(list.body[0].online).toBe(true);

    // nothing goes anywhere until the mentor takes tablets for the group
    await ctx.http().post('/api/classroom/show').set(c.mentorA.auth).send({ type: 'message', text: 'Рано' }).expect(400);
    await ctx.http().post('/api/classroom/show').set(c.mentorA.auth).send({ type: 'message', text: 'Рано', tabletIds: [tabletId] }).expect(400);
    await ctx.http().post('/api/classroom/take').set(c.mentorA.auth).send({ tabletIds: [tabletId], groupId: c.groupA.id }).expect(200);

    const got = next<{ type: string; text: string; seq: number }>(tablet, 'screen');
    await ctx.http().post('/api/classroom/show').set(c.mentorA.auth).send({ type: 'message', text: 'Смотрим на ментора' }).expect(201);
    expect(await got).toMatchObject({ type: 'message', text: 'Смотрим на ментора', seq: 1 });

    const app = next<{ type: string; app: string }>(tablet, 'screen');
    await ctx.http().post('/api/classroom/show').set(c.mentorA.auth).send({ type: 'app', app: 'wedo' }).expect(201);
    expect(await app).toMatchObject({ type: 'app', app: 'wedo', title: 'WeDo 2.0' });
    const ev3 = await ctx.http().post('/api/classroom/show').set(c.mentorA.auth).send({ type: 'app', app: 'ev3' }).expect(201);
    expect(ev3.body.ok).toBe(true);
  });

  it('rejects unsafe links and unknown apps', async () => {
    await ctx.http().post('/api/classroom/show').set(c.mentorA.auth).send({ type: 'link', url: 'javascript:alert(1)' }).expect(400);
    await ctx.http().post('/api/classroom/show').set(c.mentorA.auth).send({ type: 'app', app: 'tiktok' }).expect(400);
    await ctx.http().post('/api/classroom/show').set(c.mentorA.auth).send({ type: 'link', url: 'https://spike.legoeducation.com/' }).expect(201);
  });

  it('methodology goes to the tablets as watermarked pages, under the mentor’s lesson rules', async () => {
    // a mentor must name their lesson (methodology is released per lesson)
    await ctx.http().post('/api/classroom/show').set(c.mentorA.auth).send({ type: 'material', source: 'methodology', id: materialId }).expect(403);
    await ctx
      .http()
      .post('/api/classroom/show')
      .set(c.mentorA.auth)
      .send({ type: 'material', source: 'methodology', id: materialId, groupLessonId: lessonId })
      .expect(201);

    const s = await ctx.http().get('/api/classroom/device/session').set('X-Tablet-Token', tabletToken).expect(200);
    expect(s.body).toMatchObject({ kind: 'image', pages: 1 });
    const page = await ctx.http().get(s.body.urls[0]).expect(200);
    expect(page.headers['content-type']).toContain('image/webp');
    expect(page.headers['cache-control']).toContain('no-store');

    // the mentor clears the screens: yesterday's links stop working
    await ctx.http().post('/api/classroom/show').set(c.mentorA.auth).send({ type: 'idle' }).expect(201);
    await ctx.http().get(s.body.urls[0]).expect(403);
  });

  it('an uploaded file is shown the same way; other mentors cannot use it', async () => {
    const png = await sharp({ create: { width: 320, height: 200, channels: 3, background: '#F5C400' } })
      .png()
      .toBuffer();
    const up = await ctx.http().post('/api/classroom/files').set(c.mentorA.auth).attach('file', png, 'Сборка робота.png').expect(201);
    expect(up.body).toMatchObject({ title: 'Сборка робота', kind: 'image', status: 'pending' });
    await ctx.http().post('/api/classroom/show').set(c.mentorA.auth).send({ type: 'material', source: 'upload', id: up.body.id }).expect(400);
    await ctx.app.get(StorageService).put(`classroom/${up.body.id}/out/p/1.webp`, await sharp(png).webp().toBuffer(), 'image/webp');
    await ctx.ds.query(`UPDATE class_files SET status = 'ready', pages = 1, output_prefix = $2 WHERE id = $1`, [up.body.id, `classroom/${up.body.id}/out`]);

    const other = await asRole(ctx, Role.MENTOR);
    await ctx.http().post('/api/classroom/show').set(other.auth).send({ type: 'material', source: 'upload', id: up.body.id }).expect(404);
    await ctx.http().post('/api/classroom/show').set(c.mentorA.auth).send({ type: 'material', source: 'upload', id: up.body.id }).expect(201);
    const s = await ctx.http().get('/api/classroom/device/session').set('X-Tablet-Token', tabletToken).expect(200);
    await ctx.http().get(s.body.urls[0]).expect(200);
    const audit = await ctx.ds.query(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'classroom.show'`);
    expect(audit[0].n).toBeGreaterThan(0);
  });

  it('the timer runs beside the screen: nothing switches, the next screen keeps it, zero stops it', async () => {
    const tablet = sockets.find((s) => (s.auth as { tablet?: string }).tablet)!;
    const me = async () => (await ctx.http().get('/api/classroom/device/me').set('X-Tablet-Token', tabletToken).expect(200)).body;
    const before = await me();
    const got = next<{ timer: { seconds: number }; now: string }>(tablet, 'timer');
    await ctx.http().post('/api/classroom/timer').set(c.mentorA.auth).send({ seconds: 600 }).expect(200);
    expect((await got).timer.seconds).toBe(600);
    const after = await me();
    expect(after.screen).toMatchObject({ type: before.screen.type, seq: before.screen.seq, at: before.screen.at, timer: { seconds: 600 } });
    expect(Math.abs(Date.parse(after.now) - Date.now())).toBeLessThan(5000);

    await ctx.http().post('/api/classroom/show').set(c.mentorA.auth).send({ type: 'message', text: 'Собираем' }).expect(201);
    expect((await me()).screen).toMatchObject({ type: 'message', timer: { seconds: 600 } });
    await ctx.http().post('/api/classroom/timer').set(c.mentorA.auth).send({ seconds: 0 }).expect(200);
    expect((await me()).screen.timer).toBeUndefined();
    await ctx.http().post('/api/classroom/timer').set(c.mentorA.auth).send({ seconds: -5 }).expect(400);
  });

  it('the tablet tells its battery and calls the mentor; the mentor lowers the hand', async () => {
    const tablet = sockets.find((s) => (s.auth as { tablet?: string }).tablet)!;
    const post = (path: string, body: object, token = tabletToken) => ctx.http().post(`/api/classroom/device/${path}`).set('X-Tablet-Token', token).send(body);
    await post('status', { battery: 15, charging: false, app: '1.2.0', front: 'ev3', wedo: true, spike: false, ev3: true, extra: 'x' }).expect(200);
    await post('status', { battery: 400 }).expect(400);
    await post('status', { battery: 50 }, 'nope').expect(401);
    await post('hand', { up: true }).expect(200);
    const seen = async () => (await ctx.http().get('/api/classroom/tablets').set(c.mentorA.auth).expect(200)).body[0];
    const t = await seen();
    expect(t.info).toEqual({ battery: 15, charging: false, app: '1.2.0', front: 'ev3', wedo: true, spike: false, ev3: true });
    expect(t.hand).toEqual(expect.any(String));

    const down = next<{ up: boolean }>(tablet, 'hand');
    await ctx.http().post(`/api/classroom/tablets/${tabletId}/hand-down`).set(c.mentorA.auth).expect(200);
    expect(await down).toEqual({ up: false });
    expect((await seen()).hand).toBeNull();
  });

  it('commands reach the tablets that are online; unknown ones and strangers are refused', async () => {
    const tablet = sockets.find((s) => (s.auth as { tablet?: string }).tablet)!;
    const got = next<object>(tablet, 'command');
    const r = await ctx.http().post('/api/classroom/command').set(c.mentorA.auth).send({ command: 'volume', value: 40 }).expect(200);
    expect(r.body).toEqual({ ok: true, online: 1 });
    expect(await got).toEqual({ command: 'volume', value: 40 });
    await ctx.http().post('/api/classroom/command').set(c.mentorA.auth).send({ command: 'volume' }).expect(400);
    await ctx.http().post('/api/classroom/command').set(c.mentorA.auth).send({ command: 'wipe' }).expect(400);
    const parent = await asRole(ctx, Role.PARENT);
    await ctx.http().post('/api/classroom/command').set(parent.auth).send({ command: 'find' }).expect(403);
    await ctx.http().post('/api/classroom/timer').set(parent.auth).send({ seconds: 60 }).expect(403);
  });

  it('two groups at once: a mentor controls only the tablets taken for their group', async () => {
    const add = async (name: string) => (await ctx.http().post('/api/classroom/tablets').set(c.admin.auth).send({ name }).expect(201)).body.id as string;
    const [t2, t3] = [await add('Планшет 2'), await add('Планшет 3')];
    const b = await asRole(ctx, Role.MENTOR);
    const post = (who: { auth: Record<string, string> }, path: string, body: object) => ctx.http().post(`/api/classroom/${path}`).set(who.auth).send(body);
    const tile = async (who: { auth: Record<string, string> }, id: string) =>
      (await ctx.http().get('/api/classroom/tablets').set(who.auth).expect(200)).body.find((x: { id: string }) => x.id === id);

    await post(c.mentorA, 'show', { type: 'message', text: 'Группа А' }).expect(201);
    await post(b, 'take', { tabletIds: [t2] }).expect(200);
    expect((await tile(b, tabletId)).hold).toMatchObject({ mine: false, groupId: c.groupA.id, group: expect.any(String), by: expect.any(String) });
    expect((await tile(b, t2)).hold).toMatchObject({ mine: true, groupId: null, group: null });
    expect((await tile(b, t3)).hold).toBeNull();

    // without a list — only their own tablets
    expect((await post(b, 'show', { type: 'app', app: 'spike' }).expect(201)).body.tablets).toBe(1);
    expect((await tile(b, tabletId)).screen).toMatchObject({ type: 'message', text: 'Группа А' });
    // a list with somebody else's tablet is refused as a whole
    await post(b, 'show', { type: 'idle', tabletIds: [t2, tabletId] }).expect(409);
    await post(b, 'timer', { seconds: 60, tabletIds: [tabletId] }).expect(409);
    await post(b, 'command', { command: 'sleep', tabletIds: [tabletId] }).expect(409);
    await ctx.http().post(`/api/classroom/tablets/${tabletId}/hand-down`).set(b.auth).expect(409);
    await post(b, 'command', { command: 'find', tabletIds: [t3] }).expect(200); // free
    expect((await tile(b, t2)).screen).toMatchObject({ type: 'app', app: 'spike' });

    // taking is all or nothing, a busy tablet only on purpose
    await post(b, 'take', { tabletIds: [t3, tabletId] }).expect(409);
    expect((await tile(b, t3)).hold).toBeNull();
    // giving back does not touch the tablets of others
    expect((await post(b, 'release', { tabletIds: [tabletId] }).expect(200)).body.tablets).toBe(0);
    await post(b, 'take', { tabletIds: [tabletId], takeOver: [tabletId] }).expect(200);
    expect((await tile(c.mentorA, tabletId)).hold.mine).toBe(false);
    expect((await tile(c.mentorA, tabletId)).screen.type).toBe('idle'); // nothing of the previous group is left
    await post(c.mentorA, 'show', { type: 'message', text: 'Поздно' }).expect(400);

    // the end of the lesson clears the screens and frees the tablets
    await post(b, 'timer', { seconds: 600 }).expect(200);
    expect((await post(b, 'release', {}).expect(200)).body.tablets).toBe(2);
    for (const id of [tabletId, t2]) {
      const t = await tile(b, id);
      expect(t.hold).toBeNull();
      expect(t.screen.type).toBe('idle');
      expect(t.screen.timer).toBeUndefined();
    }
  });

  it('forgotten tablets become free by themselves, using them keeps them', async () => {
    const b = await asRole(ctx, Role.MENTOR);
    const take = (who: { auth: Record<string, string> }) => ctx.http().post('/api/classroom/take').set(who.auth).send({ tabletIds: [tabletId] });
    await take(c.mentorA).expect(200);
    await ctx.ds.query(`UPDATE class_tablets SET held_until = now() + interval '1 minute' WHERE id = $1`, [tabletId]);
    await ctx.http().post('/api/classroom/show').set(c.mentorA.auth).send({ type: 'message', text: 'Ещё работаем' }).expect(201);
    const [row] = await ctx.ds.query(`SELECT held_until > now() + interval '50 minutes' AS longer FROM class_tablets WHERE id = $1`, [tabletId]);
    expect(row.longer).toBe(true);
    await take(b).expect(409);
    await ctx.ds.query(`UPDATE class_tablets SET held_until = now() - interval '1 minute' WHERE id = $1`, [tabletId]);
    await ctx.http().post('/api/classroom/show').set(c.mentorA.auth).send({ type: 'idle' }).expect(400);
    await take(b).expect(200);
    // both press the button at the same moment: one wins
    await ctx.http().post('/api/classroom/release').set(b.auth).send({}).expect(200);
    const both = await Promise.all([take(c.mentorA), take(b)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('unpairing signs the tablet out at once', async () => {
    const tablet = sockets.find((s) => (s.auth as { tablet?: string }).tablet)!;
    const out = next(tablet, 'unpaired');
    await ctx.http().post(`/api/classroom/tablets/${tabletId}/unpair`).set(c.admin.auth).expect(201);
    await out;
    await ctx.http().get('/api/classroom/device/me').set('X-Tablet-Token', tabletToken).expect(401);
  });
});
