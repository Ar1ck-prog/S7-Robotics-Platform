import { todayLocal } from '../src/common/time';
import { shiftMonth } from '../src/finance/money';
import { acceptInvite, buildCenter } from './fixtures';
import { createTestApp, TestCtx } from './helpers';

describe('Money: contracts, invoices, payments, payroll (e2e)', () => {
  let ctx: TestCtx;
  let c: Awaited<ReturnType<typeof buildCenter>>;
  let parentA: Awaited<ReturnType<typeof acceptInvite>>;
  let parentB: Awaited<ReturnType<typeof acceptInvite>>;
  const current = `${todayLocal().slice(0, 8)}01`;
  const next = shiftMonth(current, 1);
  let tariffId: string;
  let contractA: { id: string; number: string };
  let contractB: { id: string };
  let currentInvoice: { id: string; amount: number; breakdown: { pricePerLesson: number } };
  let nextInvoiceId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    c = await buildCenter(ctx);
    parentA = await acceptInvite(ctx, c.inviteA.url);
    parentB = await acceptInvite(ctx, c.inviteB.url);
    // both children have been in their groups since the 1st of this month
    await ctx.ds.query(`UPDATE group_enrollments SET start_date = $1`, [current]);
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('admin sets up the price list and signs contracts; activation bills the current month', async () => {
    const t = await ctx
      .http()
      .post('/api/tariffs')
      .set(c.admin.auth)
      .send({ name: 'LEGO A · 8 занятий', courseId: c.course.id, type: 'monthly', price: 2_500_000, lessonsPerPeriod: 8 })
      .expect(201);
    tariffId = t.body.id;
    const d = await ctx
      .http()
      .post('/api/discounts')
      .set(c.admin.auth)
      .send({ name: 'Брат или сестра', kind: 'percent', value: 10, reason: 'sibling' })
      .expect(201);
    await ctx.http().post('/api/discounts').set(c.admin.auth).send({ name: 'x', kind: 'percent', value: 150 }).expect(400);

    const a = await ctx
      .http()
      .post('/api/contracts')
      .set(c.admin.auth)
      .send({ studentId: c.studentA.id, parentId: parentA.user.id, tariffId, startDate: current, activate: true })
      .expect(201);
    contractA = a.body;
    expect(a.body).toMatchObject({ status: 'active', groupId: c.groupA.id, tariffName: 'LEGO A · 8 занятий' });
    expect(a.body.number).toMatch(/^S7-\d{4}-0001$/);
    // a parent can only be linked to own child
    await ctx
      .http()
      .post('/api/contracts')
      .set(c.admin.auth)
      .send({ studentId: c.studentA.id, parentId: parentB.user.id, tariffId, startDate: current })
      .expect(400);
    const b = await ctx
      .http()
      .post('/api/contracts')
      .set(c.admin.auth)
      .send({ studentId: c.studentB.id, parentId: parentB.user.id, tariffId, discountId: d.body.id, startDate: current, activate: true })
      .expect(201);
    contractB = b.body;

    const list = await ctx.http().get(`/api/invoices?period=${current}`).set(c.admin.auth).expect(200);
    expect(list.body.items).toHaveLength(2);
    const invA = list.body.items.find((i: { contractId: string }) => i.contractId === contractA.id);
    const invB = list.body.items.find((i: { contractId: string }) => i.contractId === contractB.id);
    expect(invA.amount).toBe(2_500_000);
    expect(invB.amount).toBe(2_250_000); // 10 % sibling discount
    currentInvoice = invA;
    const n = await ctx.ds.query(`SELECT title FROM notifications WHERE user_id = $1 AND type = 'invoice.created'`, [parentA.user.id]);
    expect(n[0].title).toContain('25 000 ₸');
  });

  it('finds open invoices by the payer phone stored in the CRM', async () => {
    const path = '/api/payments/lookup?phone=' + encodeURIComponent(parentA.user.phone);
    const found = await ctx.http().get(path).set(c.admin.auth).expect(200);
    expect(found.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ invoiceId: currentInvoice.id, studentId: c.studentA.id, studentName: c.studentA.fullName, parentId: parentA.user.id }),
      ]),
    );
    await ctx.http().get(path).set(parentA.auth).expect(403);
    await ctx.http().get('/api/payments/lookup?phone=not-a-phone').set(c.admin.auth).expect(400);
  });
  it('next month credits an excused absence and a lesson cancelled by the center; generation is idempotent', async () => {
    const day = (d: number) => new Date(`${current.slice(0, 8)}0${d}T10:00:00Z`);
    const [cancelled] = await ctx.ds.query(
      `INSERT INTO lessons (group_id, starts_at, ends_at, mentor_id, status, cancelled_by_center, cancel_reason)
       VALUES ($1, $2, $3, $4, 'cancelled', true, 'Праздник') RETURNING id`,
      [c.groupA.id, day(2), day(2), c.mentorA.user.id],
    );
    const [held] = await ctx.ds.query(`INSERT INTO lessons (group_id, starts_at, ends_at, mentor_id, status) VALUES ($1, $2, $3, $4, 'done') RETURNING id`, [
      c.groupA.id,
      day(3),
      day(3),
      c.mentorA.user.id,
    ]);
    await ctx.ds.query(`INSERT INTO attendance (lesson_id, student_id, status, comment) VALUES ($1, $2, 'excused', 'Болеет')`, [held.id, c.studentA.id]);
    expect(cancelled.id).toBeTruthy();

    const g = await ctx.http().post('/api/invoices/generate').set(c.admin.auth).send({ period: next }).expect(201);
    expect(g.body.created).toBe(2);
    const again = await ctx.http().post('/api/invoices/generate').set(c.admin.auth).send({ period: next }).expect(201);
    expect(again.body.created).toBe(0);

    const list = await ctx.http().get(`/api/invoices?period=${next}`).set(c.admin.auth).expect(200);
    const inv = list.body.items.find((i: { contractId: string }) => i.contractId === contractA.id);
    nextInvoiceId = inv.id;
    const per = currentInvoice.breakdown.pricePerLesson;
    expect(inv.amount).toBe(2_500_000 - 2 * per);
    const detail = await ctx.http().get(`/api/invoices/${inv.id}`).set(c.admin.auth).expect(200);
    expect(detail.body.recalcs.map((r: { reason: string }) => r.reason).sort()).toEqual(['center_cancel', 'excused_absence']);
    expect(detail.body.breakdown.lines.reduce((s: number, l: { amount: number }) => s + l.amount, 0)).toBe(inv.amount);
    expect(detail.body.reminders.length).toBeGreaterThan(0);
  });

  it('partial then full payment; paid invoice cancels its pending reminders', async () => {
    const partial = await ctx
      .http()
      .post(`/api/invoices/${nextInvoiceId}/payments`)
      .set(c.admin.auth)
      .send({ amount: 1_000_000, method: 'Наличные' })
      .expect(201);
    expect(partial.body).toMatchObject({ status: 'partial', paidAmount: 1_000_000 });
    expect(partial.body.reminders.some((r: { status: string }) => r.status === 'pending')).toBe(true);
    const rest = partial.body.amount - 1_000_000;
    const full = await ctx.http().post(`/api/invoices/${nextInvoiceId}/payments`).set(c.admin.auth).send({ amount: rest, method: 'Kaspi-перевод' }).expect(201);
    expect(full.body.status).toBe('paid');
    expect(full.body.payments).toHaveLength(2);
    expect(full.body.payments[1].comment).toContain(c.studentA.fullName);
    expect(full.body.reminders.every((r: { status: string }) => r.status !== 'pending')).toBe(true);
    const n = await ctx.ds.query(`SELECT title FROM notifications WHERE user_id = $1 AND type = 'payment.received' ORDER BY created_at`, [parentA.user.id]);
    expect(n).toHaveLength(2);
    // removing a payment reopens the invoice
    const removed = await ctx.http().delete(`/api/payments/${full.body.payments[1].id}`).set(c.admin.auth).expect(200);
    expect(removed.body.status).toBe('partial');
  });

  it('a manual reminder is sent once', async () => {
    const billing = ctx.app.get((await import('../src/finance/billing.service')).BillingService);
    await ctx
      .http()
      .post('/api/payment-reminders')
      .set(c.admin.auth)
      .send({ invoiceId: currentInvoice.id, remindAt: new Date(Date.now() - 60_000).toISOString(), text: 'Напоминаем об оплате' })
      .expect(201);
    expect((await billing.runReminders()).sent).toBe(0);
    const n = await ctx.ds.query(`SELECT title, body FROM notifications WHERE user_id = $1 AND type = 'payment.reminder'`, [parentA.user.id]);
    expect(n).toHaveLength(1);
    expect(n[0].body).toBe('Напоминаем об оплате');
  });

  it('parents see only their own money; mentors see none of it', async () => {
    const my = await ctx.http().get('/api/finance/my').set(parentA.auth).expect(200);
    expect(my.body.invoices.every((i: { parentId: string }) => i.parentId === parentA.user.id)).toBe(true);
    expect(my.body.invoices).toHaveLength(2);
    expect(my.body.due).toBeGreaterThan(0);
    expect(my.body.contracts.map((x: { id: string }) => x.id)).toEqual([contractA.id]);

    await ctx.http().get('/api/invoices').set(parentA.auth).expect(403);
    await ctx.http().get('/api/contracts').set(parentA.auth).expect(403);
    await ctx.http().post(`/api/invoices/${nextInvoiceId}/payments`).set(parentA.auth).send({ amount: 100, method: 'x' }).expect(403);
    const bInv = (await ctx.http().get(`/api/invoices?period=${current}`).set(c.admin.auth).expect(200)).body.items.find(
      (i: { contractId: string }) => i.contractId === contractB.id,
    );
    await ctx.http().get(`/api/invoices/${bInv.id}`).set(parentA.auth).expect(403);
    await ctx.http().get(`/api/contracts/${contractB.id}/pdf`).set(parentA.auth).expect(403);
    const own = await ctx.http().get(`/api/invoices/${currentInvoice.id}`).set(parentA.auth).expect(200);
    expect(own.body.reminders).toEqual([]); // internal reminder schedule is admin-only

    await ctx.http().get('/api/finance/my').set(c.mentorA.auth).expect(403);
    await ctx.http().get(`/api/invoices/${currentInvoice.id}`).set(c.mentorA.auth).expect(403);
  });

  it('contract PDF is rendered with the filled template', async () => {
    const pdf = await ctx
      .http()
      .get(`/api/contracts/${contractA.id}/pdf`)
      .set(parentA.auth)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (x: Buffer) => chunks.push(x));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(decodeURIComponent(pdf.headers['content-disposition'])).toContain(contractA.number);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('payroll: mentor pay from held lessons; mentors see only their own approved pay', async () => {
    await ctx.http().put(`/api/payroll/schemes/${c.mentorA.user.id}`).set(c.admin.auth).send({ type: 'per_lesson', rate: 500_000 }).expect(200);
    await ctx.http().put(`/api/payroll/schemes/${c.mentorB.user.id}`).set(c.admin.auth).send({ type: 'salary', rate: 20_000_000 }).expect(200);
    const rows = (await ctx.http().post('/api/payroll/calculate').set(c.admin.auth).send({ period: current }).expect(201)).body;
    const a = rows.find((r: { mentorId: string }) => r.mentorId === c.mentorA.user.id);
    const [{ done }] = await ctx.ds.query(
      `SELECT count(*)::int AS done FROM lessons WHERE group_id = $1 AND status = 'done' AND to_char(starts_at AT TIME ZONE 'Asia/Almaty', 'YYYY-MM') = $2`,
      [c.groupA.id, current.slice(0, 7)],
    );
    expect(a).toMatchObject({ lessons: done, base: 500_000 * done, status: 'draft' });

    // mentors see drafts nowhere, and never other mentors' pay
    await ctx.http().get(`/api/payroll?period=${current}`).set(c.mentorA.auth).expect(403);
    expect((await ctx.http().get('/api/payroll/my').set(c.mentorA.auth).expect(200)).body.history).toHaveLength(0);

    await ctx.http().patch(`/api/payroll/${a.id}`).set(c.admin.auth).send({ bonus: 1_000_000, comment: 'Премия' }).expect(200);
    const approved = await ctx.http().patch(`/api/payroll/${a.id}`).set(c.admin.auth).send({ status: 'approved' }).expect(200);
    expect(approved.body.total).toBe(500_000 * done + 1_000_000);
    await ctx.http().patch(`/api/payroll/${a.id}`).set(c.admin.auth).send({ bonus: 5 }).expect(400); // approved rows are locked

    // recalculation never overwrites an approved row
    await ctx.http().post('/api/payroll/calculate').set(c.admin.auth).send({ period: current }).expect(201);
    const mine = (await ctx.http().get('/api/payroll/my').set(c.mentorA.auth).expect(200)).body;
    expect(mine.scheme.type).toBe('per_lesson');
    expect(mine.history).toHaveLength(1);
    expect(mine.history[0].total).toBe(500_000 * done + 1_000_000);
    expect((await ctx.http().get('/api/payroll/my').set(c.mentorB.auth).expect(200)).body.history).toHaveLength(0);
    const n = await ctx.ds.query(`SELECT title FROM notifications WHERE user_id = $1 AND title LIKE 'Начисление%'`, [c.mentorA.user.id]);
    expect(n).toHaveLength(1);
  });

  it('expenses CRUD', async () => {
    const e = await ctx
      .http()
      .post('/api/expenses')
      .set(c.admin.auth)
      .send({ category: 'Аренда', amount: 45_000_000, date: todayLocal(), comment: 'Декабрь' })
      .expect(201);
    const list = await ctx.http().get(`/api/expenses?from=${current}`).set(c.admin.auth).expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ category: 'Аренда', amount: 45_000_000 });
    await ctx.http().post('/api/expenses').set(c.mentorA.auth).send({ category: 'x', amount: 1, date: todayLocal() }).expect(403);
    await ctx.http().delete(`/api/expenses/${e.body.id}`).set(c.admin.auth).expect(200);
    expect((await ctx.http().get('/api/expenses').set(c.admin.auth).expect(200)).body).toHaveLength(0);
  });
});
