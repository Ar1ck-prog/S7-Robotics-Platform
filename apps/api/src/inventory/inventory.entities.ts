import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { Branch, Group } from '../center/center.entities';
import { AppBaseEntity, bigintMoney } from '../common/entities/base.entity';
import { User } from '../users/user.entity';

export enum InventoryCategory {
  KIT = 'kit',
  TABLET = 'tablet',
  COMPUTER = 'computer',
  SPARE = 'spare',
  FURNITURE = 'furniture',
  OTHER = 'other',
}

export enum InventoryCondition {
  OK = 'ok',
  REPAIR = 'repair',
  BROKEN = 'broken',
  WRITTEN_OFF = 'written_off',
}

/**
 * One line of the centre's stock: a LEGO kit, a tablet, a box of spare parts.
 * Countable things (batteries, spare motors) use `quantity`; numbered things (kit №7) are one line each.
 */
@Entity('inventory_items')
export class InventoryItem extends AppBaseEntity {
  @Column({ type: 'varchar', length: 160 })
  name: string;

  @Index()
  @Column({ type: 'enum', enum: InventoryCategory, enumName: 'inventory_category', default: InventoryCategory.KIT })
  category: InventoryCategory;

  /** inventory number written on the box, e.g. «WD-07» */
  @Column({ type: 'varchar', length: 40, nullable: true })
  code: string | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @ManyToOne(() => Branch, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'branch_id', foreignKeyConstraintName: 'FK_inventory_items_branch' })
  branch?: Branch | null;

  /** kept for one group (e.g. the kits of A1) */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  groupId: string | null;

  @ManyToOne(() => Group, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'group_id', foreignKeyConstraintName: 'FK_inventory_items_group' })
  group?: Group | null;

  @Column({ type: 'int', default: 1 })
  quantity: number;

  /** «Мало» when quantity falls to this number or below */
  @Column({ type: 'int', nullable: true })
  minQuantity: number | null;

  @Index()
  @Column({ type: 'enum', enum: InventoryCondition, enumName: 'inventory_condition', default: InventoryCondition.OK })
  condition: InventoryCondition;

  /** purchase price of one unit, tiyn */
  @Column({ type: 'bigint', nullable: true, transformer: bigintMoney })
  price: number | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;
}

export enum InventoryMoveKind {
  /** bought / received: quantity up */
  IN = 'in',
  /** used up / given away: quantity down */
  OUT = 'out',
  /** moved to another branch or group */
  TRANSFER = 'transfer',
  /** sent to repair (condition → repair) */
  REPAIR = 'repair',
  /** back in order (condition → ok) */
  FIXED = 'fixed',
  /** written off (condition → written_off) */
  WRITE_OFF = 'write_off',
  /** a mentor reported a problem (missing parts, broken motor) */
  REPORT = 'report',
  /** stock count: quantity set to the counted number */
  COUNT = 'count',
}

/** History of every change of an item: who, when, what and why. */
@Entity('inventory_moves')
export class InventoryMove extends AppBaseEntity {
  @Index()
  @Column({ type: 'uuid' })
  itemId: string;

  @ManyToOne(() => InventoryItem, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'item_id', foreignKeyConstraintName: 'FK_inventory_moves_item' })
  item?: InventoryItem;

  @Column({ type: 'enum', enum: InventoryMoveKind, enumName: 'inventory_move_kind' })
  kind: InventoryMoveKind;

  /** units moved (in/out/count: the number; others: null) */
  @Column({ type: 'int', nullable: true })
  quantity: number | null;

  @Column({ type: 'uuid', nullable: true })
  fromBranchId: string | null;

  @Column({ type: 'uuid', nullable: true })
  toBranchId: string | null;

  @Column({ type: 'text', nullable: true })
  comment: string | null;

  @Column({ type: 'uuid', nullable: true })
  userId: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'FK_inventory_moves_user' })
  user?: User | null;

  /** a mentor's report stays open until an admin handles it */
  @Column({ type: 'boolean', default: false })
  resolved: boolean;
}
