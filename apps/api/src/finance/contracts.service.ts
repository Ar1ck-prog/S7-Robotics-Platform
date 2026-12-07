import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { readFile, unlink } from 'node:fs/promises';
import { extname } from 'node:path';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { todayLocal } from '../common/time';
import { loadEnv } from '../config/env';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';
import { StorageService } from '../storage/storage.service';
import { Role } from '../users/user.entity';
import { BillingService } from './billing.service';
import { DEFAULT_CONTRACT_TEMPLATE, fillTemplate, renderContractPdf } from './contract-pdf';
import { Contract, ContractStatus, ContractTemplate, Discount, DiscountKind, Tariff } from './finance.entities';
import { discountAmount, fmtMoney } from './money';

export interface ContractInput {
  studentId: string;
  parentId: string;
  tariffId: string;
  discountId?: string | null;
  templateId?: string | null;
  groupId?: string | null;
  startDate: string;
  endDate?: string | null;
  paymentDay?: number | null;
  notes?: string | null;
  activate?: boolean;
}

const ruDate = (d: string | null) =>
  d
    ? new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' })
        .format(new Date(`${d}T00:00:00Z`))
        .replace(/\s?г\.$/, '')
    : '—';
const fmtPhone = (p: string) => {
  const d = p.replace(/\D/g, '');
  return d.length === 11 ? `+${d[0]} ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9)}` : p;
};

/** Price list, discounts, templates and contracts (spec 5.4, 5.5). */
@Injectable()
export class ContractsService {
  private readonly log = new Logger('Contracts');

  constructor(
    private readonly ds: DataSource,
    private readonly settings: SettingsService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly billing: BillingService,
  ) {}

  /* ---------- tariffs & discounts & templates (simple CRUD, every change audited) ---------- */

  tariffs() {
    return this.ds.query(
      `SELECT t.id, t.name, t.course_id AS "courseId", c.name AS "courseName", t.type, t.price::float8 AS price, t.lessons_per_period AS "lessonsPerPeriod",
              t.description, t.is_active AS "isActive",
              (SELECT count(*)::int FROM contracts x WHERE x.tariff_id = t.id AND x.status = 'active' AND x.deleted_at IS NULL) AS contracts
         FROM tariffs t LEFT JOIN courses c ON c.id = t.course_id WHERE t.deleted_at IS NULL ORDER BY t.is_active DESC, t.name`,
    );
  }

  async saveTariff(actor: Actor, id: string | null, dto: Partial<Tariff>) {
    const repo = this.ds.getRepository(Tariff);
    const row = id ? await repo.findOneOrFail({ where: { id } }) : repo.create();
    Object.assign(row, dto);
    const saved = await repo.save(row);
    await this.audit.log(actor, id ? 'tariff.update' : 'tariff.create', 'tariff', saved.id, dto);
    return saved;
  }

  discounts() {
    return this.ds.query(
      `SELECT d.id, d.name, d.kind, d.value::float8 AS value, d.reason, d.valid_to::text AS "validTo", d.is_active AS "isActive",
              (SELECT count(*)::int FROM contracts x WHERE x.discount_id = d.id AND x.status = 'active' AND x.deleted_at IS NULL) AS contracts
         FROM discounts d WHERE d.deleted_at IS NULL ORDER BY d.is_active DESC, d.name`,
    );
  }

  async saveDiscount(actor: Actor, id: string | null, dto: Partial<Discount>) {
    if (dto.kind === DiscountKind.PERCENT && dto.value !== undefined && (dto.value < 0 || dto.value > 100))
      throw new BadRequestException('Процент — от 0 до 100');
    const repo = this.ds.getRepository(Discount);
    const row = id ? await repo.findOneOrFail({ where: { id } }) : repo.create();
    Object.assign(row, dto);
    const saved = await repo.save(row);
    await this.audit.log(actor, id ? 'discount.update' : 'discount.create', 'discount', saved.id, dto);
    return saved;
  }

