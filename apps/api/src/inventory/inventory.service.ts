import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AccessService } from '../access/access.service';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { NotificationsService } from '../notifications/notifications.service';
import { Role } from '../users/user.entity';
import { InventoryCategory, InventoryCondition, InventoryItem, InventoryMove, InventoryMoveKind } from './inventory.entities';

export interface ItemInput {
  name?: string;
  category?: InventoryCategory;
  code?: string | null;
  branchId?: string | null;
  groupId?: string | null;
  quantity?: number;
  minQuantity?: number | null;
  condition?: InventoryCondition;
  price?: number | null;
  notes?: string | null;
}

export interface MoveInput {
  kind: InventoryMoveKind;
  quantity?: number | null;
  toBranchId?: string | null;
  toGroupId?: string | null;
  comment?: string | null;
}

export interface ItemQuery {
  branchId?: string;
  category?: InventoryCategory;
  condition?: InventoryCondition;
  groupId?: string;
  q?: string;
  /** only lines at or below their minimum */
  low?: boolean;
}

const CONDITION_AFTER: Partial<Record<InventoryMoveKind, InventoryCondition>> = {
  [InventoryMoveKind.REPAIR]: InventoryCondition.REPAIR,
  [InventoryMoveKind.FIXED]: InventoryCondition.OK,
  [InventoryMoveKind.WRITE_OFF]: InventoryCondition.WRITTEN_OFF,
};

const ITEM_SELECT = `
  SELECT i.id, i.name, i.category, i.code, i.branch_id AS "branchId", b.name AS "branchName",
         i.group_id AS "groupId", g.name AS "groupName", i.quantity, i.min_quantity AS "minQuantity",
         i.condition, i.price::float8 AS price, i.notes, i.updated_at AS "updatedAt",
         (i.min_quantity IS NOT NULL AND i.quantity <= i.min_quantity AND i.condition <> 'written_off') AS low,
         (SELECT count(*)::int FROM inventory_moves r WHERE r.item_id = i.id AND r.kind = 'report' AND NOT r.resolved AND r.deleted_at IS NULL) AS "openReports"
    FROM inventory_items i
    LEFT JOIN branches b ON b.id = i.branch_id
    LEFT JOIN groups g ON g.id = i.group_id AND g.deleted_at IS NULL
   WHERE i.deleted_at IS NULL`;

/**
 * Stock of the centre (kits, tablets, spare parts). Admins keep it; mentors see what is in their
 * groups' branches and report problems, which land with every admin as a notification.
 */
