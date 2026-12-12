import { DataSource, EntityManager, IsNull } from 'typeorm';
import { AuditLog } from '../audit/audit-log.entity';
import { normalizePhone } from '../common/phone';
import { todayLocal } from '../common/time';
import { Contract, ContractStatus, Tariff, TariffType } from '../finance/finance.entities';
import { fmtMoney } from '../finance/money';
import { Role, User, UserStatus } from '../users/user.entity';
import { Branch, Course, Group, GroupEnrollment, GroupStatus, ParentStudent, Relation, Student, StudentStatus } from './center.entities';

/**
 * Import of the centre's student sheet (Google Sheets «Ученик» exported as CSV):
 *   ФИО ученика | Программа | Группа | Телефон | Дата оплаты | Стоимость | Когда оплачен | Использовано | (примечание)
 * Used by `npm run db:import-students`. The data itself (children and parent phones) never goes into the repository.
 */
export interface StudentRow {
  /** line in the file, for messages */
  line: number;
  fullName: string;
  /** course key («A», «B») or course name */
  program: string;
  /** group name as in the sheet: «A1», «S7 ST» */
  group: string;
  phone: string;
  /** day of month the family pays */
  paymentDay: number | null;
  /** monthly price, tenge */
  price: number | null;
  paidFor: string;
  used: string;
  note: string;
}

const COLUMNS: [keyof Omit<StudentRow, 'line'>, RegExp][] = [
  ['paidFor', /когда\s*оплач/i],
  ['paymentDay', /(дата|день)\s*оплат/i],
  ['fullName', /фио|ученик|^имя/i],
  ['program', /программ|курс/i],
  ['group', /групп/i],
  ['phone', /телефон|номер/i],
  ['price', /стоимост|цена|сумма/i],
  ['used', /использов/i],
  ['note', /примечан|коммент|заметк/i],
];

function splitCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.slice(0, src.indexOf('\n') >>> 0);
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) row.push(cell), (cell = '');
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell), rows.push(row), (row = []), (cell = '');
    } else cell += ch;
  }
  if (cell || row.length) row.push(cell), rows.push(row);
  return rows.map((r) => r.map((c) => c.trim()));
}

/**
 * Rows with a child's name. Title rows above the header are skipped; an empty «Программа»/«Группа» repeats the one
 * above (merged cells of the sheet export empty).
 */
export function parseStudentsCsv(text: string): StudentRow[] {
  const rows = splitCsv(text);
  // the header is the first row where at least three known columns are recognised (a title like «… ученики» is not)
  const head = rows.findIndex((r) => COLUMNS.filter(([, re]) => r.some((c) => re.test(c))).length >= 3);
  if (head < 0) throw new Error('В файле нет строки заголовков (колонка «ФИО ученика»)');
  const index = new Map<keyof Omit<StudentRow, 'line'>, number>();
  rows[head].forEach((title, i) => {
    const hit = COLUMNS.find(([k, re]) => !index.has(k) && re.test(title));
    if (hit) index.set(hit[0], i);
  });
  // the notes column of the sheet has no title: the first untitled column after the known ones
  if (!index.has('note')) {
    const last = Math.max(...index.values());
    const untitled = rows[head].findIndex((t, i) => i > last && !t);
    index.set('note', untitled >= 0 ? untitled : last + 1);
  }
  for (const k of ['fullName', 'program', 'group'] as const) if (!index.has(k)) throw new Error(`Нет колонки «${k === 'fullName' ? 'ФИО ученика' : k === 'program' ? 'Программа' : 'Группа'}»`);

  const out: StudentRow[] = [];
  let program = '';
  let group = '';
  for (let r = head + 1; r < rows.length; r++) {
    const get = (k: keyof Omit<StudentRow, 'line'>) => (index.has(k) ? (rows[r][index.get(k)!] ?? '') : '');
    if (get('program')) program = get('program');
    if (get('group')) group = get('group');
    const fullName = get('fullName').replace(/\s+/g, ' ');
    if (!fullName) continue;
    const day = Number(get('paymentDay').match(/^\d{1,2}/)?.[0]);
    const price = Number(get('price').replace(/\D/g, ''));
    out.push({
      line: r + 1,
      fullName,
      program,
      group,
      phone: get('phone'),
      paymentDay: day >= 1 && day <= 31 ? day : null,
      price: price > 0 ? price : null,
      paidFor: get('paidFor'),
      used: get('used'),
      note: get('note'),
    });
  }
  return out;
}