  async templates() {
    const repo = this.ds.getRepository(ContractTemplate);
    if (!(await repo.count())) await repo.save(repo.create({ name: 'Стандартный договор', body: DEFAULT_CONTRACT_TEMPLATE, isDefault: true }));
    return repo.find({ order: { isDefault: 'DESC', name: 'ASC' } });
  }

  async saveTemplate(actor: Actor, id: string | null, dto: Partial<ContractTemplate>) {
    const repo = this.ds.getRepository(ContractTemplate);
    const row = id ? await repo.findOneOrFail({ where: { id } }) : repo.create();
    Object.assign(row, dto);
    if (dto.isDefault) await repo.update({}, { isDefault: false });
    const saved = await repo.save(row);
    await this.audit.log(actor, id ? 'template.update' : 'template.create', 'contract_template', saved.id, { name: saved.name });
    return saved;
  }

  /* ---------- contracts ---------- */

  private select(where: string) {
    return `SELECT c.id, c.number, c.status, c.start_date::text AS "startDate", c.end_date::text AS "endDate", c.payment_day AS "paymentDay",
                   c.signed_at::text AS "signedAt", c.terminated_at::text AS "terminatedAt", c.termination_reason AS "terminationReason", c.notes,
                   c.scan_key IS NOT NULL AS "hasScan", c.created_at AS "createdAt",
                   c.parent_id AS "parentId", p.full_name AS "parentName", p.phone AS "parentPhone",
                   c.student_id AS "studentId", s.full_name AS "studentName",
                   c.tariff_id AS "tariffId", t.name AS "tariffName", t.price::float8 AS "tariffPrice", t.type AS "tariffType",
                   c.discount_id AS "discountId", d.name AS "discountName", d.kind AS "discountKind", d.value::float8 AS "discountValue",
                   c.group_id AS "groupId", g.name AS "groupName", c.template_id AS "templateId",
                   (SELECT COALESCE(sum(i.amount - i.paid_amount), 0)::float8 FROM invoices i WHERE i.contract_id = c.id AND i.deleted_at IS NULL AND i.status IN ('unpaid','partial','overdue')) AS debt
              FROM contracts c
              JOIN users p ON p.id = c.parent_id JOIN students s ON s.id = c.student_id JOIN tariffs t ON t.id = c.tariff_id
              LEFT JOIN discounts d ON d.id = c.discount_id LEFT JOIN groups g ON g.id = c.group_id
             WHERE c.deleted_at IS NULL AND ${where}`;
  }

  async list(q: { status?: ContractStatus; q?: string; studentId?: string; parentId?: string }) {
    const params: unknown[] = [];
    const cond = ['TRUE'];
    if (q.status) {
      params.push(q.status);
      cond.push(`c.status = $${params.length}`);
    }
    if (q.studentId) {
      params.push(q.studentId);
      cond.push(`c.student_id = $${params.length}`);
    }
    if (q.parentId) {
      params.push(q.parentId);
      cond.push(`c.parent_id = $${params.length}`);
    }
    if (q.q?.trim()) {
      params.push(`%${q.q.trim()}%`);
      const n = params.length;
      cond.push(`(c.number ILIKE $${n} OR s.full_name ILIKE $${n} OR p.full_name ILIKE $${n} OR p.phone LIKE $${n})`);
    }
    return this.ds.query(`${this.select(cond.join(' AND '))} ORDER BY c.status = 'active' DESC, c.created_at DESC LIMIT 500`, params);
  }

  async get(actor: Actor, id: string) {
    const [c] = await this.ds.query(this.select('c.id = $1'), [id]);
    if (!c) throw new NotFoundException('Договор не найден');
    if (actor.role === Role.PARENT && c.parentId !== actor.id) throw new ForbiddenException();
    if (actor.role === Role.MENTOR) throw new ForbiddenException();
    return c;
  }

  private async nextNumber() {
    const prefix = 'S7';
    const year = todayLocal().slice(0, 4);
    const [{ n }] = await this.ds.query(`SELECT COALESCE(max(substring(number from '(\\d+)$')::int), 0) + 1 AS n FROM contracts WHERE number LIKE $1`, [
      `${prefix}-${year}-%`,
    ]);
    return `${prefix}-${year}-${String(n).padStart(4, '0')}`;
  }

