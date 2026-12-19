import { strToU8, zipSync } from 'fflate';
import { localDate, localTime } from '../src/common/time';
import { buildCenter } from './fixtures';
import { createTestApp, TestCtx } from './helpers';

const p = (text: string, style = '') =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

function card(n: number, title: string) {
  return [
    p(`${n}-сабақ. ${title}`, 'Heading3'),
    p('Тақырып'),
    p(`${title}: тақырып`),
    p('Мақсаты'),
    p('Модельді құрастыру'),
    p('Сабақ барысы', 'Heading4'),
    p('0–10. Жылыну. Шеңбер бойынша сәлемдесеміз.'),
    p('10–60. Құрастыру PDF бойынша.'),
    p('60–90. Көрсетілім.'),
    p('Ата-аналарға', 'Heading4'),
    p(`Бүгін ${title} жасадық.`),
  ];
}

function docx(...lessons: string[]) {
  const body = [p('Мұғалімге кеңестер', 'Heading2'), p('Балалармен қазақша сөйлесеміз.'), ...lessons.flatMap((t, i) => card(i + 1, t))].join('');
  const xml = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
  return Buffer.from(zipSync({ 'word/document.xml': strToU8(xml) }));
}

/** Lesson start N hours from now, as Almaty date + time (rounded to 5 minutes). */
function slot(hoursFromNow: number) {
  const d = new Date(Date.now() + hoursFromNow * 3600_000);
  d.setUTCMinutes(Math.ceil(d.getUTCMinutes() / 5) * 5, 0, 0);
  return { date: localDate(d), startTime: localTime(d) };
}

