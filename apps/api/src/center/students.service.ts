import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { AccessService } from '../access/access.service';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { likeTerm, pageArgs } from '../common/pagination';
import { normalizePhone } from '../common/phone';
import { todayLocal } from '../common/time';
import { DiscountKind, TariffType } from '../finance/finance.entities';
import { discountAmount } from '../finance/money';
import { SettingsService } from '../settings/settings.service';
import { Role, toPublicUser, User } from '../users/user.entity';
import { UsersService } from '../users/users.service';
import { CreateStudentDto, NewParentDto, StudentQuery, UpdateStudentDto } from './center.dto';
import { ParentStudent, Relation, Student } from './center.entities';
import { GroupsService } from './groups.service';

function studentPhone(value?: string | null) {
  if (!value?.trim()) return null;
  const normalized = normalizePhone(value);
  if (!normalized || !/^[+0-9 ().-]+$/.test(value) || normalized.startsWith('+7000000'))
    throw new BadRequestException('Проверьте телефон ученика, например +7 701 123 45 67');
  return normalized;
}

@Injectable()
export class StudentsService {
  constructor(
    private readonly ds: DataSource,
    @InjectRepository(Student) private readonly students: Repository<Student>,
    @InjectRepository(ParentStudent) private readonly links: Repository<ParentStudent>,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly users: UsersService,
    private readonly groups: GroupsService,
    private readonly settings: SettingsService,
  ) {}

  private withRelations() {
    return this.students
      .createQueryBuilder('s')
      .leftJoinAndSelect('s.parents', 'ps')
      .leftJoin('ps.parent', 'p')
      .addSelect(['p.id', 'p.fullName', 'p.phone', 'p.email', 'p.status'])
      .leftJoinAndSelect('s.enrollments', 'e', 'e.end_date IS NULL')
      .leftJoin('e.group', 'g')
      .addSelect(['g.id', 'g.name', 'g.mentorId', 'g.schedule'])
      .leftJoin('g.course', 'c')
      .addSelect(['c.id', 'c.name', 'c.color', 'c.direction'])
      .leftJoin('g.mentor', 'gm')
      .addSelect(['gm.id', 'gm.fullName']);
  }

  async list(actor: Actor, q: StudentQuery) {
    const { skip, take, page, pageSize } = pageArgs(q);
    const qb = this.withRelations().orderBy('s.fullName', 'ASC').skip(skip).take(take);
    const showPhone = this.access.isGlobalAdmin(actor) || this.access.isBranchAdmin(actor);
    if (showPhone) qb.addSelect('s.phone');
    if (this.access.isBranchAdmin(actor)) {
      const branchIds = await this.access.branchIds(actor);
      if (branchIds.length) qb.andWhere('(s.branch_id IN (:...scopeBranchIds) OR EXISTS (SELECT 1 FROM group_enrollments bx JOIN groups bg ON bg.id=bx.group_id WHERE bx.student_id=s.id AND bx.deleted_at IS NULL AND (bx.end_date IS NULL OR bx.end_date >= now()::date) AND bg.branch_id IN (:...scopeBranchIds)))', { scopeBranchIds: branchIds });
      else qb.andWhere('1 = 0');
    }
    if (q.status) qb.andWhere('s.status = :status', { status: q.status });
    if (q.groupId)
      qb.andWhere(
        'EXISTS (SELECT 1 FROM group_enrollments x WHERE x.student_id = s.id AND x.group_id = :gid AND x.end_date IS NULL AND x.deleted_at IS NULL)',
        { gid: q.groupId },
      );
    if (q.courseId)
      qb.andWhere(
        'EXISTS (SELECT 1 FROM group_enrollments x JOIN groups xg ON xg.id = x.group_id WHERE x.student_id = s.id AND xg.course_id = :cid AND x.end_date IS NULL AND x.deleted_at IS NULL)',
        { cid: q.courseId },
      );
    if (q.branchId)
      qb.andWhere(
        '(s.branch_id = :bid OR EXISTS (SELECT 1 FROM group_enrollments x JOIN groups xg ON xg.id = x.group_id WHERE x.student_id = s.id AND xg.branch_id = :bid AND x.end_date IS NULL AND x.deleted_at IS NULL))',
        { bid: q.branchId },
      );
    if (q.parentId)
      qb.andWhere('EXISTS (SELECT 1 FROM parent_students x WHERE x.student_id = s.id AND x.parent_id = :pid AND x.deleted_at IS NULL)', { pid: q.parentId });
    const term = likeTerm(q.q);
    if (term) {
      const digits = q.q!.replace(/\D/g, '');
      qb.andWhere(
        `(s.full_name ILIKE :term ${showPhone && digits.length >= 4 ? 'OR s.phone LIKE :studentDigits' : ''} OR EXISTS (
            SELECT 1 FROM parent_students x JOIN users u ON u.id = x.parent_id
             WHERE x.student_id = s.id AND x.deleted_at IS NULL AND (u.full_name ILIKE :term ${digits.length >= 4 ? 'OR u.phone LIKE :digits' : ''})))`,
        { term, digits: `%${digits}%`, studentDigits: `%${normalizePhone(digits) ?? digits}%` },
      );
    }
    const [items, total] = await qb.getManyAndCount();
    const payments = await this.paymentsOf(items.map((s) => s.id));
    return { items: items.map((s) => ({ ...s, payments: payments.get(s.id) ?? [] })), total, page, pageSize };
  }

