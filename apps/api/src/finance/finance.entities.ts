import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity, bigintMoney } from '../common/entities/base.entity';

/* ---------- prices ---------- */

export enum TariffType {
  MONTHLY = 'monthly',
  PER_LESSON = 'per_lesson',
  PACKAGE = 'package',
}

/** Price list entry. Prices live only here (never in code); invoices keep a snapshot, so a new price does not touch issued invoices. */
@Entity('tariffs')
export class Tariff extends AppBaseEntity {
  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'uuid', nullable: true })
  courseId: string | null;

  @Column({ type: 'enum', enum: TariffType, enumName: 'tariff_type' })
  type: TariffType;

  /** tiyn: per month (monthly), per lesson (per_lesson) or per package */
  @Column({ type: 'bigint', transformer: bigintMoney })
  price: number;

  /** Expected lessons per month (monthly) or lessons in the package; used when the schedule is not generated yet. */
  @Column({ type: 'int', default: 8 })
  lessonsPerPeriod: number;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;
}

export enum DiscountKind {
  PERCENT = 'percent',
  AMOUNT = 'amount',
}

export enum DiscountReason {
  SIBLING = 'sibling',
  LARGE_FAMILY = 'large_family',
  INDIVIDUAL = 'individual',
  PROMO = 'promo',
  OTHER = 'other',
}

@Entity('discounts')
export class Discount extends AppBaseEntity {
  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'enum', enum: DiscountKind, enumName: 'discount_kind' })
  kind: DiscountKind;

  /** percent (0–100) or tiyn */
  @Column({ type: 'bigint', transformer: bigintMoney })
  value: number;

  @Column({ type: 'enum', enum: DiscountReason, enumName: 'discount_reason', default: DiscountReason.OTHER })
  reason: DiscountReason;

  @Column({ type: 'date', nullable: true })
  validTo: string | null;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;
}

/* ---------- contracts ---------- */

@Entity('contract_templates')
export class ContractTemplate extends AppBaseEntity {
  @Column({ type: 'varchar', length: 120 })
  name: string;

  /** Plain text with {{placeholders}}; lines starting with "# " are headings. */
  @Column({ type: 'text' })
  body: string;

  @Column({ type: 'boolean', default: false })
  isDefault: boolean;
}

export enum ContractStatus {
  DRAFT = 'draft',
  ACTIVE = 'active',
  TERMINATED = 'terminated',
  EXPIRED = 'expired',
}

@Entity('contracts')
export class Contract extends AppBaseEntity {
  /** Explicit branch snapshot; groupId may be null for manually managed contracts. */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 40 })
  number: string;

  @Index()
  @Column({ type: 'uuid' })
  parentId: string;

  @Index()
  @Column({ type: 'uuid' })
  studentId: string;

  @Column({ type: 'uuid' })
  tariffId: string;

  @Column({ type: 'uuid', nullable: true })
  discountId: string | null;

  @Column({ type: 'uuid', nullable: true })
  templateId: string | null;

  @Column({ type: 'uuid', nullable: true })
  groupId: string | null;

  @Column({ type: 'date' })
  startDate: string;

  @Column({ type: 'date', nullable: true })
  endDate: string | null;

  @Index()
  @Column({ type: 'enum', enum: ContractStatus, enumName: 'contract_status', default: ContractStatus.DRAFT })
  status: ContractStatus;

  /** Day of month the invoice is due; null → settings payments.defaultDueDay */
  @Column({ type: 'int', nullable: true })
  paymentDay: number | null;

  @Column({ type: 'varchar', length: 400, nullable: true })
  pdfKey: string | null;

  @Column({ type: 'varchar', length: 400, nullable: true })
  scanKey: string | null;

  @Column({ type: 'date', nullable: true })
  signedAt: string | null;

  @Column({ type: 'date', nullable: true })
  terminatedAt: string | null;

  @Column({ type: 'text', nullable: true })
  terminationReason: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  expiryNotifiedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;
}

/* ---------- invoices & payments ---------- */

export enum InvoiceStatus {
  UNPAID = 'unpaid',
  PARTIAL = 'partial',
  PAID = 'paid',
  OVERDUE = 'overdue',
  CANCELLED = 'cancelled',
}

export interface InvoiceLine {
  label: string;
  formula?: string;
  amount: number;
}

export interface InvoiceBreakdown {
  tariffName: string;
  tariffType: TariffType;
  tariffPrice: number;
  lessonsInPeriod: number;
  lessonsBilled: number;
  pricePerLesson: number;
  base: number;
  discount: { name: string; amount: number } | null;
  recalcTotal: number;
  lines: InvoiceLine[];
}

@Entity('invoices')
@Index(['contractId', 'period'], { unique: true, where: 'deleted_at IS NULL' })
export class Invoice extends AppBaseEntity {
  /** Denormalized ownership for safe, indexed financial filtering. */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @Column({ type: 'uuid' })
  contractId: string;

  @Index()
  @Column({ type: 'uuid' })
  parentId: string;

  @Index()
  @Column({ type: 'uuid' })
  studentId: string;

  /** First day of the billed month */
  @Index()
  @Column({ type: 'date' })
  period: string;

  @Column({ type: 'bigint', transformer: bigintMoney })
  amount: number;

  @Column({ type: 'bigint', transformer: bigintMoney, default: 0 })
  paidAmount: number;

  @Column({ type: 'date' })
  dueDate: string;

  @Index()
  @Column({ type: 'enum', enum: InvoiceStatus, enumName: 'invoice_status', default: InvoiceStatus.UNPAID })
  status: InvoiceStatus;

  @Column({ type: 'jsonb' })
  breakdown: InvoiceBreakdown;

