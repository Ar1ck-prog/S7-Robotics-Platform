import { importRoster, RosterFile, validateRoster } from '../src/center/roster-import';
import { Role } from '../src/users/user.entity';
import { buildCenter } from './fixtures';
import { createTestApp, createUser, TestCtx } from './helpers';

/** Paper lists and attendance go into the CRM: groups, new children, lessons on given dates, marks. */
describe('Roster import (e2e)', () => {
  let ctx: TestCtx;
  let c: Awaited<ReturnType<typeof buildCenter>>;
  const file = (): RosterFile => ({
    branch: 'Главный филиал',
    groups: [
      {
        name: 'B1',
        course: 'LEGO A',
        mentor: 'Ростер',
        since: '2026-12-01',
        students: ['Алихан Жумабаев', 'Новенький', { name: 'Сегодняшний', since: '2026-12-14', status: 'trial' }],
        lessons: [
          { date: '2026-12-05', time: '10:00', present: ['Алихан Жумабаев'], absent: ['Новенький'] },
          { date: '2026-12-06', time: '10:00', present: ['Алихан Жумабаев', 'Новенький'] },
        ],
      },
    ],
  });

  beforeAll(async () => {
    ctx = await createTestApp();
    c = await buildCenter(ctx);
    await createUser(ctx.ds, Role.MENTOR, { fullName: 'Ростер Ментор' });
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('rejects a mark for a child who is not on the list', () => {
    const bad = file();
    bad.groups[0].lessons![0].present = ['Чужой'];
    expect(() => validateRoster(bad)).toThrow('нет в списке группы');
  });

  it('dry run writes nothing', async () => {
    const r = await importRoster(ctx.ds, file(), { dryRun: true });
    expect(r.createdGroups).toEqual(['B1']);
    expect(r.marks).toBe(4);
    expect(await ctx.ds.query(`SELECT 1 FROM groups WHERE name = 'B1'`)).toHaveLength(0);
  });

  it('creates the group, new children, past lessons and marks; a second run changes nothing', async () => {
    const r = await importRoster(ctx.ds, file());
    expect(r.createdStudents).toEqual(['Новенький → B1', 'Сегодняшний → B1']);
    expect(r.createdLessons).toBe(2);
    const rows = await ctx.ds.query(
      `SELECT s.full_name AS name, to_char(l.starts_at AT TIME ZONE 'Asia/Almaty', 'YYYY-MM-DD HH24:MI') AS at, a.status, l.status AS lesson, l.program_number AS n
         FROM attendance a JOIN lessons l ON l.id = a.lesson_id JOIN groups g ON g.id = l.group_id JOIN students s ON s.id = a.student_id
        WHERE g.name = 'B1' ORDER BY at, name`,
    );
    expect(rows).toEqual([
      { name: 'Алихан Жумабаев', at: '2026-12-05 10:00', status: 'present', lesson: 'done', n: 1 },
      { name: 'Новенький', at: '2026-12-05 10:00', status: 'absent', lesson: 'done', n: 1 },
      { name: 'Алихан Жумабаев', at: '2026-12-06 10:00', status: 'present', lesson: 'done', n: 2 },
      { name: 'Новенький', at: '2026-12-06 10:00', status: 'present', lesson: 'done', n: 2 },
    ]);
    const [late] = await ctx.ds.query(
      `SELECT s.status, e.start_date::text AS since, b.name AS branch FROM students s JOIN group_enrollments e ON e.student_id = s.id
         JOIN branches b ON b.id = s.branch_id WHERE s.full_name = 'Сегодняшний'`,
    );
    expect(late).toEqual({ status: 'trial', since: '2026-12-14', branch: 'Главный филиал' });
    // the existing child kept their old group too
    const [{ n }] = await ctx.ds.query(`SELECT count(*)::int AS n FROM group_enrollments WHERE student_id = $1 AND end_date IS NULL`, [c.studentA.id]);
    expect(n).toBe(2);

    const again = await importRoster(ctx.ds, file());
    expect(again).toMatchObject({ createdGroups: [], createdStudents: [], enrolled: [], createdLessons: 0 });
    const [{ lessons }] = await ctx.ds.query(`SELECT count(*)::int AS lessons FROM lessons l JOIN groups g ON g.id = l.group_id WHERE g.name = 'B1'`);
    expect(lessons).toBe(2);
  });

  it('the admin sees the imported lessons and their marks through the API', async () => {
    const list = await ctx.http().get('/api/lessons').query({ from: '2026-12-05', to: '2026-12-06' }).set(c.admin.auth).expect(200);
    const b1 = list.body.filter((l: { groupName: string }) => l.groupName === 'B1');
    expect(b1).toHaveLength(2);
    expect(b1[0]).toMatchObject({ status: 'done', mentorName: 'Ростер Ментор', studentsCount: 2 });
  });
});