export interface ImportOptions {
  /**
   * Real start of enrollments and contracts (YYYY-MM-DD). Required for a real run: the importer never makes up a date.
   * A dry run may omit it.
   */
  startDate?: string;
  /** Raise a group's capacity to the number of enrolled children. Off by default: capacity is the administrator's decision. */
  raiseCapacity?: boolean;
  /** compute everything, write nothing */
  dryRun?: boolean;
  actorName?: string;
}

export interface ImportReport {
  students: number;
  parents: number;
  contracts: number;
  skipped: string[];
  createdGroups: string[];
  createdTariffs: string[];
  capacityRaised: string[];
  /** groups that hold more children than their capacity after the import (not changed unless raiseCapacity) */
  overCapacity: string[];
  warnings: string[];
  /** one line per child that would be / was created, for the dry-run review; phones are masked */
  planned: PlannedRow[];
}

export interface PlannedRow {
  line: number;
  fullName: string;
  group: string;
  /** «•••• 3824» or null */
  phone: string | null;
  /** another child in this import or an existing parent account uses the same phone */
  sharedParent: boolean;
  price: number | null;
  paymentDay: number | null;
  contract: boolean;
}

const maskPhone = (p: string | null) => (p ? `•••• ${p.slice(-4)}` : null);

class DryRun extends Error {}

/**
 * Creates students, enrolls them, creates one parent account per phone (siblings share it) and an active contract
 * with the monthly price and payment day. Invoices are not issued here: the 1st-of-month run bills active contracts,
 * or the admin presses «Начислить» in Оплаты. Safe to run again: a child already in that group is skipped.
 */
export async function importStudents(ds: DataSource, rows: StudentRow[], o: ImportOptions = {}): Promise<ImportReport> {
  if (o.startDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(o.startDate)) throw new Error('Дата начала: YYYY-MM-DD');
  if (!o.startDate && !o.dryRun) throw new Error('Укажите реальную дату начала обучения (--start YYYY-MM-DD): импорт не придумывает даты');
  // a dry run without a date still has to fill the NOT NULL columns inside the rolled-back transaction
  const start = o.startDate ?? todayLocal();
  const report: ImportReport = { students: 0, parents: 0, contracts: 0, skipped: [], createdGroups: [], createdTariffs: [], capacityRaised: [], overCapacity: [], warnings: [], planned: [] };
  try {
    await ds.transaction(async (m) => {
      await run(m, rows, start, report, !!o.raiseCapacity);
      await m.insert(AuditLog, {
        actorId: null,
        actorName: o.actorName ?? 'db:import-students',
        action: 'students.import',
        entityType: 'student',
        entityId: null,
        data: { students: report.students, parents: report.parents, contracts: report.contracts, skipped: report.skipped.length, start },
      });
      if (o.dryRun) throw new DryRun();
    });
  } catch (e) {
    if (!(e instanceof DryRun)) throw e;
  }
  return report;
}

