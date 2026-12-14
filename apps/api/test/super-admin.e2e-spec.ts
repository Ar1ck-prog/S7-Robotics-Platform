import { localDate, localTime } from '../src/common/time';
import { AiProfile } from '../src/ai-access/ai-access.model';
import { profileForRole } from '../src/ai-access/ai-data-access.service';
import { Role } from '../src/users/user.entity';
import { buildCenter } from './fixtures';
import { asRole, createTestApp, TestCtx } from './helpers';

function slot(hoursFromNow: number) {
  const d = new Date(Date.now() + hoursFromNow * 3600_000);
  d.setUTCMinutes(Math.floor(d.getUTCMinutes() / 5) * 5, 0, 0);
  return { date: localDate(d), startTime: localTime(d) };
}

/**
 * Since multibranch the head admins are SUPER_ADMIN. The guard lets them through every ADMIN route,
 * and the services must not then treat them as a parent (empty schedule, parent AI profile, no admin alerts).
 */
describe('Head admin (SUPER_ADMIN) has every admin power (e2e)', () => {
  let ctx: TestCtx;
  let c: Awaited<ReturnType<typeof buildCenter>>;
  let head: Awaited<ReturnType<typeof asRole>>;

  beforeAll(async () => {
    ctx = await createTestApp();
    c = await buildCenter(ctx);
    await ctx.ds.query(`UPDATE group_enrollments SET start_date = now()::date - 40`);
    head = await asRole(ctx, Role.SUPER_ADMIN);
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('sees the whole schedule and corrects a mark long after the lesson', async () => {
    const old = slot(-24 * 10);
    const lesson = (await ctx.http().post('/api/lessons').set(head.auth).send({ groupId: c.groupA.id, ...old, durationMin: 90 }).expect(201)).body as { id: string };
    const list = await ctx.http().get('/api/lessons').query({ from: old.date, to: old.date }).set(head.auth).expect(200);
    expect(list.body.map((l: { id: string }) => l.id)).toContain(lesson.id);
    // a mentor's edit window closed days ago; an admin may still correct
    await ctx.http().put(`/api/lessons/${lesson.id}/attendance`).set(c.mentorA.auth).send({ items: [{ studentId: c.studentA.id, status: 'present' }] }).expect(403);
    await ctx.http().put(`/api/lessons/${lesson.id}/attendance`).set(head.auth).send({ items: [{ studentId: c.studentA.id, status: 'present' }] }).expect(200);
  });

  it('gets the admin AI profile and admin notifications', async () => {
    expect(profileForRole(Role.SUPER_ADMIN)).toBe(AiProfile.INTERNAL_ADMIN);
    expect(profileForRole(Role.ADMIN)).toBe(AiProfile.INTERNAL_ADMIN);
    expect(profileForRole(Role.PARENT)).toBe(AiProfile.PARENT);
    const { NotificationsService } = await import('../src/notifications/notifications.service');
    await ctx.app.get(NotificationsService).notifyAdmins({ type: 'money_watch.finding', title: 'проверка', body: 'тест' });
    const [{ n }] = await ctx.ds.query(`SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND title = 'проверка'`, [head.user.id]);
    expect(n).toBe(1);
  });
});