  /**
   * When and how much each family pays, from the active contracts (admin list only).
   * Price is the tariff with a still valid discount, in tiyn; corrections of a particular invoice are not included.
   */
  private async paymentsOf(studentIds: string[]) {
    const out = new Map<string, { day: number; amount: number; type: TariffType }[]>();
    if (!studentIds.length) return out;
    const today = todayLocal();
    const rows: {
      studentId: string;
      paymentDay: number | null;
      price: string;
      type: TariffType;
      kind: DiscountKind | null;
      value: string | null;
    }[] = await this.ds.query(
      `SELECT c.student_id AS "studentId", c.payment_day AS "paymentDay", t.price, t.type, d.kind, d.value
         FROM contracts c
         JOIN tariffs t ON t.id = c.tariff_id
         LEFT JOIN discounts d ON d.id = c.discount_id AND d.is_active AND (d.valid_to IS NULL OR d.valid_to >= $3)
        WHERE c.student_id = ANY($1) AND c.status = 'active' AND c.deleted_at IS NULL AND (c.end_date IS NULL OR c.end_date >= $2)
        ORDER BY c.start_date`,
      [studentIds, today, `${today.slice(0, 8)}01`],
    );
    const defaultDay = await this.settings.get('payments.defaultDueDay');
    for (const r of rows) {
      const price = Number(r.price);
      const discount = r.kind ? { name: '', kind: r.kind, value: Number(r.value) } : null;
      const list = out.get(r.studentId) ?? [];
      list.push({ day: r.paymentDay ?? defaultDay, amount: price - discountAmount(discount, price), type: r.type });
      out.set(r.studentId, list);
    }
    return out;
  }

  async get(actor: Actor, id: string) {
    await this.access.assertStudent(actor, id);
    const query = this.withRelations().where('s.id = :id', { id });
    if (this.access.isGlobalAdmin(actor) || this.access.isBranchAdmin(actor)) query.addSelect(['s.phone','s.trialAt','s.trialMentorId','s.trialLessonId']);
    const s = await query.getOne();
    if (!s) throw new NotFoundException('Ученик не найден');
    const history = await this.ds.query(
      `SELECT e.id, e.start_date AS "startDate", e.end_date AS "endDate", e.end_reason AS "endReason", g.id AS "groupId", g.name AS "groupName"
         FROM group_enrollments e JOIN groups g ON g.id = e.group_id
        WHERE e.student_id = $1 AND e.deleted_at IS NULL ORDER BY e.start_date DESC`,
      [id],
    );
    if (!this.access.isGlobalAdmin(actor)) {
      // mentors and parents do not see internal notes
      return { ...s, notes: actor.role === Role.MENTOR ? s.notes : null, history };
    }
    return { ...s, history };
  }

  /** Finds an existing parent by id/phone or creates an invited parent account (returns invite link). */
  private async resolveParent(p: NewParentDto, actor: Actor) {
    if (p.parentId) {
      const u = await this.ds.getRepository(User).findOne({ where: { id: p.parentId } });
      if (!u || u.role !== Role.PARENT) throw new BadRequestException('Родитель не найден');
      return { parent: u, invite: null };
    }
    const phone = normalizePhone(p.phone);
    if (!phone || !p.fullName) throw new BadRequestException('Для нового родителя нужны ФИО и телефон');
    const existing = await this.ds.getRepository(User).findOne({ where: { phone } });
    if (existing) {
      if (existing.role !== Role.PARENT) throw new ConflictException('Этот телефон принадлежит сотруднику');
      return { parent: existing, invite: null };
    }
    const created = await this.users.create({ role: Role.PARENT, fullName: p.fullName, phone, email: p.email }, actor);
    return { parent: created.user as unknown as User, invite: created.invite };
  }