  async create(actor: Actor, dto: ContractInput) {
    const link = await this.ds.query(`SELECT 1 FROM parent_students WHERE parent_id = $1 AND student_id = $2 AND deleted_at IS NULL`, [
      dto.parentId,
      dto.studentId,
    ]);
    if (!link.length) throw new BadRequestException('Этот родитель не привязан к ребёнку');
    const tariff = await this.ds.getRepository(Tariff).findOne({ where: { id: dto.tariffId } });
    if (!tariff?.isActive) throw new BadRequestException('Тариф не найден или выключен');
    if (dto.endDate && dto.endDate < dto.startDate) throw new BadRequestException('Дата окончания раньше начала');
    let groupId = dto.groupId ?? null;
    if (!groupId) {
      const [e] = await this.ds.query(
        `SELECT group_id FROM group_enrollments WHERE student_id = $1 AND end_date IS NULL AND deleted_at IS NULL ORDER BY start_date DESC LIMIT 1`,
        [dto.studentId],
      );
      groupId = e?.group_id ?? null;
    }
    const repo = this.ds.getRepository(Contract);
    const c = await repo.save(
      repo.create({
        number: await this.nextNumber(),
        parentId: dto.parentId,
        studentId: dto.studentId,
        tariffId: dto.tariffId,
        discountId: dto.discountId ?? null,
        templateId: dto.templateId ?? null,
        groupId,
        startDate: dto.startDate,
        endDate: dto.endDate ?? null,
        paymentDay: dto.paymentDay ?? null,
        notes: dto.notes ?? null,
        status: ContractStatus.DRAFT,
        createdById: actor.id,
      }),
    );
    await this.audit.log(actor, 'contract.create', 'contract', c.id, { number: c.number, tariffId: c.tariffId, discountId: c.discountId });
    if (dto.activate) return this.activate(actor, c.id);
    return this.get(actor, c.id);
  }

  async update(actor: Actor, id: string, dto: Partial<ContractInput>) {
    const c = await this.ds.getRepository(Contract).findOneOrFail({ where: { id } });
    if (c.status === ContractStatus.TERMINATED || c.status === ContractStatus.EXPIRED) throw new BadRequestException('Договор закрыт');
    const patch: Partial<Contract> = {};
    for (const k of ['tariffId', 'discountId', 'templateId', 'groupId', 'startDate', 'endDate', 'paymentDay', 'notes'] as const) {
      if (dto[k] !== undefined) (patch as Record<string, unknown>)[k] = dto[k];
    }
    await this.ds.getRepository(Contract).update(id, { ...patch, pdfKey: null });
    await this.audit.log(actor, 'contract.update', 'contract', id, patch);
    return this.get(actor, id);
  }

  /** Activation makes the contract billable; the current month is billed right away. */
  async activate(actor: Actor, id: string) {
    const c = await this.ds.getRepository(Contract).findOneOrFail({ where: { id } });
    if (c.status !== ContractStatus.DRAFT) throw new BadRequestException('Активировать можно только черновик');
    await this.ds.getRepository(Contract).update(id, { status: ContractStatus.ACTIVE });
    await this.audit.log(actor, 'contract.activate', 'contract', id, { number: c.number });
    await this.billing.generateOne(actor, id, `${todayLocal().slice(0, 8)}01`);
    await this.ensurePdf(id, true).catch((e) => this.log.warn(`pdf: ${(e as Error).message}`));
    return this.get(actor, id);
  }

  async terminate(actor: Actor, id: string, dto: { date?: string; reason?: string }) {
    const c = await this.ds.getRepository(Contract).findOneOrFail({ where: { id } });
    if (c.status !== ContractStatus.ACTIVE && c.status !== ContractStatus.DRAFT) throw new BadRequestException('Договор уже закрыт');
    const date = dto.date ?? todayLocal();
    await this.ds
      .getRepository(Contract)
      .update(id, { status: ContractStatus.TERMINATED, terminatedAt: date, terminationReason: dto.reason ?? null, endDate: date });
    await this.audit.log(actor, 'contract.terminate', 'contract', id, { date, reason: dto.reason });
    return this.get(actor, id);
  }

