import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { AccessService } from '../access/access.service';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { likeTerm, pageArgs } from '../common/pagination';
import { addDays, todayLocal } from '../common/time';
import { Role, User } from '../users/user.entity';
import { CreateGroupDto, EnrollDto, GroupQuery, TransferDto, UnenrollDto, UpdateGroupDto } from './center.dto';
import { Group, GroupEnrollment, GroupStatus, Student } from './center.entities';
import { LessonsService } from './lessons.service';

@Injectable()
export class GroupsService {
  constructor(
    private readonly ds: DataSource,
    @InjectRepository(Group) private readonly groups: Repository<Group>,
    @InjectRepository(GroupEnrollment) private readonly enrollments: Repository<GroupEnrollment>,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly lessons: LessonsService,
  ) {}

  async list(actor: Actor, q: GroupQuery) {
    const { skip, take, page, pageSize } = pageArgs({ ...q, pageSize: q.pageSize ?? 200 });
    const qb = this.groups
      .createQueryBuilder('g')
      .leftJoinAndSelect('g.course', 'c')
      .leftJoinAndSelect('g.branch', 'b')
      .leftJoin('g.mentor', 'm')
      .addSelect(['m.id', 'm.fullName', 'm.phone'])
      .loadRelationCountAndMap('g.studentsCount', 'g.enrollments', 'e', (sq) => sq.where('e.end_date IS NULL'))
      .orderBy('c.direction', 'ASC')
      .addOrderBy('g.name', 'ASC')
      .skip(skip)
      .take(take);
    if (actor.role === Role.MENTOR) qb.andWhere('g.mentor_id = :me', { me: actor.id });
    else if (this.access.isBranchAdmin(actor)) {
      const branchIds = await this.access.branchIds(actor);
      if (branchIds.length) qb.andWhere('g.branch_id IN (:...branchIds)', { branchIds });
      else qb.andWhere('1 = 0');
    } else if (!this.access.isGlobalAdmin(actor)) qb.andWhere('1 = 0');
    if (q.status) qb.andWhere('g.status = :status', { status: q.status });
    else qb.andWhere('g.status <> :archived', { archived: GroupStatus.ARCHIVED });
    if (q.courseId) qb.andWhere('g.course_id = :cid', { cid: q.courseId });
    if (q.branchId) qb.andWhere('g.branch_id = :bid', { bid: q.branchId });
    if (q.mentorId) qb.andWhere('g.mentor_id = :mid', { mid: q.mentorId });
    const term = likeTerm(q.q);
    if (term) qb.andWhere('(g.name ILIKE :term OR c.name ILIKE :term)', { term });
    const [items, total] = await qb.getManyAndCount();

    // next lesson for each group
    const ids = items.map((g) => g.id);
    const next: Record<string, string> = {};
    if (ids.length) {
      const rows = await this.ds.query(
        `SELECT DISTINCT ON (group_id) group_id, starts_at FROM lessons
          WHERE group_id = ANY($1) AND deleted_at IS NULL AND status = 'planned' AND starts_at > now()
          ORDER BY group_id, starts_at`,
        [ids],
      );
      for (const r of rows) next[r.group_id] = r.starts_at;
    }
    return { items: items.map((g) => ({ ...g, nextLessonAt: next[g.id] ?? null })), total, page, pageSize };
  }

  async get(actor: Actor, id: string) {
    await this.access.assertGroup(actor, id);
    const group = await this.groups
      .createQueryBuilder('g')
      .leftJoinAndSelect('g.course', 'c')
      .leftJoinAndSelect('g.branch', 'b')
      .leftJoin('g.mentor', 'm')
      .addSelect(['m.id', 'm.fullName', 'm.phone'])
      .where('g.id = :id', { id })
      .getOneOrFail();
    const roster = await this.roster(id);
    const stats = await this.ds.query(
      `SELECT
         count(*) FILTER (WHERE status = 'done')::int AS done,
         count(*) FILTER (WHERE status = 'planned')::int AS planned,
         count(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
         max(program_number) FILTER (WHERE status = 'done') AS "lastProgramNumber"
       FROM lessons WHERE group_id = $1 AND deleted_at IS NULL`,
      [id],
    );
    return { ...group, students: roster, stats: stats[0] };
  }

