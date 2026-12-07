import { Branch } from '../../center/center.entities';
import { InventoryCategory, InventoryCondition, InventoryItem, InventoryMove, InventoryMoveKind } from '../../inventory/inventory.entities';
import type { SeedContext } from './seed-context';

const T = (tenge: number) => tenge * 100;

/** Demo stock: numbered kits per branch, tablets, spare parts — one kit in repair with a mentor's report. */
export async function seedInventory(ctx: SeedContext) {
  const branches = await ctx.ds.getRepository(Branch).find({ order: { name: 'ASC' } });
  const items = ctx.ds.getRepository(InventoryItem);
  const moves = ctx.ds.getRepository(InventoryMove);
  const admin = ctx.admins[0];
  let n = 0;
  for (const [bi, b] of branches.entries()) {
    const kits = bi === 0 ? 5 : 3;
    for (let k = 1; k <= kits; k++) {
      n++;
      const wedo = k % 2 === 1;
      const item = await items.save(
        items.create({
          name: wedo ? 'LEGO Education WeDo 2.0' : 'LEGO Education SPIKE Prime',
          category: InventoryCategory.KIT,
          code: `${wedo ? 'WD' : 'SP'}-${String(n).padStart(2, '0')}`,
          branchId: b.id,
          condition: bi === 0 && k === 2 ? InventoryCondition.REPAIR : InventoryCondition.OK,
          price: T(wedo ? 95_000 : 185_000),
        }),
      );
      await moves.save(moves.create({ itemId: item.id, kind: InventoryMoveKind.IN, quantity: 1, toBranchId: b.id, comment: 'Поставлено на учёт', userId: admin?.id ?? null }));
      if (item.condition === InventoryCondition.REPAIR)
        await moves.save(
          moves.create({ itemId: item.id, kind: InventoryMoveKind.REPORT, comment: 'Не работает большой мотор, не хватает двух осей', userId: ctx.mentors[0]?.id ?? null }),
        );
    }
    await items.save([
      items.create({ name: 'Планшет Samsung Galaxy Tab A9', category: InventoryCategory.TABLET, branchId: b.id, quantity: bi === 0 ? 6 : 3, price: T(75_000) }),
      items.create({ name: 'Батарейки AA', category: InventoryCategory.SPARE, branchId: b.id, quantity: bi === 0 ? 4 : 18, minQuantity: 12, price: T(250) }),
      items.create({ name: 'Запасные оси и втулки (набор)', category: InventoryCategory.SPARE, branchId: b.id, quantity: 2, minQuantity: 1, price: T(6_000) }),
    ]);
  }
}