  private async booking(actor:Actor, dto:CreateStudentDto|UpdateStudentDto, branchId:string|null, before?:Student) {
    const empty = {trialAt:null,trialMentorId:null,trialLessonId:null};
    if ((dto.status ?? before?.status) !== 'trial') return empty;
    const lessonId=dto.trialLessonId || null;
    if(lessonId) {
      if(dto.trialAt || dto.trialMentorId) throw new BadRequestException('Выберите один формат пробного занятия');
      const lesson=await this.access.assertLesson(actor,lessonId);
      if(lesson.group.branchId!==branchId || lesson.group.status==='archived' || lesson.status!=='planned' ||
         (!lesson.mentorId && !lesson.group.mentorId) || (lesson.startsAt.getTime()<=Date.now() && before?.trialLessonId!==lessonId))
        throw new BadRequestException('Выберите предстоящее занятие с ментором в филиале ученика');
      return {...empty,trialLessonId:lessonId};
    }
    if (!dto.trialAt || !dto.trialMentorId) throw new BadRequestException('Укажите время пробного урока и ментора');
    const at=new Date(dto.trialAt);
    if (!Number.isFinite(at.getTime()) || (at.getTime()<=Date.now() && (before?.trialAt?.getTime()!==at.getTime() || before?.trialMentorId!==dto.trialMentorId)))
      throw new BadRequestException('Выберите будущее время пробного урока');
    const [mentor]=await this.ds.query(`SELECT id FROM users u WHERE id=$1 AND role='MENTOR' AND status='active' AND deleted_at IS NULL
       AND ($2 OR EXISTS(SELECT 1 FROM user_branches ub WHERE ub.user_id=u.id AND ub.branch_id=$3 AND ub.deleted_at IS NULL)
         OR EXISTS(SELECT 1 FROM groups g WHERE g.mentor_id=u.id AND g.branch_id=$3 AND g.deleted_at IS NULL AND g.status<>'archived'))`,
       [dto.trialMentorId,this.access.isGlobalAdmin(actor),branchId]);
    if(!mentor) throw new BadRequestException('Выберите действующего ментора филиала');
    return {...empty,trialAt:at,trialMentorId:dto.trialMentorId};
  }

  async create(dto: CreateStudentDto, actor: Actor) {
    let branchId: string | null = dto.branchId ?? null;
    if (dto.groupId) { const group = await this.ds.getRepository('groups').findOne({ where: { id: dto.groupId } }); if (!group) throw new NotFoundException('Группа не найдена'); branchId = (group as any).branchId; if (!branchId) throw new BadRequestException('У группы не указан филиал'); this.access.assertBranch(actor, branchId); }
    if (branchId) {
      const branch = await this.ds.getRepository('branches').findOne({ where: { id: branchId, isActive: true } as any });
      if (!branch) throw new NotFoundException('Филиал не найден');
      this.access.assertBranch(actor, branchId);
    } else if (actor.role === Role.BRANCH_ADMIN) throw new BadRequestException('Выберите филиал или группу');
    const trial = await this.booking(actor,dto,branchId);
    const student = await this.students.save(
      this.students.create({
        ...trial,
        fullName: dto.fullName.trim(),
        branchId,
        birthDate: dto.birthDate ?? null,
        school: dto.school ?? null,
        phone: studentPhone(dto.phone),
        notes: dto.notes ?? null,
        status: dto.status,
      }),
    );
    await this.audit.log(actor, 'student.create', 'student', student.id, { fullName: student.fullName });
    const invites: { parentId: string; fullName: string; url: string }[] = [];
    for (const [i, p] of (dto.parents ?? []).entries()) {
      const { parent, invite } = await this.resolveParent(p, actor);
      await this.links.save(this.links.create({ parentId: parent.id, studentId: student.id, relation: p.relation ?? Relation.MOTHER, isPrimary: i === 0 }));
      if (invite) invites.push({ parentId: parent.id, fullName: parent.fullName, url: invite.url });
    }
    if (dto.groupId) await this.groups.enroll(dto.groupId, { studentId: student.id }, actor);
    return { student: await this.get(actor, student.id), invites };
  }