async function run(m: EntityManager, rows: StudentRow[], start: string, report: ImportReport, raiseCapacity: boolean) {
  const courses = await m.find(Course, { order: { createdAt: 'ASC' } });
  const groups = await m.find(Group, { order: { createdAt: 'ASC' } });
  const firstBranch = (await m.find(Branch, { where: { isActive: true }, order: { createdAt: 'ASC' }, take: 1 }))[0];
  const touched = new Set<Group>();
  const parentsByPhone = new Map<string, { user: User; created: boolean; children: string[] }>();
  const tariffs = new Map<string, Tariff>();
  const year = todayLocal().slice(0, 4);
  const [{ n }] = await m.query(`SELECT COALESCE(max(substring(number from '(\\d+)$')::int), 0) AS n FROM contracts WHERE number LIKE $1`, [`S7-${year}-%`]);
  let seq = Number(n);

  const courseFor = (p: string) => {
    const k = p.trim().toLowerCase();
    // a one-letter key («A», «B») must match the level or the whole name: «b» is inside many course names
    return (
      courses.find((c) => c.level?.toLowerCase() === k) ??
      courses.find((c) => c.name.toLowerCase() === k) ??
      (k.length >= 3 ? courses.find((c) => c.name.toLowerCase().includes(k)) : undefined)
    );
  };
  const groupFor = async (course: Course, name: string) => {
    const k = name.trim().toLowerCase();
    const found = groups.find((g) => g.name.toLowerCase() === k) ?? groups.find((g) => g.name.toLowerCase().startsWith(`${k} ·`));
    if (found) return found;
    const branchId = groups.find((g) => g.courseId === course.id)?.branchId ?? firstBranch?.id;
    if (!branchId) throw new Error('Нет ни одного филиала: сначала npm run db:center');
    const suffix = course.name.includes('·') ? ` · ${course.name.split('·').pop()!.trim()}` : '';
    const g = await m.save(
      m.create(Group, {
        name: `${name.trim()}${suffix}`,
        courseId: course.id,
        branchId,
        mentorId: null,
        programId: course.defaultProgramId,
        programStartNumber: 1,
        schedule: [],
        status: GroupStatus.ACTIVE,
      }),
    );
    groups.push(g);
    report.createdGroups.push(g.name);
    return g;
  };
  const tariffFor = async (course: Course, tenge: number) => {
    const key = `${course.id}:${tenge}`;
    if (tariffs.has(key)) return tariffs.get(key)!;
    let t = await m.findOne(Tariff, { where: { courseId: course.id, type: TariffType.MONTHLY, price: tenge * 100, isActive: true } });
    if (!t) {
      t = await m.save(m.create(Tariff, { name: `${course.name} — ${fmtMoney(tenge * 100)}/мес`, courseId: course.id, type: TariffType.MONTHLY, price: tenge * 100 }));
      report.createdTariffs.push(t.name);
    }
    tariffs.set(key, t);
    return t;
  };

  for (const row of rows) {
    const where = `${row.fullName} (строка ${row.line})`;
    const course = courseFor(row.program);
    if (!course) {
      report.warnings.push(`${where}: нет курса «${row.program}» — строка пропущена`);
      continue;
    }
    if (!row.group) {
      report.warnings.push(`${where}: не указана группа — строка пропущена`);
      continue;
    }
    const group = await groupFor(course, row.group);
    touched.add(group);

    const already = await m.query(
      `SELECT 1 FROM students s JOIN group_enrollments e ON e.student_id = s.id AND e.end_date IS NULL AND e.deleted_at IS NULL
        WHERE s.deleted_at IS NULL AND e.group_id = $1 AND lower(s.full_name) = lower($2) LIMIT 1`,
      [group.id, row.fullName],
    );
    if (already.length) {
      report.skipped.push(`${row.fullName} — уже в группе ${group.name}`);
      continue;
    }

    const phone = normalizePhone(row.phone);
    // the same child of the same family in another group (moved, or the sheet changed the group): never a second card
    if (phone) {
      const elsewhere = await m.query(
        `SELECT g.name FROM students s
           JOIN parent_students ps ON ps.student_id = s.id AND ps.deleted_at IS NULL
           JOIN users u ON u.id = ps.parent_id AND u.phone = $2
           LEFT JOIN group_enrollments e ON e.student_id = s.id AND e.end_date IS NULL AND e.deleted_at IS NULL
           LEFT JOIN groups g ON g.id = e.group_id
          WHERE s.deleted_at IS NULL AND lower(s.full_name) = lower($1) LIMIT 1`,
        [row.fullName, phone],
      );
      if (elsewhere.length) {
        report.skipped.push(`${row.fullName} — уже есть у этого родителя${elsewhere[0].name ? ` (группа ${elsewhere[0].name})` : ''}; перевод между группами делайте в карточке`);
        continue;
      }
    }
    if (row.phone && !phone) report.warnings.push(`${where}: телефон «${row.phone}» не похож на казахстанский номер — родитель не создан`);
    const student = await m.save(
      m.create(Student, { fullName: row.fullName, status: StudentStatus.ACTIVE, notes: phone ? null : 'В таблице не было телефона родителя — добавьте родителя в карточке' }),
    );
    await m.save(m.create(GroupEnrollment, { groupId: group.id, studentId: student.id, startDate: start }));
    report.students++;

    if (!phone) {
      if (!row.phone) report.warnings.push(`${where}: нет телефона — ребёнок без родителя и договора`);
      report.planned.push({ line: row.line, fullName: row.fullName, group: group.name, phone: null, sharedParent: false, price: row.price, paymentDay: row.paymentDay, contract: false });
      continue;
    }
    let family = parentsByPhone.get(phone);
    if (!family) {
      const existing = await m.findOne(User, { where: { phone } });
      if (existing && existing.role !== Role.PARENT) {
        report.warnings.push(`${where}: номер принадлежит сотруднику (${existing.fullName}) — родитель не привязан`);
        report.planned.push({ line: row.line, fullName: row.fullName, group: group.name, phone: maskPhone(phone), sharedParent: false, price: row.price, paymentDay: row.paymentDay, contract: false });
        continue;
      }
      const user =
        existing ?? (await m.save(m.create(User, { role: Role.PARENT, fullName: `Родитель · ${row.fullName}`, phone, status: UserStatus.INVITED })));
      family = { user, created: !existing, children: [] };
      if (existing) report.warnings.push(`${where}: родитель с этим номером уже есть в CRM — ребёнок добавлен к нему`);
      parentsByPhone.set(phone, family);
      if (!existing) report.parents++;
    }
    family.children.push(row.fullName);
    const planned: PlannedRow = { line: row.line, fullName: row.fullName, group: group.name, phone: maskPhone(phone), sharedParent: family.children.length > 1 || !family.created, price: row.price, paymentDay: row.paymentDay, contract: false };
    report.planned.push(planned);
    if (family.children.length === 2) for (const p of report.planned) if (p.phone === planned.phone) p.sharedParent = true;
    const isPrimary = !(await m.exists(ParentStudent, { where: { studentId: student.id } }));
    await m.save(m.create(ParentStudent, { parentId: family.user.id, studentId: student.id, relation: Relation.OTHER, isPrimary }));

    if (!row.price) {
      report.warnings.push(`${where}: нет стоимости — договор не создан`);
      continue;
    }
    const tariff = await tariffFor(course, row.price);
    // «Когда оплачен» is copied as text only: it is not a payment and creates none
    const notes = [row.note, row.paidFor && `«Когда оплачен» в таблице: ${row.paidFor} (не подтверждение оплаты)`, row.used && `«Использовано» в таблице: ${row.used}`]
      .filter(Boolean)
      .join('; ');
    seq++;
    await m.save(
      m.create(Contract, {
        number: `S7-${year}-${String(seq).padStart(4, '0')}`,
        parentId: family.user.id,
        studentId: student.id,
        tariffId: tariff.id,
        groupId: group.id,
        startDate: start,
        paymentDay: row.paymentDay,
        status: ContractStatus.ACTIVE,
        notes: notes ? `Из таблицы: ${notes}` : null,
      }),
    );
    report.contracts++;
    planned.contract = true;
  }

  // brothers and sisters share one parent account: «Родитель · <ребёнок 1>, <ребёнок 2>»
  for (const f of parentsByPhone.values()) {
    if (f.created && f.children.length > 1) await m.update(User, f.user.id, { fullName: `Родитель · ${f.children.join(', ')}`.slice(0, 160) });
  }
  for (const g of touched) {
    const count = await m.count(GroupEnrollment, { where: { groupId: g.id, endDate: IsNull() } });
    if (count > g.capacity) {
      if (!raiseCapacity) {
        report.overCapacity.push(`${g.name}: ${count} детей при вместимости ${g.capacity} — вместимость не изменена, решите в «Группы»`);
        continue;
      }
      await m.update(Group, g.id, { capacity: count });
      report.capacityRaised.push(`${g.name}: ${g.capacity} → ${count}`);
    }
  }
}