  /** Prolongation: same terms, new end date. */
  async prolong(actor: Actor, id: string, endDate: string) {
    const c = await this.ds.getRepository(Contract).findOneOrFail({ where: { id } });
    if (endDate <= (c.endDate ?? c.startDate)) throw new BadRequestException('Новая дата должна быть позже текущей');
    await this.ds
      .getRepository(Contract)
      .update(id, { endDate, status: c.status === ContractStatus.EXPIRED ? ContractStatus.ACTIVE : c.status, expiryNotifiedAt: null, pdfKey: null });
    await this.audit.log(actor, 'contract.prolong', 'contract', id, { from: c.endDate, to: endDate });
    return this.get(actor, id);
  }

  async remove(actor: Actor, id: string) {
    const c = await this.ds.getRepository(Contract).findOneOrFail({ where: { id } });
    if (c.status !== ContractStatus.DRAFT) throw new BadRequestException('Удалить можно только черновик — действующий договор расторгните');
    await this.ds.getRepository(Contract).softDelete(id);
    await this.audit.log(actor, 'contract.delete', 'contract', id, { number: c.number });
    return { ok: true };
  }

  /* ---------- PDF ---------- */

  async render(id: string) {
    const c = await this.ds.getRepository(Contract).findOneOrFail({ where: { id } });
    const [row] = await this.ds.query(this.select('c.id = $1'), [id]);
    const [extra] = await this.ds.query(
      `SELECT s.birth_date::text AS "birthDate", t.lessons_per_period AS lessons FROM students s, tariffs t WHERE s.id = $1 AND t.id = $2`,
      [c.studentId, c.tariffId],
    );
    const templates = await this.templates();
    const tpl = templates.find((t) => t.id === c.templateId) ?? templates.find((t) => t.isDefault) ?? templates[0];
    const req = await this.settings.get('center.requisites');
    const discount = row.discountId ? { name: row.discountName, kind: row.discountKind as DiscountKind, value: row.discountValue } : null;
    const final = row.tariffPrice - discountAmount(discount, row.tariffPrice);
    const values: Record<string, string> = {
      'contract.number': c.number,
      'contract.date': ruDate(c.createdAt.toISOString().slice(0, 10)),
      'contract.start': ruDate(c.startDate),
      'contract.end': c.endDate ? ruDate(c.endDate) : 'бессрочно',
      'parent.full_name': row.parentName,
      'parent.phone': fmtPhone(row.parentPhone),
      'student.full_name': row.studentName,
      'student.birth_date': extra?.birthDate ? ruDate(extra.birthDate) : '—',
      'group.name': row.groupName ?? '—',
      'tariff.name': row.tariffName,
      'tariff.price': fmtMoney(row.tariffPrice),
      'tariff.lessons': String(extra?.lessons ?? ''),
      'discount.name': discount ? `${discount.name} (${discount.kind === DiscountKind.PERCENT ? `${discount.value}%` : fmtMoney(discount.value)})` : 'нет',
      'discount.value': discount ? (discount.kind === DiscountKind.PERCENT ? `${discount.value}%` : fmtMoney(discount.value)) : '0',
      'price.final': fmtMoney(final),
      'payment.day': String(c.paymentDay ?? (await this.settings.get('payments.defaultDueDay'))),
      'center.legal_name': req.legalName,
      'center.bin': req.bin,
      'center.bank': req.bank,
      'center.iban': req.iban,
      'center.address': req.address,
      'center.phone': req.phone,
    };
    return { contract: c, pdf: await renderContractPdf(`Договор ${c.number}`, fillTemplate(tpl.body, values), `Договор ${c.number}`) };
  }