  /** Current students with parents (contact info only for admin/own mentor — guarded by caller). */
  async roster(groupId: string, onDate?: string) {
    const date = onDate ?? todayLocal();
    const rows = await this.enrollments
      .createQueryBuilder('e')
      .innerJoinAndSelect('e.student', 's')
      .leftJoinAndSelect('s.parents', 'ps')
      .leftJoin('ps.parent', 'p')
      .addSelect(['p.id', 'p.fullName', 'p.phone', 'p.status'])
      .where('e.group_id = :groupId', { groupId })
      .andWhere('e.start_date <= :date', { date })
      .andWhere('(e.end_date IS NULL OR e.end_date >= :date)', { date })
      .orderBy('s.fullName', 'ASC')
      .getMany();
    return rows.map((e) => ({ enrollmentId: e.id, startDate: e.startDate, ...e.student }));
  }

  private async validateRefs(dto: Partial<CreateGroupDto>) {
    if (dto.mentorId) {
      const mentor = await this.ds.getRepository(User).findOne({ where: { id: dto.mentorId } });
      if (!mentor || mentor.role !== Role.MENTOR) throw new BadRequestException('Ментор не найден');
    }
    if (dto.schedule) {
      const seen = new Set<string>();
      for (const s of dto.schedule) {
        const k = `${s.weekday}-${s.startTime}`;
        if (seen.has(k)) throw new BadRequestException('В расписании повторяется слот');
        seen.add(k);
      }
    }
  }

  async create({ allowWithFreePlaces, ...dto }: CreateGroupDto, actor: Actor) {
    this.access.assertBranch(actor, dto.branchId);
    await this.validateRefs(dto);
    // centre rule: a new group opens only when the running ones of this course and branch are full
    if (!allowWithFreePlaces) {
      const open = await this.withFreePlaces(dto.courseId, dto.branchId);
      if (open.length)
        throw new ConflictException({
          statusCode: 409,
          code: 'GROUPS_HAVE_FREE_PLACES',
          message: `Сначала заполните группы: ${open.map((g) => `«${g.name}» (свободно ${g.free})`).join(', ')}`,
          groups: open,
        });
    }
    const g = await this.groups.save(this.groups.create({ ...dto, mentorId: dto.mentorId ?? null, programId: dto.programId ?? null }));
    await this.audit.log(actor, 'group.create', 'group', g.id, { ...dto });
    return this.get(actor, g.id);
  }

  /** Recruiting or active groups of the course in the branch that still have places. */
  private async withFreePlaces(courseId: string, branchId: string): Promise<{ id: string; name: string; free: number }[]> {
    const rows: { id: string; name: string; free: number }[] = await this.ds.query(
      `SELECT g.id, g.name, (g.capacity - count(e.id))::int AS free
         FROM groups g
         LEFT JOIN group_enrollments e ON e.group_id = g.id AND e.deleted_at IS NULL AND e.end_date IS NULL
        WHERE g.course_id = $1 AND g.branch_id = $2 AND g.deleted_at IS NULL AND g.status IN ('recruiting', 'active')
        GROUP BY g.id
       HAVING count(e.id) < g.capacity
        ORDER BY g.name`,
      [courseId, branchId],
    );
    return rows;
  }

  async update(id: string, dto: UpdateGroupDto, actor: Actor) {
    const before = await this.groups.findOne({ where: { id } });
    if (!before) throw new NotFoundException('Группа не найдена');
    await this.access.assertGroup(actor, id);
    await this.validateRefs(dto);
    await this.ds.transaction(async (m) => {
      await m.update(Group, id, dto);
      if (dto.mentorId !== undefined && dto.mentorId !== before.mentorId) {
        await this.lessons.reassignFuture(id, before.mentorId, dto.mentorId ?? null, m);
      }
      if (dto.programStartNumber !== undefined && dto.programStartNumber !== before.programStartNumber) {
        await this.lessons.renumber(id, m);
      }
    });
    await this.audit.log(actor, 'group.update', 'group', id, {
      before: { mentorId: before.mentorId, programId: before.programId, schedule: before.schedule, status: before.status },
      after: dto,
    });
    return this.get(actor, id);
  }

  async archive(id: string, actor: Actor) {
    return this.update(id, { status: GroupStatus.ARCHIVED }, actor);
  }