@Injectable()
export class InventoryService {
  constructor(
    private readonly ds: DataSource,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Branches and groups a mentor works in: what they may see and report. */
  private async mentorScope(mentorId: string) {
    const groupIds = await this.access.mentorGroupIds(mentorId);
    const rows: { branchId: string }[] = groupIds.length
      ? await this.ds.query(`SELECT DISTINCT branch_id AS "branchId" FROM groups WHERE id = ANY($1)`, [groupIds])
      : [];
    return { groupIds, branchIds: rows.map((r) => r.branchId) };
  }

  async list(actor: Actor, q: ItemQuery = {}) {
    const where: string[] = [];
    const args: unknown[] = [];
    const add = (sql: string, v: unknown) => {
      args.push(v);
      where.push(sql.replace('?', `$${args.length}`));
    };
    if (q.branchId) add('i.branch_id = ?', q.branchId);
    if (q.category) add('i.category = ?', q.category);
    if (q.condition) add('i.condition = ?', q.condition);
    else where.push(`i.condition <> 'written_off'`);
    if (q.groupId) add('i.group_id = ?', q.groupId);
    if (q.q?.trim()) add(`(i.name ILIKE ? OR i.code ILIKE $${args.length + 1} OR i.notes ILIKE $${args.length + 1})`, `%${q.q.trim()}%`);
    if (q.low) where.push(`i.min_quantity IS NOT NULL AND i.quantity <= i.min_quantity`);
    if (actor.role === Role.MENTOR) {
      const s = await this.mentorScope(actor.id);
      args.push(s.branchIds, s.groupIds);
      where.push(`(i.branch_id = ANY($${args.length - 1}) OR i.group_id = ANY($${args.length}) OR i.branch_id IS NULL)`);
    }
    const rows: (Record<string, unknown> & { price: number | null })[] = await this.ds.query(
      `${ITEM_SELECT}${where.length ? ` AND ${where.join(' AND ')}` : ''} ORDER BY i.category, i.name, i.code NULLS LAST`,
      args,
    );
    // money is the admins' business
    return actor.role === Role.ADMIN ? rows : rows.map(({ price: _p, ...r }) => r);
  }

  async get(actor: Actor, id: string) {
    const [row] = await this.ds.query(`${ITEM_SELECT} AND i.id = $1`, [id]);
    if (!row) throw new NotFoundException('Позиция не найдена');
    if (actor.role === Role.MENTOR) {
      const s = await this.mentorScope(actor.id);
      if (row.branchId && !s.branchIds.includes(row.branchId) && !(row.groupId && s.groupIds.includes(row.groupId)))
        throw new ForbiddenException('Нет доступа к этой позиции');
      delete row.price;
    }
    return row;
  }

  /** Numbers for the tiles and for the AI: how much, what is broken, what runs out, kits vs children. */
  async summary(branchId?: string) {
    const args = branchId ? [branchId] : [];
    const byBranch = branchId ? 'AND i.branch_id = $1' : '';
    const [totals] = await this.ds.query(
      `SELECT count(*)::int AS lines,
              coalesce(sum(i.quantity), 0)::int AS units,
              coalesce(sum(i.quantity) FILTER (WHERE i.category = 'kit' AND i.condition = 'ok'), 0)::int AS "kitsOk",
              count(*) FILTER (WHERE i.condition IN ('repair', 'broken'))::int AS "needRepair",
              count(*) FILTER (WHERE i.min_quantity IS NOT NULL AND i.quantity <= i.min_quantity)::int AS low,
              coalesce(sum(i.price * i.quantity), 0)::float8 AS value
         FROM inventory_items i
        WHERE i.deleted_at IS NULL AND i.condition <> 'written_off' ${byBranch}`,
      args,
    );
    const [{ openReports }] = await this.ds.query(
      `SELECT count(*)::int AS "openReports" FROM inventory_moves r JOIN inventory_items i ON i.id = r.item_id
        WHERE r.kind = 'report' AND NOT r.resolved AND r.deleted_at IS NULL AND i.deleted_at IS NULL ${byBranch}`,
      args,
    );
    // a kit serves a pair of children: the biggest group of a branch needs capacity/2 working kits at once
    const coverage: { branchId: string; branch: string; kitsOk: number; biggestGroup: number; kitsNeeded: number }[] = await this.ds.query(
      `SELECT b.id AS "branchId", b.name AS branch,
              coalesce((SELECT sum(i.quantity) FROM inventory_items i
                         WHERE i.branch_id = b.id AND i.category = 'kit' AND i.condition = 'ok' AND i.deleted_at IS NULL), 0)::int AS "kitsOk",
              coalesce(max(g.capacity), 0)::int AS "biggestGroup",
              ceil(coalesce(max(g.capacity), 0) / 2.0)::int AS "kitsNeeded"
         FROM branches b
         LEFT JOIN groups g ON g.branch_id = b.id AND g.deleted_at IS NULL AND g.status IN ('active', 'recruiting')
        WHERE b.deleted_at IS NULL AND b.is_active ${branchId ? 'AND b.id = $1' : ''}
        GROUP BY b.id, b.name
        ORDER BY b.name`,
      args,
    );
    return { ...totals, openReports, coverage };
  }

  async create(actor: Actor, dto: ItemInput) {
    if (!dto.name?.trim()) throw new BadRequestException('Укажите название');
    const item = await this.ds.transaction(async (m) => {
      const saved = await m.save(
        InventoryItem,
        m.create(InventoryItem, {
          name: dto.name!.trim(),
          category: dto.category ?? InventoryCategory.KIT,
          code: dto.code?.trim() || null,
          branchId: dto.branchId ?? null,
          groupId: dto.groupId ?? null,
          quantity: dto.quantity ?? 1,
          minQuantity: dto.minQuantity ?? null,
          condition: dto.condition ?? InventoryCondition.OK,
          price: dto.price ?? null,
          notes: dto.notes?.trim() || null,
        }),
      );
      await m.save(
        InventoryMove,
        m.create(InventoryMove, {
          itemId: saved.id,
          kind: InventoryMoveKind.IN,
          quantity: saved.quantity,
          toBranchId: saved.branchId,
          comment: 'Поставлено на учёт',
          userId: actor.id,
        }),
      );
      await this.audit.log(actor, 'inventory.create', 'inventory', saved.id, { name: saved.name, quantity: saved.quantity }, m);
      return saved;
    });
    return this.get(actor, item.id);
  }

  async update(actor: Actor, id: string, dto: ItemInput) {
    const item = await this.ds.getRepository(InventoryItem).findOne({ where: { id } });
    if (!item) throw new NotFoundException('Позиция не найдена');
    const patch: Partial<InventoryItem> = {};
    if (dto.name !== undefined) {
      if (!dto.name.trim()) throw new BadRequestException('Укажите название');
      patch.name = dto.name.trim();
    }
    if (dto.category !== undefined) patch.category = dto.category;
    if (dto.code !== undefined) patch.code = dto.code?.trim() || null;
    if (dto.branchId !== undefined) patch.branchId = dto.branchId;
    if (dto.groupId !== undefined) patch.groupId = dto.groupId;
    if (dto.minQuantity !== undefined) patch.minQuantity = dto.minQuantity;
    if (dto.condition !== undefined) patch.condition = dto.condition;
    if (dto.price !== undefined) patch.price = dto.price;
    if (dto.notes !== undefined) patch.notes = dto.notes?.trim() || null;
    // quantity changes go through moves so the history stays complete
    if (dto.quantity !== undefined && dto.quantity !== item.quantity) {
      await this.move(actor, id, { kind: InventoryMoveKind.COUNT, quantity: dto.quantity, comment: 'Исправлено в карточке' });
    }
    await this.ds.getRepository(InventoryItem).update(id, patch);
    await this.audit.log(actor, 'inventory.update', 'inventory', id, patch);
    return this.get(actor, id);
  }

  async remove(actor: Actor, id: string) {
    const item = await this.ds.getRepository(InventoryItem).findOne({ where: { id } });
    if (!item) throw new NotFoundException('Позиция не найдена');
    await this.ds.getRepository(InventoryItem).softDelete(id);
    await this.audit.log(actor, 'inventory.delete', 'inventory', id, { name: item.name });
    return { ok: true };
  }

  async moves(actor: Actor, id: string) {
    await this.get(actor, id);
    return this.ds.query(
      `SELECT m.id, m.kind, m.quantity, m.comment, m.resolved, m.created_at AS "createdAt",
              u.full_name AS "userName", fb.name AS "fromBranch", tb.name AS "toBranch"
         FROM inventory_moves m
         LEFT JOIN users u ON u.id = m.user_id
         LEFT JOIN branches fb ON fb.id = m.from_branch_id
         LEFT JOIN branches tb ON tb.id = m.to_branch_id
        WHERE m.item_id = $1 AND m.deleted_at IS NULL
        ORDER BY m.created_at DESC
        LIMIT 200`,
      [id],
    );
  }

  /** Applies a movement to the item and records it. Admins only (mentors use `report`). */
  async move(actor: Actor, id: string, dto: MoveInput, manager?: EntityManager) {
    const run = async (m: EntityManager) => {
      const item = await m.getRepository(InventoryItem).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!item) throw new NotFoundException('Позиция не найдена');
      const qty = dto.quantity ?? null;
      const patch: Partial<InventoryItem> = {};
      let fromBranchId: string | null = null;
      let toBranchId: string | null = null;
      switch (dto.kind) {
        case InventoryMoveKind.IN:
          if (!qty || qty < 1) throw new BadRequestException('Сколько штук пришло?');
          patch.quantity = item.quantity + qty;
          break;
        case InventoryMoveKind.OUT:
          if (!qty || qty < 1) throw new BadRequestException('Сколько штук списать в расход?');
          if (qty > item.quantity) throw new BadRequestException(`На учёте только ${item.quantity} шт.`);
          patch.quantity = item.quantity - qty;
          break;
        case InventoryMoveKind.COUNT:
          if (qty === null || qty < 0) throw new BadRequestException('Сколько насчитали?');
          patch.quantity = qty;
          break;
        case InventoryMoveKind.TRANSFER:
          if (dto.toBranchId === undefined && dto.toGroupId === undefined) throw new BadRequestException('Куда переместить?');
          fromBranchId = item.branchId;
          if (dto.toBranchId !== undefined) patch.branchId = toBranchId = dto.toBranchId;
          if (dto.toGroupId !== undefined) patch.groupId = dto.toGroupId;
          break;
        case InventoryMoveKind.REPORT:
          throw new BadRequestException('Сообщение о поломке отправляется отдельно');
        default:
          patch.condition = CONDITION_AFTER[dto.kind];
      }
      if (Object.keys(patch).length) await m.update(InventoryItem, id, patch);
      const move = await m.save(
        InventoryMove,
        m.create(InventoryMove, {
          itemId: id,
          kind: dto.kind,
          quantity: qty,
          fromBranchId,
          toBranchId,
          comment: dto.comment?.trim() || null,
          userId: actor.id,
        }),
      );
      // fixing or writing off closes what mentors reported
      if (dto.kind === InventoryMoveKind.FIXED || dto.kind === InventoryMoveKind.WRITE_OFF)
        await m.update(InventoryMove, { itemId: id, kind: InventoryMoveKind.REPORT, resolved: false }, { resolved: true });
      await this.audit.log(actor, `inventory.${dto.kind}`, 'inventory', id, { quantity: qty, comment: move.comment }, m);
      return move;
    };
    const move = manager ? await run(manager) : await this.ds.transaction(run);
    return { move, item: await this.get(actor, id) };
  }