  async update(id: string, dto: UpdateStudentDto, actor: Actor) {
    const before = await this.students.createQueryBuilder('s').addSelect(['s.trialAt','s.trialMentorId','s.trialLessonId']).where('s.id=:id',{id}).getOne();
    if (!before) throw new NotFoundException('Ученик не найден');
    await this.access.assertStudent(actor, id);
    if (dto.branchId !== undefined && dto.branchId !== null) {
      const branch = await this.ds.getRepository('branches').findOne({ where: { id: dto.branchId, isActive: true } as any });
      if (!branch) throw new NotFoundException('Филиал не найден');
      this.access.assertBranch(actor, dto.branchId);
    }
    if (dto.phone !== undefined) dto.phone = studentPhone(dto.phone);
    const {trialAt,trialMentorId,trialLessonId,...changes}=dto;
    const touched=[trialAt,trialMentorId,trialLessonId].some(v=>v!==undefined);
    const changeStatus=dto.status!==undefined && dto.status!==before.status;
    const target=dto.branchId===undefined?before.branchId:dto.branchId;
    const trial=touched||changeStatus||target!==before.branchId ? await this.booking(actor,touched?dto:{
      ...dto,trialAt:before.trialAt?.toISOString(),trialMentorId:before.trialMentorId,trialLessonId:before.trialLessonId
    },target,before):{};
    await this.students.update(id, {...changes,...trial});
    await this.audit.log(actor, 'student.update', 'student', id, { before, after: dto });
    return this.get(actor, id);
  }

  /** Removes the child: groups are left today and open contracts are terminated, so nothing is billed any more. */
  async remove(id: string, actor: Actor) {
    await this.access.assertStudent(actor, id);
    const today = todayLocal();
    const closed = await this.ds.transaction(async (m) => {
      await m.softDelete(Student, id);
      await m.query(
        `UPDATE group_enrollments SET end_date = $2, end_reason = COALESCE(end_reason, 'Ученик удалён') WHERE student_id = $1 AND end_date IS NULL`,
        [id, today],
      );
      const [rows] = await m.query(
        `UPDATE contracts SET status = 'terminated', terminated_at = $2, end_date = $2, termination_reason = 'Ученик удалён из CRM'
          WHERE student_id = $1 AND status IN ('draft', 'active') AND deleted_at IS NULL RETURNING id`,
        [id, today],
      );
      return (rows as unknown[]).length;
    });
    await this.audit.log(actor, 'student.delete', 'student', id, { contractsTerminated: closed });
    return { ok: true, contractsTerminated: closed };
  }

  async linkParent(studentId: string, dto: NewParentDto, actor: Actor) {
    await this.access.assertStudent(actor, studentId);
    const { parent, invite } = await this.resolveParent(dto, actor);
    const exists = await this.links.findOne({ where: { studentId, parentId: parent.id } });
    if (exists) throw new ConflictException('Этот родитель уже привязан');
    const count = await this.links.count({ where: { studentId } });
    await this.links.save(this.links.create({ studentId, parentId: parent.id, relation: dto.relation ?? Relation.OTHER, isPrimary: count === 0 }));
    await this.audit.log(actor, 'student.link_parent', 'student', studentId, { parentId: parent.id });
    return { parent: toPublicUser(parent), invite };
  }

  async unlinkParent(studentId: string, parentId: string, actor: Actor) {
    await this.access.assertStudent(actor, studentId);
    const link = await this.links.findOne({ where: { studentId, parentId } });
    if (!link) throw new NotFoundException('Связь не найдена');
    await this.links.softDelete(link.id);
    await this.audit.log(actor, 'student.unlink_parent', 'student', studentId, { parentId });
    return { ok: true };
  }

  /** Parent's own children (parent cabinet switcher). */
  async myChildren(actor: Actor) {
    if (actor.role !== Role.PARENT) throw new ForbiddenException();
    const ids = await this.access.parentStudentIds(actor.id);
    if (!ids.length) return [];
    return this.withRelations().where('s.id IN (:...ids)', { ids }).orderBy('s.birthDate', 'ASC', 'NULLS LAST').getMany();
  }

  /** Family card: parent + children + groups (admin). */
  async family(parentId: string, actor: Actor) {
    const parent = await this.ds.getRepository(User).findOne({ where: { id: parentId } });
    if (!parent || parent.role !== Role.PARENT) throw new NotFoundException('Родитель не найден');
    const ids = await this.access.parentStudentIds(parentId);
    if (actor.role === Role.BRANCH_ADMIN) {
      for (const id of ids) await this.access.assertStudent(actor, id);
    }
    const children = ids.length ? await this.withRelations().where('s.id IN (:...ids)', { ids }).getMany() : [];
    const coParents = ids.length
      ? await this.ds.query(
          `SELECT DISTINCT u.id, u.full_name AS "fullName", u.phone, u.status FROM parent_students x JOIN users u ON u.id = x.parent_id
            WHERE x.student_id = ANY($1) AND x.parent_id <> $2 AND x.deleted_at IS NULL AND u.deleted_at IS NULL`,
          [ids, parentId],
        )
      : [];
    return { parent: toPublicUser(parent), children, coParents };
  }
}
