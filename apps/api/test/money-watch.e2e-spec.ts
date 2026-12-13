import { AiEngine, DemoAiEngine } from '../src/ai/ai.engine';
import { Student } from '../src/center/center.entities';
import { Contract, ContractStatus, Expense, Invoice, InvoiceStatus, Payment, Tariff, TariffType } from '../src/finance/finance.entities';
import { MoneyWatchService } from '../src/money-watch/money-watch.service';
import { Notification } from '../src/notifications/notification.entity';
import { Role } from '../src/users/user.entity';
import { asRole, createTestApp, createUser, TestCtx } from './helpers';

/** A month far away from the other suites, so their data does not leak into the expense history. */
const P = '2031-03-01';

describe('Money watch «Куда уходят деньги» (e2e)', () => {
  let ctx: TestCtx;
  let auth: Record<string, string>;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    ctx = await createTestApp((b) => b.overrideProvider(AiEngine).useValue(new DemoAiEngine()));
    ({ auth } = await asRole(ctx, Role.ADMIN));
    const ds = ctx.ds;
    const exp = ds.getRepository(Expense);
    for (const m of ['2030-12', '2031-01', '2031-02', '2031-03']) {
      await exp.save({ category: 'Аренда', amount: 25_000_000, date: `${m}-02`, comment: null });
      await exp.save({ category: 'Реклама', amount: 2_500_000, date: `${m}-10`, comment: 'Instagram' });
    }
    const [ad] = await exp.find({ where: { category: 'Реклама', date: '2031-03-10' } });
    ids.ad = ad.id;
    ids.adDup = (await exp.save({ category: 'Реклама', amount: 2_500_000, date: '2031-03-11', comment: 'Instagram' })).id;
    ids.big = (await exp.save({ category: 'Оборудование и наборы', amount: 8_000_000, date: '2031-03-15', comment: null })).id;

    const parent = await createUser(ds, Role.PARENT);
    const [s1, s2] = await ds.getRepository(Student).save([{ fullName: 'Тимур Деньгов' }, { fullName: 'Алия Деньгова' }]);
    const tariff = await ds.getRepository(Tariff).save({ name: 'Абонемент MW', type: TariffType.MONTHLY, price: 1_700_000 });
    const base = { parentId: parent.id, tariffId: tariff.id, startDate: '2031-01-01', status: ContractStatus.ACTIVE };
    const [c1, c2] = await ds.getRepository(Contract).save([
      { ...base, number: 'MW-1', studentId: s1.id },
      { ...base, number: 'MW-2', studentId: s2.id },
    ]);
    ids.c2 = c2.id;
    const breakdown = {
      tariffName: 'Абонемент MW',
      tariffType: TariffType.MONTHLY,
      tariffPrice: 1_700_000,
      lessonsInPeriod: 8,
      lessonsBilled: 8,
      pricePerLesson: 212_500,
      base: 1_700_000,
      discount: null,
      recalcTotal: 0,
      lines: [],
    };
    const inv = await ds
      .getRepository(Invoice)
      .save({
        contractId: c1.id,
        parentId: parent.id,
        studentId: s1.id,
        period: P,
        amount: 1_700_000,
        paidAmount: 3_400_000,
        dueDate: '2031-03-10',
        status: InvoiceStatus.PAID,
        breakdown,
      });
    ids.invoice = inv.id;
    const [p1, p2] = await ds.getRepository(Payment).save([
      { invoiceId: inv.id, parentId: parent.id, amount: 1_700_000, method: 'Kaspi', paidAt: '2031-03-03' },
      { invoiceId: inv.id, parentId: parent.id, amount: 1_700_000, method: 'Kaspi', paidAt: '2031-03-04' },
    ]);
    ids.p1 = p1.id;
    ids.p2 = p2.id;
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  const overview = async () => (await ctx.http().get(`/api/money-watch?period=${P}`).set(auth).expect(200)).body;
  const keyOf = (o: { findings: { type: string; affectedIds: string[]; key: string }[] }, type: string, id: string) =>
    o.findings.find((f) => f.type === type && f.affectedIds.includes(id))?.key;

  it('is for admins only', async () => {
    const { auth: mentor } = await asRole(ctx, Role.MENTOR);
    await ctx.http().get('/api/money-watch').set(mentor).expect(403);
    await ctx.http().get('/api/money-watch?period=2031-3-1').set(auth).expect(400);
  });

  it('shows where the money went and what to check, with links to fix it', async () => {
    const o = await overview();
    expect(o.billed).toBe(true);
    expect(o.totals.expenses).toBe(25_000_000 + 2 * 2_500_000 + 8_000_000);
    expect(o.totals.paid).toBe(3_400_000);
    expect(o.outflows[0]).toMatchObject({ category: 'Аренда', kind: 'expense', amount: 25_000_000, average: 25_000_000 });
    expect(o.outflows.find((x: { category: string }) => x.category === 'Реклама')).toMatchObject({ amount: 5_000_000, average: 2_500_000, entries: 2 });

    const find = (type: string, id: string) => o.findings.find((f: { type: string; affectedIds: string[] }) => f.type === type && f.affectedIds.includes(id));
    expect(find('duplicate_expense', ids.adDup)).toMatchObject({ affectedIds: [ids.ad, ids.adDup].sort(), amount: 2_500_000, link: '/admin/expenses' });
    expect(find('duplicate_payment', ids.p2)).toMatchObject({ amount: 1_700_000, severity: 'high', link: `/admin/finance?period=${P}&invoice=${ids.invoice}` });
    expect(find('unbilled_contract', ids.c2)).toMatchObject({ amount: 1_700_000, link: `/admin/contracts?contract=${ids.c2}` });
    expect(find('undocumented_expense', ids.big)).toMatchObject({ amount: 8_000_000 });
    // the rent is the same every month and has no comment — that is normal
    expect(o.findings.some((f: { data: { category?: string } }) => f.data.category === 'Аренда')).toBe(false);
    // the double ad entry is not also a «spike» of advertising
    expect(o.findings.some((f: { type: string; affectedIds: string[] }) => f.type === 'expense_spike' && f.affectedIds[0] === 'Реклама')).toBe(false);
    // names never travel in the findings
    expect(JSON.stringify(o.findings)).not.toMatch(/Тимур|Алия|Деньгов/);
  });

  it('«Всё в порядке» hides a finding for the month, restore brings it back', async () => {
    const key = keyOf(await overview(), 'duplicate_expense', ids.adDup)!;
    await ctx.http().post('/api/money-watch/dismissals').set(auth).send({ period: P, key, note: 'Две разные кампании' }).expect(201);
    let o = await overview();
    expect(keyOf(o, 'duplicate_expense', ids.adDup)).toBeUndefined();
    expect(o.dismissed).toEqual([expect.objectContaining({ key, note: 'Две разные кампании' })]);
    await ctx.http().post('/api/money-watch/dismissals').set(auth).send({ period: P, key: 'overpayment:nope' }).expect(404);

    await ctx.http().delete('/api/money-watch/dismissals').query({ period: P, key }).set(auth).expect(200);
    o = await overview();
    expect(keyOf(o, 'duplicate_expense', ids.adDup)).toBe(key);
    expect(o.dismissed).toEqual([]);
  });

  it('tells the admins about urgent findings once', async () => {
    const watch = ctx.app.get(MoneyWatchService);
    const first = await watch.alert(P);
    expect(first.sent).toBeGreaterThan(0);
    expect((await watch.alert(P)).sent).toBe(0);
    const n = await ctx.ds.getRepository(Notification).findOne({ where: { type: 'money_watch.finding' } });
    expect(n?.link).toBe(`/admin/money?period=${P}`);
  });

  it('AI summary and the assistant read the same numbers, without names', async () => {
    const s = await ctx.http().get(`/api/ai/money-watch/summary?period=${P}&lang=ru`).set(auth).expect(200);
    expect(s.body.headline).toContain('Аренда');
    expect(s.body.points.length).toBeGreaterThan(0);

    const a = await ctx
      .http()
      .post('/api/ai/assistant')
      .set(auth)
      .send({ messages: [{ role: 'user', content: 'Куда уходят деньги?' }] })
      .expect(201);
    expect(a.body.toolsUsed).toContain('get_money_watch');
    expect(a.body.text).toContain('admin/money');
  });

  it('reports how the checks score on the training gym', async () => {
    const g = (await ctx.http().get('/api/money-watch/gym').set(auth).expect(200)).body;
    const row = (p: string) => g.rows.find((r: { policy: string }) => r.policy === p);
    expect(row('detector').f1).toBeGreaterThan(0.95);
    expect(row('flag_all').reward).toBeLessThan(row('silent').reward);
  });
});
