import { todayLocal } from '../src/common/time';
import { acceptInvite, buildCenter } from './fixtures';
import { createTestApp, TestCtx, uniquePhone } from './helpers';

const binary = (res: NodeJS.ReadableStream, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (x: Buffer) => chunks.push(x));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

describe('Dashboard, leads and exports (e2e)', () => {
  let ctx: TestCtx;
  let c: Awaited<ReturnType<typeof buildCenter>>;
  let tariffId: string;
  const period = `${todayLocal().slice(0, 8)}01`;

  beforeAll(async () => {
    ctx = await createTestApp();
    c = await buildCenter(ctx);
    const parentA = await acceptInvite(ctx, c.inviteA.url);
    const parentB = await acceptInvite(ctx, c.inviteB.url);
    await ctx.ds.query(`UPDATE group_enrollments SET start_date = $1`, [period]);
    tariffId = (
      await ctx
        .http()
        .post('/api/tariffs')
        .set(c.admin.auth)
        .send({ name: 'LEGO A', courseId: c.course.id, type: 'monthly', price: 2_000_000, lessonsPerPeriod: 8 })
        .expect(201)
    ).body.id;
    for (const [studentId, parentId] of [
      [c.studentA.id, parentA.user.id],
      [c.studentB.id, parentB.user.id],
    ]) {
      await ctx.http().post('/api/contracts').set(c.admin.auth).send({ studentId, parentId, tariffId, startDate: period, activate: true }).expect(201);
    }
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('dashboard money matches invoices, payments, payroll and expenses', async () => {
    const inv = (await ctx.http().get(`/api/invoices?period=${period}`).set(c.admin.auth).expect(200)).body;
    await ctx.http().post(`/api/invoices/${inv.items[0].id}/payments`).set(c.admin.auth).send({ amount: 1_500_000, method: 'Наличные' }).expect(201);
    await ctx.http().post('/api/expenses').set(c.admin.auth).send({ category: 'Аренда', amount: 300_000, date: todayLocal() }).expect(201);
    await ctx.http().put(`/api/payroll/schemes/${c.mentorA.user.id}`).set(c.admin.auth).send({ type: 'salary', rate: 1_000_000 }).expect(200);
    await ctx.http().post('/api/payroll/calculate').set(c.admin.auth).send({ period }).expect(201);

    const d = (await ctx.http().get(`/api/dashboard?period=${period}`).set(c.admin.auth).expect(200)).body;
    const fin = (await ctx.http().get(`/api/invoices?period=${period}`).set(c.admin.auth).expect(200)).body.summary;
    expect(d.money.billed).toBe(fin.billed);
    expect(d.money.billed).toBe(4_000_000);
    expect(d.money.paid).toBe(fin.paid);
    expect(d.money.paid).toBe(1_500_000);
    expect(d.money.debt).toBe(fin.debt);
    expect(d.money.received).toBe(1_500_000);
    expect(d.money.expenses).toBe(300_000);
    expect(d.money.payroll).toBe(1_000_000);
    expect(d.money.profit).toBe(4_000_000 - 1_000_000 - 300_000);
    expect(d.money.avgCheck).toBe(2_000_000);
    expect(d.people).toMatchObject({ students: 2, groups: 2, mentors: 2 });
    expect(d.trend).toHaveLength(6);
    expect(d.trend[5].billed).toBe(4_000_000);
    expect(d.groups.find((g: { id: string }) => g.id === c.groupA.id)).toMatchObject({ students: 1, revenue: 2_000_000 });

    // a group slice only counts that group's money
    const slice = (await ctx.http().get(`/api/dashboard?period=${period}&groupId=${c.groupB.id}`).set(c.admin.auth).expect(200)).body;
    expect(slice.money.billed).toBe(2_000_000);
    expect(slice.people.students).toBe(1);
  });

  it('lead: create → trial → convert creates a family, a child in the group and an active contract', async () => {
    const phone = uniquePhone();
    const lead = (
      await ctx
        .http()
        .post('/api/leads')
        .set(c.admin.auth)
        .send({ name: 'Жанна Сапарова', phone, childName: 'Арман Сапаров', childAge: 8, source: 'Instagram' })
        .expect(201)
    ).body;
    expect(lead.status).toBe('new');
    await ctx.http().patch(`/api/leads/${lead.id}`).set(c.admin.auth).send({ status: 'contract' }).expect(400); // only via conversion
    await ctx.http().patch(`/api/leads/${lead.id}`).set(c.admin.auth).send({ status: 'contacted' }).expect(200);

    const [lesson] = await ctx.ds.query(`SELECT id FROM lessons WHERE group_id = $1 AND status = 'planned' ORDER BY starts_at LIMIT 1`, [c.groupA.id]);
    if (lesson) {
      const t = await ctx.http().post(`/api/leads/${lead.id}/trial`).set(c.admin.auth).send({ lessonId: lesson.id }).expect(201);
      expect(t.body).toMatchObject({ status: 'trial', trialGroupName: c.groupA.name });
    }

    const conv = await ctx
      .http()
      .post(`/api/leads/${lead.id}/convert`)
      .set(c.admin.auth)
      .send({ childName: 'Арман Сапаров', groupId: c.groupA.id, tariffId, relation: 'mother' })
      .expect(201);
    expect(conv.body.lead).toMatchObject({ status: 'contract', studentId: conv.body.studentId });
    expect(conv.body.contract.status).toBe('active');
    expect(conv.body.invite?.url).toContain('/invite/');
    const [parent] = await ctx.ds.query(`SELECT role, full_name FROM users WHERE id = $1`, [conv.body.parentId]);
    expect(parent).toMatchObject({ role: 'PARENT', full_name: 'Жанна Сапарова' });
    const [enr] = await ctx.ds.query(`SELECT group_id FROM group_enrollments WHERE student_id = $1 AND end_date IS NULL`, [conv.body.studentId]);
    expect(enr.group_id).toBe(c.groupA.id);
    await ctx.http().post(`/api/leads/${lead.id}/convert`).set(c.admin.auth).send({ childName: 'x y', groupId: c.groupA.id }).expect(400);

    const d = (await ctx.http().get(`/api/dashboard?period=${period}`).set(c.admin.auth).expect(200)).body;
    expect(d.leads).toMatchObject({ created: 1, won: 1, conversionPct: 100 });
  });

  it('exports to Excel and CSV', async () => {
    const x = await ctx.http().get(`/api/reports/export?type=invoices&period=${period}`).set(c.admin.auth).buffer(true).parse(binary).expect(200);
    expect(x.headers['content-type']).toContain('spreadsheetml');
    expect((x.body as Buffer).subarray(0, 2).toString()).toBe('PK'); // xlsx is a zip
    const csv = await ctx.http().get(`/api/reports/export?type=payments&period=${period}&format=csv`).set(c.admin.auth).buffer(true).parse(binary).expect(200);
    const text = (csv.body as Buffer).toString('utf8');
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text).toContain('Наличные');
    expect(text).toContain('15000');
    await ctx.http().get(`/api/reports/export?type=passwords&period=${period}`).set(c.admin.auth).expect(400);
  });

  it('only admins see the dashboard, leads and exports', async () => {
    await ctx.http().get(`/api/dashboard?period=${period}`).set(c.mentorA.auth).expect(403);
    await ctx.http().get('/api/leads').set(c.mentorA.auth).expect(403);
    await ctx.http().get(`/api/reports/export?type=students&period=${period}`).set(c.mentorA.auth).expect(403);
  });
});