describe('Methodology: Word import, mentor picks the lesson, delete program/group (e2e)', () => {
  let ctx: TestCtx;
  let c: Awaited<ReturnType<typeof buildCenter>>;
  let programId: string;
  const sessions: string[] = [];

  beforeAll(async () => {
    ctx = await createTestApp();
    c = await buildCenter(ctx);
    const http = ctx.http;
    programId = (await http().post('/api/programs').set(c.admin.auth).send({ name: 'WeDo', courseId: c.course.id, lessonsCount: 0 }).expect(201)).body
      .id;
    await http().post(`/api/programs/${programId}/assign`).set(c.admin.auth).send({ groupIds: [c.groupA.id] }).expect(201);
    for (const h of [2, 50, 98]) {
      sessions.push((await http().post('/api/lessons').set(c.admin.auth).send({ groupId: c.groupA.id, ...slot(h), durationMin: 90 }).expect(201)).body.id);
    }
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('imports lesson cards and teacher tips from a .docx; mentors cannot import', async () => {
    const file = docx('Ұлу', 'Желдеткіш', 'Тыңшы робот', 'Жарыс көлігі');
    await ctx.http().post(`/api/programs/${programId}/import-methodology`).set(c.mentorA.auth).attach('file', file, 'm.docx').expect(403);
    const res = await ctx.http().post(`/api/programs/${programId}/import-methodology`).set(c.admin.auth).attach('file', file, 'm.docx').expect(201);
    expect(res.body).toMatchObject({ total: 4, created: 4 });
    const prog = (await ctx.http().get(`/api/programs/${programId}`).set(c.admin.auth).expect(200)).body;
    expect(prog.description).toContain('Балалармен қазақша сөйлесеміз');
    const l3 = prog.lessons.find((l: { number: number }) => l.number === 3);
    expect(l3.topic).toContain('Тыңшы робот');
    const [row] = await ctx.ds.query(`SELECT plan, parent_summary FROM methodology_lessons WHERE id = $1`, [l3.id]);
    expect(row.plan.reduce((s: number, x: { minutes: number }) => s + x.minutes, 0)).toBe(90);
    expect(row.parent_summary).toContain('Тыңшы робот');

    await ctx.http().post(`/api/programs/${programId}/import-methodology`).set(c.admin.auth).attach('file', Buffer.from('nope'), 'x.docx').expect(400);
  });

  it('mentor sees every program lesson with the scheduled one marked', async () => {
    const ov = (await ctx.http().get(`/api/lessons/${sessions[0]}/program`).set(c.mentorA.auth).expect(200)).body;
    expect(ov.lessons).toHaveLength(4);
    expect(ov.current).toBe(1);
    expect(ov.scheduled).toBe(1);
    expect(ov.canPick).toBe(true);
    await ctx.http().get(`/api/lessons/${sessions[0]}/program`).set(c.mentorB.auth).expect(403);
    const outline = (await ctx.http().get(`/api/lessons/${sessions[0]}/program/3`).set(c.mentorA.auth).expect(200)).body;
    expect(outline.plan.length).toBeGreaterThan(0);
    expect(outline.materials).toBeUndefined();
  });

  it('picking lesson 3 moves today and the following sessions; reset brings the schedule back', async () => {
    const picked = (await ctx.http().post(`/api/lessons/${sessions[0]}/program-pick`).set(c.mentorA.auth).send({ number: 3 }).expect(201)).body;
    expect(picked).toMatchObject({ current: 3, scheduled: 1, manual: 3 });
    const nums = async () =>
      (await ctx.ds.query(`SELECT id, program_number FROM lessons WHERE id = ANY($1)`, [sessions])).reduce(
        (m: Record<string, number>, r: { id: string; program_number: number }) => ({ ...m, [r.id]: r.program_number }),
        {},
      );
    let n = await nums();
    expect([n[sessions[0]], n[sessions[1]], n[sessions[2]]]).toEqual([3, 4, 5]);

    await ctx.http().post(`/api/lessons/${sessions[0]}/program-pick`).set(c.mentorA.auth).send({ number: 9 }).expect(400);
    await ctx.http().post(`/api/lessons/${sessions[0]}/program-pick`).set(c.mentorB.auth).send({ number: 2 }).expect(403);

    await ctx.http().post(`/api/lessons/${sessions[0]}/program-pick`).set(c.mentorA.auth).send({ number: null }).expect(201);
    n = await nums();
    expect([n[sessions[0]], n[sessions[1]], n[sessions[2]]]).toEqual([1, 2, 3]);
  });

  it('a program with groups is deleted only after moving or detaching them', async () => {
    const res = await ctx.http().delete(`/api/programs/${programId}`).set(c.admin.auth).expect(409);
    expect(JSON.stringify(res.body)).toContain(c.groupA.name);
    await ctx.http().delete(`/api/programs/${programId}?moveGroupsTo=${programId}`).set(c.admin.auth).expect(400);
    await ctx.http().delete(`/api/programs/${programId}?detachGroups=true`).set(c.admin.auth).expect(200);
    const [g] = await ctx.ds.query(`SELECT program_id FROM groups WHERE id = $1`, [c.groupA.id]);
    expect(g.program_id).toBeNull();
    const [course] = await ctx.ds.query(`SELECT default_program_id FROM courses WHERE id = $1`, [c.course.id]);
    expect(course.default_program_id).toBeNull();
  });

  it('a group is deleted for good: future sessions and enrollments end, mentors cannot do it', async () => {
    await ctx.http().delete(`/api/groups/${c.groupA.id}/permanent`).set(c.mentorA.auth).expect(403);
    await ctx.http().delete(`/api/groups/${c.groupA.id}/permanent`).set(c.admin.auth).expect(200);
    const [g] = await ctx.ds.query(`SELECT deleted_at FROM groups WHERE id = $1`, [c.groupA.id]);
    expect(g.deleted_at).not.toBeNull();
    const left = await ctx.ds.query(`SELECT 1 FROM lessons WHERE group_id = $1 AND deleted_at IS NULL AND starts_at > now()`, [c.groupA.id]);
    expect(left).toHaveLength(0);
    const groups = (await ctx.http().get('/api/groups').set(c.admin.auth).expect(200)).body;
    const list = Array.isArray(groups) ? groups : groups.items;
    expect(list.map((x: { id: string }) => x.id)).not.toContain(c.groupA.id);
  });
});