  /** A mentor (or admin) reports a problem: the item goes to «needs repair» and every admin is notified. */
  async report(actor: Actor, dto: { itemId: string; comment: string; broken?: boolean }) {
    const item = await this.get(actor, dto.itemId);
    const comment = dto.comment.trim();
    if (!comment) throw new BadRequestException('Опишите, что случилось');
    const move = await this.ds.transaction(async (m) => {
      const saved = await m.save(InventoryMove, m.create(InventoryMove, { itemId: item.id, kind: InventoryMoveKind.REPORT, comment, userId: actor.id }));
      if (dto.broken && item.condition === InventoryCondition.OK) await m.update(InventoryItem, item.id, { condition: InventoryCondition.REPAIR });
      await this.audit.log(actor, 'inventory.report', 'inventory', item.id, { comment }, m);
      return saved;
    });
    const label = item.code ? `${item.name} (${item.code})` : item.name;
    await this.notifications.notifyAdmins({
      type: 'inventory.report',
      title: `Инвентарь: ${label}`,
      body: `${actor.fullName}: ${comment}`.slice(0, 500),
      link: `/admin/inventory?item=${item.id}`,
    });
    return move;
  }

  async reports(open = true) {
    return this.ds.query(
      `SELECT m.id, m.comment, m.created_at AS "createdAt", m.resolved, u.full_name AS "userName",
              i.id AS "itemId", i.name AS "itemName", i.code AS "itemCode", b.name AS "branchName"
         FROM inventory_moves m
         JOIN inventory_items i ON i.id = m.item_id AND i.deleted_at IS NULL
         LEFT JOIN users u ON u.id = m.user_id
         LEFT JOIN branches b ON b.id = i.branch_id
        WHERE m.kind = 'report' AND m.deleted_at IS NULL ${open ? 'AND NOT m.resolved' : ''}
        ORDER BY m.created_at DESC
        LIMIT 100`,
    );
  }

  async resolve(actor: Actor, moveId: string) {
    const r = await this.ds.getRepository(InventoryMove).update({ id: moveId, kind: InventoryMoveKind.REPORT }, { resolved: true });
    if (!r.affected) throw new NotFoundException('Сообщение не найдено');
    await this.audit.log(actor, 'inventory.resolve', 'inventory_move', moveId);
    return { ok: true };
  }
}