  /**
   * Deletes a group created by mistake or no longer needed. Kept in the database (soft delete) so held lessons
   * and attendance stay in reports; its planned lessons are removed and its students leave the group today.
   * A group that has contracts can only be archived — money history must stay attached to it.
   */
  async remove(id: string, actor: Actor) {
    const group = await this.groups.findOne({ where: { id } });
    if (!group) throw new NotFoundException('Группа не найдена');
    await this.access.assertGroup(actor, id);
    const [c]: { n: number }[] = await this.ds.query(`SELECT count(*)::int AS n FROM contracts WHERE group_id = $1 AND deleted_at IS NULL`, [id]);
    if (c.n) throw new ConflictException(`У группы есть договоры (${c.n}) — её можно только перенести в архив`);
    const today = todayLocal();
    await this.ds.transaction(async (m) => {
      await m.query(`UPDATE lessons SET deleted_at = now() WHERE group_id = $1 AND deleted_at IS NULL AND status = 'planned' AND starts_at > now()`, [id]);
      await m.query(`UPDATE group_enrollments SET end_date = GREATEST(start_date, $2::date) WHERE group_id = $1 AND end_date IS NULL AND deleted_at IS NULL`, [id, today]);
      await m.softDelete(Group, id);
    });
    await this.audit.log(actor, 'group.delete', 'group', id, { name: group.name });
    return { ok: true };
  }

  async enroll(groupId: string, dto: EnrollDto, actor: Actor) {
    const group = await this.groups.findOne({ where: { id: groupId } });
    if (!group) throw new NotFoundException('Группа не найдена');
    await this.access.assertGroup(actor, groupId);
    const student = await this.ds.getRepository(Student).findOne({ where: { id: dto.studentId } });
    if (!student) throw new NotFoundException('Ученик не найден');
    const active = await this.enrollments.findOne({ where: { groupId, studentId: dto.studentId, endDate: IsNull() } });
    if (active) throw new ConflictException('Ученик уже в этой группе');
    const count = await this.enrollments.count({ where: { groupId, endDate: IsNull() } });
    if (count >= group.capacity) throw new ConflictException(`Группа заполнена (${group.capacity} мест)`);
    const e = await this.enrollments.save(this.enrollments.create({ groupId, studentId: dto.studentId, startDate: dto.startDate ?? todayLocal() }));
    await this.audit.log(actor, 'group.enroll', 'student', dto.studentId, { groupId, startDate: e.startDate });
    return e;
  }

  async unenroll(groupId: string, studentId: string, dto: UnenrollDto, actor: Actor) {
    const e = await this.enrollments.findOne({ where: { groupId, studentId, endDate: IsNull() } });
    if (!e) throw new NotFoundException('Ученик не числится в группе');
    const endDate = dto.endDate ?? todayLocal();
    if (endDate < e.startDate) throw new BadRequestException('Дата выхода раньше даты зачисления');
    await this.enrollments.update(e.id, { endDate, endReason: dto.reason ?? null });
    await this.audit.log(actor, 'group.unenroll', 'student', studentId, { groupId, endDate, reason: dto.reason });
    return { ok: true };
  }

  /** Transfer keeps history: old enrollment ends the day before, the new one starts on `date`. */
  async transfer(fromGroupId: string, dto: TransferDto, actor: Actor) {
    await this.access.assertGroup(actor, fromGroupId);
    await this.access.assertGroup(actor, dto.toGroupId);
    if (fromGroupId === dto.toGroupId) throw new BadRequestException('Это та же группа');
    const date = dto.date ?? todayLocal();
    await this.ds.transaction(async (m) => {
      const e = await m.findOne(GroupEnrollment, { where: { groupId: fromGroupId, studentId: dto.studentId, endDate: IsNull() } });
      if (!e) throw new NotFoundException('Ученик не числится в исходной группе');
      const to = await m.findOne(Group, { where: { id: dto.toGroupId } });
      if (!to) throw new NotFoundException('Группа не найдена');
      const count = await m.count(GroupEnrollment, { where: { groupId: dto.toGroupId, endDate: IsNull() } });
      if (count >= to.capacity) throw new ConflictException(`Группа «${to.name}» заполнена`);
      await m.update(GroupEnrollment, e.id, {
        endDate: addDays(date, -1) < e.startDate ? e.startDate : addDays(date, -1),
        endReason: `Перевод в «${to.name}»`,
      });
      await m.save(m.create(GroupEnrollment, { groupId: dto.toGroupId, studentId: dto.studentId, startDate: date }));
    });
    await this.audit.log(actor, 'group.transfer', 'student', dto.studentId, { fromGroupId, toGroupId: dto.toGroupId, date });
    return { ok: true };
  }
}