  /** Stored PDF; drafts are always re-rendered so edits show up. */
  async ensurePdf(id: string, force = false) {
    const c = await this.ds.getRepository(Contract).findOneOrFail({ where: { id } });
    if (!force && c.pdfKey && c.status !== ContractStatus.DRAFT && (await this.storage.exists(c.pdfKey))) return { key: c.pdfKey, number: c.number };
    const { pdf } = await this.render(id);
    const key = `contracts/${id}/${c.number}.pdf`;
    await this.storage.put(key, pdf, 'application/pdf');
    await this.ds.getRepository(Contract).update(id, { pdfKey: key });
    return { key, number: c.number };
  }

  async pdf(actor: Actor, id: string) {
    const c = await this.get(actor, id);
    if (actor.role === Role.PARENT && c.status === 'draft') throw new ForbiddenException();
    const { key, number } = await this.ensurePdf(id);
    return { ...(await this.storage.getObject(key)), filename: `Договор ${number}.pdf` };
  }

  /** Signed scan upload (signing happens on paper). */
  async uploadScan(actor: Actor, id: string, file: { path: string; originalname: string; mimetype: string; size: number }) {
    try {
      const c = await this.ds.getRepository(Contract).findOneOrFail({ where: { id } });
      const ext = extname(file.originalname).toLowerCase() || '.pdf';
      if (!['.pdf', '.jpg', '.jpeg', '.png'].includes(ext)) throw new BadRequestException('Загрузите PDF или фото');
      if (file.size > 20 * 1024 * 1024) throw new BadRequestException('Файл больше 20 МБ');
      const key = `contracts/${id}/scan${ext}`;
      await this.storage.put(key, await readFile(file.path), file.mimetype);
      await this.ds.getRepository(Contract).update(id, { scanKey: key, signedAt: todayLocal() });
      await this.audit.log(actor, 'contract.scan', 'contract', id, { number: c.number });
      return this.get(actor, id);
    } finally {
      await unlink(file.path).catch(() => undefined);
    }
  }

  async scan(actor: Actor, id: string) {
    await this.get(actor, id);
    const c = await this.ds.getRepository(Contract).findOneOrFail({ where: { id } });
    if (!c.scanKey) throw new NotFoundException('Скан не загружен');
    return { ...(await this.storage.getObject(c.scanKey)), filename: `Скан ${c.number}${extname(c.scanKey)}` };
  }

  /* ---------- expiry ---------- */

  /** Daily: expire ended contracts, warn admins N days before the end. */
  async runExpiry() {
    const today = todayLocal();
    const expired = await this.ds.query(
      `UPDATE contracts SET status = 'expired', updated_at = now() WHERE deleted_at IS NULL AND status = 'active' AND end_date < $1 RETURNING id`,
      [today],
    );
    const days = await this.settings.get('contracts.expiryReminderDays');
    const soon: { id: string; number: string; endDate: string; studentName: string }[] = await this.ds.query(
      `SELECT c.id, c.number, c.end_date::text AS "endDate", s.full_name AS "studentName" FROM contracts c JOIN students s ON s.id = c.student_id
        WHERE c.deleted_at IS NULL AND c.status = 'active' AND c.expiry_notified_at IS NULL AND c.end_date BETWEEN $1 AND ($1::date + $2::int)`,
      [today, days],
    );
    for (const c of soon) {
      await this.notifications.notifyAdmins({
        type: 'contract.expiring',
        title: `Заканчивается договор ${c.number}`,
        body: `${c.studentName} · до ${ruDate(c.endDate)}`,
        link: `/admin/contracts?contract=${c.id}`,
        dedupKey: `contract-expiring:${c.id}:${c.endDate}`,
      });
      await this.ds.getRepository(Contract).update(c.id, { expiryNotifiedAt: new Date() });
    }
    return { expired: expired[1] ?? expired.length, warned: soon.length };
  }

  @Cron(CronExpression.EVERY_HOUR)
  async cronExpiry() {
    if (loadEnv().NODE_ENV === 'test') return;
    await this.runExpiry().catch((e) => this.log.error(`expiry: ${(e as Error).message}`));
  }
}
