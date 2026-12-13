import { Student } from '../src/center/center.entities';
import { Contract, ContractStatus, Discount, DiscountKind, Tariff, TariffType } from '../src/finance/finance.entities';
import { Role } from '../src/users/user.entity';
import { asRole, createTestApp, createUser, TestCtx } from './helpers';

describe('Payment day and amount in the student list (e2e)', () => {
  let ctx: TestCtx;

  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('shows day and monthly price of active contracts, with discount and default day', async () => {
    const ds = ctx.ds;
    const { auth } = await asRole(ctx, Role.ADMIN);
    const parent = await createUser(ds, Role.PARENT);
    const [anya, borya, vova] = await ds.getRepository(Student).save([{ fullName: 'Аня' }, { fullName: 'Боря' }, { fullName: 'Вова' }]);
    const tariff = await ds.getRepository(Tariff).save({ name: 'Абонемент', type: TariffType.MONTHLY, price: 2_000_000 });
    const sibling = await ds.getRepository(Discount).save({ name: 'Брат', kind: DiscountKind.PERCENT, value: 10 });
    const expired = await ds.getRepository(Discount).save({ name: 'Акция', kind: DiscountKind.PERCENT, value: 50, validTo: '2020-01-31' });
    const base = { parentId: parent.id, tariffId: tariff.id, startDate: '2026-01-01' };
    await ds.getRepository(Contract).save([
      { ...base, number: 'T-1', studentId: anya.id, paymentDay: 28, discountId: sibling.id, status: ContractStatus.ACTIVE },
      { ...base, number: 'T-2', studentId: borya.id, paymentDay: null, discountId: expired.id, status: ContractStatus.ACTIVE },
      { ...base, number: 'T-3', studentId: vova.id, paymentDay: 5, status: ContractStatus.TERMINATED },
    ]);

    const res = await ctx.http().get('/api/students').set(auth).expect(200);
    const byName = Object.fromEntries(res.body.items.map((s: { fullName: string; payments: unknown }) => [s.fullName, s.payments]));
    expect(byName['Аня']).toEqual([{ day: 28, amount: 1_800_000, type: 'monthly' }]);
    expect(byName['Боря']).toEqual([{ day: 10, amount: 2_000_000, type: 'monthly' }]);
    expect(byName['Вова']).toEqual([]);
  });
});
