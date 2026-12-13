import sharp from 'sharp';
import { localDate, localTime } from '../src/common/time';
import { MethodologyAccessService } from '../src/methodology/methodology-access.service';
import { StorageService } from '../src/storage/storage.service';
import { buildCenter } from './fixtures';
import { createTestApp, TestCtx } from './helpers';

/** Lesson start N hours from now, as Almaty date + time (rounded to 5 minutes). */
function slot(hoursFromNow: number) {
  const d = new Date(Date.now() + hoursFromNow * 3600_000);
  d.setUTCMinutes(Math.ceil(d.getUTCMinutes() / 5) * 5, 0, 0);
  return { date: localDate(d), startTime: localTime(d) };
}

describe('Methodology: release time, protected viewer, originals (e2e)', () => {
  let ctx: TestCtx;
  let c: Awaited<ReturnType<typeof buildCenter>>;
  let program: { id: string; lessons: { id: string; number: number }[] };
  let soon: { id: string };
  let later: { id: string };
  let materialId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    c = await buildCenter(ctx);
    const http = ctx.http;
    program = (await http().post('/api/programs').set(c.admin.auth).send({ name: 'LEGO A — базовая', courseId: c.course.id, lessonsCount: 3 }).expect(201))
      .body;
    await http()
      .post(`/api/programs/${program.id}/assign`)
      .set(c.admin.auth)
      .send({ groupIds: [c.groupA.id] })
      .expect(201);
    soon = (
      await http()
        .post('/api/lessons')
        .set(c.admin.auth)
        .send({ groupId: c.groupA.id, ...slot(2), durationMin: 90 })
        .expect(201)
    ).body;
    later = (
      await http()
        .post('/api/lessons')
        .set(c.admin.auth)
        .send({ groupId: c.groupA.id, ...slot(72), durationMin: 90 })
        .expect(201)
    ).body;

    // upload a picture to lesson 1 and simulate the worker's conversion
    const png = await sharp({ create: { width: 800, height: 450, channels: 3, background: '#1E9BE6' } })
      .png()
      .toBuffer();
    const up = await http()
      .post(`/api/methodology/lessons/${program.lessons[0].id}/materials`)
      .set(c.admin.auth)
      .attach('file', png, '01 Знакомство.png')
      .expect(201);
    materialId = up.body.id;
    expect(up.body.title).toBe('Знакомство');
    expect(up.body.originalKey).toBeUndefined();
    const [row] = await ctx.ds.query(`SELECT original_key FROM materials WHERE id = $1`, [materialId]);
    const prefix = row.original_key.replace(/\/[^/]+$/, '') + '/out';
    await ctx.app.get(StorageService).put(`${prefix}/p/1.webp`, await sharp(png).webp().toBuffer(), 'image/webp');
    await ctx.ds.query(`UPDATE materials SET status = 'ready', pages = 1, output_prefix = $2 WHERE id = $1`, [materialId, prefix]);
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('numbers group lessons by the program: the next held lesson gets program lesson 1', async () => {
    const rows = await ctx.ds.query(`SELECT id, program_number FROM lessons WHERE id = ANY($1)`, [[soon.id, later.id]]);
    expect(rows.find((r: { id: string }) => r.id === soon.id).program_number).toBe(1);
    expect(rows.find((r: { id: string }) => r.id === later.id).program_number).toBe(2);
  });

  it('mentor sees methodology 12 h before the lesson, not earlier', async () => {
    const open = await ctx.http().get(`/api/lessons/${soon.id}/methodology`).set(c.mentorA.auth).expect(200);
    expect(open.body.state).toBe('open');
    expect(open.body.lesson.number).toBe(1);
    expect(open.body.lesson.materials).toHaveLength(1);
    const locked = await ctx.http().get(`/api/lessons/${later.id}/methodology`).set(c.mentorA.auth).expect(200);
    expect(locked.body.state).toBe('locked');
    expect(new Date(locked.body.releaseAt).getTime()).toBeGreaterThan(Date.now());
    expect(locked.body.lesson).toBeUndefined();
  });

  it('another mentor and parents have no access', async () => {
    await ctx.http().get(`/api/lessons/${soon.id}/methodology`).set(c.mentorB.auth).expect(403);
    await ctx.http().post('/api/media/session').set(c.mentorB.auth).send({ materialId, groupLessonId: soon.id }).expect(403);
  });

  it('mentor can NOT download the original file — neither through UI routes nor directly', async () => {
    await ctx.http().get(`/api/materials/${materialId}/original`).set(c.mentorA.auth).expect(403);
    await ctx.http().get(`/api/programs/${program.id}`).set(c.mentorA.auth).expect(403);
    await ctx.http().get(`/api/methodology/lessons/${program.lessons[0].id}`).set(c.mentorA.auth).expect(403);
    const session = await ctx.http().post('/api/media/session').set(c.mentorA.auth).send({ materialId, groupLessonId: soon.id }).expect(201);
    expect(JSON.stringify(session.body)).not.toMatch(/original|methodology\//);
    const admin = await ctx.http().get(`/api/materials/${materialId}/original`).set(c.admin.auth).expect(200);
    expect(admin.headers['content-disposition']).toContain('attachment');
  });

  it('pages come through short-lived personal URLs, watermarked, no-store, and are logged', async () => {
    const s = await ctx.http().post('/api/media/session').set(c.mentorA.auth).send({ materialId, groupLessonId: soon.id }).expect(201);
    expect(s.body.urls).toHaveLength(1);
    expect(s.body.ttl).toBeLessThanOrEqual(60);
    const page = await ctx
      .http()
      .get(s.body.urls[0])
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (d: Buffer) => chunks.push(d));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(page.status).toBe(200);
    expect(page.headers['content-type']).toContain('image/webp');
    expect(page.headers['cache-control']).toContain('no-store');
    const original = await sharp({ create: { width: 800, height: 450, channels: 3, background: '#1E9BE6' } })
      .webp()
      .toBuffer();
    expect((page.body as Buffer).equals(original)).toBe(false); // watermark changes pixels
    const [{ n }] = await ctx.ds.query(`SELECT count(*)::int AS n FROM material_views WHERE material_id = $1 AND user_id = $2`, [
      materialId,
      c.mentorA.user.id,
    ]);
    expect(n).toBeGreaterThanOrEqual(1);
    // the same URL is useless with a broken token
    await ctx
      .http()
      .get(s.body.urls[0].slice(0, -3) + 'abc')
      .expect(401);
  });

  it('a mentor cannot open materials through a lesson that is still locked', async () => {
    await ctx.http().post('/api/media/session').set(c.mentorA.auth).send({ materialId, groupLessonId: later.id }).expect(403);
  });

  it('release job notifies the mentor once for lessons inside the window', async () => {
    const svc = ctx.app.get(MethodologyAccessService);
    const sent = await svc.runReleaseNotifications();
    expect(sent).toBeGreaterThanOrEqual(1);
    const again = await svc.runReleaseNotifications();
    expect(again).toBe(0);
    const list = await ctx.http().get('/api/notifications').set(c.mentorA.auth).expect(200);
    expect(list.body.items.some((n: { type: string; link: string }) => n.type === 'methodology.released' && n.link === `/mentor/lesson/${soon.id}`)).toBe(true);
    expect(list.body.items.some((n: { link: string }) => n.link === `/mentor/lesson/${later.id}`)).toBe(false);
  });

  it('bulk upload maps files to lessons by the number in the file name', async () => {
    const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#fff' } })
      .png()
      .toBuffer();
    const r = await ctx
      .http()
      .post(`/api/programs/${program.id}/bulk-upload`)
      .set(c.admin.auth)
      .attach('files', png, 'Урок 2 — Механизмы.png')
      .attach('files', png, 'lesson_005.png')
      .attach('files', png, 'обложка.png')
      .expect(201);
    expect(r.body.uploaded).toBe(2);
    expect(r.body.results.find((x: { file: string }) => x.file === 'обложка.png').ok).toBe(false);
    const p = await ctx.http().get(`/api/programs/${program.id}`).set(c.admin.auth).expect(200);
    expect(p.body.lessons.map((l: { number: number }) => l.number)).toEqual([1, 2, 3, 4, 5].filter((n) => n !== 4));
    expect(p.body.lessons.find((l: { number: number }) => l.number === 2).topic).toBe('Механизмы');
  });
  it('quiz: admin loads WeDo quizzes, edits one, mentor gets it with the methodology; mentors cannot edit', async () => {
    const http = ctx.http;
    const first = await http().post(`/api/programs/${program.id}/quizzes/wedo`).set(c.admin.auth).send({}).expect(201);
    expect(first.body.filled).toBeGreaterThan(0);
    const again = await http().post(`/api/programs/${program.id}/quizzes/wedo`).set(c.admin.auth).send({}).expect(201);
    expect(again.body).toMatchObject({ filled: 0, skipped: first.body.filled });

    const p = await http().get(`/api/programs/${program.id}`).set(c.admin.auth).expect(200);
    const lesson1 = p.body.lessons.find((l: { number: number }) => l.number === 1);
    expect(lesson1.quiz).toHaveLength(4);
    expect(lesson1.quiz[0].question.kk).toBeTruthy();

    const own = [{ question: { kk: 'Сұрақ', ru: 'Вопрос' }, options: [{ kk: 'Иә', ru: 'Да' }, { kk: 'Жоқ', ru: 'Нет' }], correct: 1 }];
    await http().patch(`/api/methodology/lessons/${lesson1.id}`).set(c.admin.auth).send({ quiz: [{ ...own[0], correct: 3 }] }).expect(400);
    await http().patch(`/api/methodology/lessons/${lesson1.id}`).set(c.admin.auth).send({ quiz: [{ question: { kk: 'x' }, options: [] }] }).expect(400);
    await http().patch(`/api/methodology/lessons/${lesson1.id}`).set(c.admin.auth).send({ quiz: own }).expect(200);
    await http().patch(`/api/methodology/lessons/${lesson1.id}`).set(c.mentorA.auth).send({ quiz: [] }).expect(403);
    await http().post(`/api/programs/${program.id}/quizzes/wedo`).set(c.mentorA.auth).send({}).expect(403);

    const open = await http().get(`/api/lessons/${soon.id}/methodology`).set(c.mentorA.auth).expect(200);
    expect(open.body.state).toBe('open');
    expect(open.body.lesson.quiz).toEqual(own);
  });
});
