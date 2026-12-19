import { Role } from '../src/users/user.entity';
import { asRole, TestCtx, uniquePhone } from './helpers';

/** Builds a small center through the public API: branch, course, 2 mentors, 2 groups, 2 families. */
export async function buildCenter(ctx: TestCtx) {
  const admin = await asRole(ctx, Role.ADMIN);
  const mentorA = await asRole(ctx, Role.MENTOR);
  const mentorB = await asRole(ctx, Role.MENTOR);
  const http = ctx.http;
  const branch = (await http().post('/api/branches').set(admin.auth).send({ name: 'Главный филиал' }).expect(201)).body;
  const course = (await http().post('/api/courses').set(admin.auth).send({ name: 'LEGO A', direction: 'LEGO' }).expect(201)).body;
  const groupA = (
    await http()
      .post('/api/groups')
      .set(admin.auth)
      .send({
        name: 'LEGO A · Пн/Ср',
        courseId: course.id,
        branchId: branch.id,
        mentorId: mentorA.user.id,
        capacity: 8,
        schedule: [
          { weekday: 1, startTime: '16:00', durationMin: 90 },
          { weekday: 3, startTime: '16:00', durationMin: 90 },
        ],
      })
      .expect(201)
  ).body;
  const groupB = (
    await http()
      .post('/api/groups')
      .set(admin.auth)
      .send({
        name: 'LEGO A · Вт/Чт',
        courseId: course.id,
        branchId: branch.id,
        mentorId: mentorB.user.id,
        capacity: 2,
        // group A still has places; the centre allows a second schedule on purpose
        allowWithFreePlaces: true,
        schedule: [{ weekday: 2, startTime: '17:00', durationMin: 90 }],
      })
      .expect(201)
  ).body;
  const famA = (
    await http()
      .post('/api/students')
      .set(admin.auth)
      .send({
        fullName: 'Алихан Жумабаев',
        birthDate: '2016-04-02',
        groupId: groupA.id,
        parents: [{ fullName: 'Айгерим Жумабаева', phone: uniquePhone(), relation: 'mother' }],
      })
      .expect(201)
  ).body;
  const famB = (
    await http()
      .post('/api/students')
      .set(admin.auth)
      .send({
        fullName: 'Дана Ким',
        birthDate: '2015-09-12',
        groupId: groupB.id,
        parents: [{ fullName: 'Виктор Ким', phone: uniquePhone(), relation: 'father' }],
      })
      .expect(201)
  ).body;
  return {
    admin,
    mentorA,
    mentorB,
    branch,
    course,
    groupA,
    groupB,
    studentA: famA.student,
    studentB: famB.student,
    inviteA: famA.invites[0],
    inviteB: famB.invites[0],
  };
}

export async function acceptInvite(ctx: TestCtx, url: string, password = 'Parent123!') {
  const token = url.split('/invite/')[1];
  const res = await ctx.http().post(`/api/auth/invite/${token}/accept`).send({ password, consent: true }).expect(200);
  return { token: res.body.accessToken as string, user: res.body.user, auth: { Authorization: `Bearer ${res.body.accessToken}` } };
}