  @Column({ type: 'timestamptz', nullable: true })
  overdueNotifiedAt: Date | null;
}

@Entity('payments')
export class Payment extends AppBaseEntity {
  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @Index()
  @Column({ type: 'uuid' })
  invoiceId: string;

  @Index()
  @Column({ type: 'uuid' })
  parentId: string;

  @Column({ type: 'bigint', transformer: bigintMoney })
  amount: number;

  /** Just a label: cash / Kaspi transfer / card / other (no online payments). */
  @Column({ type: 'varchar', length: 40 })
  method: string;

  @Column({ type: 'date' })
  paidAt: string;

  @Column({ type: 'text', nullable: true })
  comment: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;
}

export enum RecalcReason {
  EXCUSED_ABSENCE = 'excused_absence',
  CENTER_CANCEL = 'center_cancel',
  UNEXCUSED_ABSENCE = 'unexcused_absence',
  MID_MONTH = 'mid_month',
  TRANSFER = 'transfer',
  MANUAL = 'manual',
}

/** ± correction of an invoice with a visible formula. Negative = credit to the family. */
@Entity('recalculations')
@Index(['contractId', 'lessonId', 'reason'], { unique: true, where: 'lesson_id IS NOT NULL AND deleted_at IS NULL' })
export class Recalculation extends AppBaseEntity {
  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @Index()
  @Column({ type: 'uuid' })
  contractId: string;

  /** Invoice the correction is applied to; null = waiting for the next invoice */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  invoiceId: string | null;

  @Column({ type: 'enum', enum: RecalcReason, enumName: 'recalc_reason' })
  reason: RecalcReason;

  @Column({ type: 'bigint', transformer: bigintMoney })
  amount: number;

  @Column({ type: 'text' })
  formula: string;

  @Column({ type: 'text', nullable: true })
  comment: string | null;

  @Column({ type: 'uuid', nullable: true })
  lessonId: string | null;

  @Column({ type: 'boolean', default: false })
  auto: boolean;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;
}

export enum ReminderKind {
  AUTO = 'auto',
  OVERDUE = 'overdue',
  MANUAL = 'manual',
}

export enum ReminderStatus {
  PENDING = 'pending',
  SENT = 'sent',
  CANCELLED = 'cancelled',
}

@Entity('payment_reminders')
export class PaymentReminder extends AppBaseEntity {
  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  invoiceId: string | null;

  @Index()
  @Column({ type: 'uuid' })
  parentId: string;

  @Index()
  @Column({ type: 'timestamptz' })
  remindAt: Date;

  @Column({ type: 'enum', enum: ReminderKind, enumName: 'reminder_kind', default: ReminderKind.AUTO })
  kind: ReminderKind;

  @Column({ type: 'text', nullable: true })
  text: string | null;

  @Index()
  @Column({ type: 'enum', enum: ReminderStatus, enumName: 'reminder_status', default: ReminderStatus.PENDING })
  status: ReminderStatus;

  @Column({ type: 'timestamptz', nullable: true })
  sentAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;
}

/* ---------- payroll & expenses ---------- */

export enum PaySchemeType {
  PER_LESSON = 'per_lesson',
  PER_STUDENT = 'per_student',
  SALARY = 'salary',
  PERCENT = 'percent',
}

@Entity('mentor_pay_schemes')
export class MentorPayScheme extends AppBaseEntity {
  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @Index({ unique: true, where: 'deleted_at IS NULL' })
  @Column({ type: 'uuid' })
  mentorId: string;

  @Column({ type: 'enum', enum: PaySchemeType, enumName: 'pay_scheme_type' })
  type: PaySchemeType;

  /** tiyn (per lesson / per student / monthly salary) or basis points for percent (2500 = 25 %) */
  @Column({ type: 'bigint', transformer: bigintMoney })
  rate: number;

  @Column({ type: 'text', nullable: true })
  comment: string | null;
}

export enum PayrollStatus {
  DRAFT = 'draft',
  APPROVED = 'approved',
  PAID = 'paid',
}

@Entity('mentor_payrolls')
@Index(['mentorId', 'period'], { unique: true, where: 'deleted_at IS NULL' })
export class MentorPayroll extends AppBaseEntity {
  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @Column({ type: 'uuid' })
  mentorId: string;

  @Index()
  @Column({ type: 'date' })
  period: string;

  @Column({ type: 'int', default: 0 })
  lessons: number;

  @Column({ type: 'int', default: 0 })
  students: number;

  @Column({ type: 'bigint', transformer: bigintMoney, default: 0 })
  revenue: number;

  @Column({ type: 'bigint', transformer: bigintMoney, default: 0 })
  base: number;

  @Column({ type: 'bigint', transformer: bigintMoney, default: 0 })
  bonus: number;

  @Column({ type: 'bigint', transformer: bigintMoney, default: 0 })
  deduction: number;

  @Column({ type: 'bigint', transformer: bigintMoney, default: 0 })
  total: number;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  breakdown: { scheme?: PaySchemeType; rate?: number; formula?: string };

  @Index()
  @Column({ type: 'enum', enum: PayrollStatus, enumName: 'payroll_status', default: PayrollStatus.DRAFT })
  status: PayrollStatus;

  @Column({ type: 'text', nullable: true })
  comment: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  approvedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  paidAt: Date | null;
}

@Entity('expenses')
export class Expense extends AppBaseEntity {
  @Index()
  @Column({ type: 'uuid', nullable: true })
  branchId: string | null;

  @Index()
  @Column({ type: 'varchar', length: 60 })
  category: string;

  @Column({ type: 'bigint', transformer: bigintMoney })
  amount: number;

  @Index()
  @Column({ type: 'date' })
  date: string;

  @Column({ type: 'text', nullable: true })
  comment: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;
}
