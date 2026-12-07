import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { StudentsService } from '../center/students.service';
import { Relation } from '../center/center.entities';
import { Actor } from '../common/actor';
import { normalizePhone } from '../common/phone';
import { todayLocal } from '../common/time';
import { ContractsService } from '../finance/contracts.service';
import { Lead, LeadStatus } from './lead.entity';

export interface LeadInput {
  name: string;
  phone: string;
  childName?: string | null;
  childAge?: number | null;
  source?: string;
  comment?: string | null;
  courseId?: string | null;
  responsibleId?: string | null;
}

export interface ConvertInput {
  childName: string;
  birthDate?: string | null;
  groupId: string;
  relation?: Relation;
  tariffId?: string | null;
  discountId?: string | null;
  startDate?: string | null;
}

/** Enquiries funnel (spec 5.4): new → contacted → trial → contract / rejected; one-click conversion to a family and a contract. */
@Injectable()
export class LeadsService {
  constructor(
    private readonly ds: DataSource,
    private readonly audit: AuditService,
    private readonly students: StudentsService,
    private readonly contracts: ContractsService,
  ) {}

  list(q: { status?: LeadStatus; q?: string }) {
    const params: unknown[] = [];
    const cond = ['l.deleted_at IS NULL'];
    if (q.status) {
      params.push(q.status);
      cond.push(`l.status = $${params.length}`);
    }
    if (q.q?.trim()) {
      params.push(`%${q.q.trim()}%`);
      cond.push(`(l.name ILIKE $${params.length} OR l.child_name ILIKE $${params.length} OR l.phone LIKE $${params.length})`);
    }
    return this.ds.query(
      `SELECT l.id, l.name, l.phone, l.child_name AS "childName", l.child_age AS "childAge", l.source, l.status, l.comment,
              l.course_id AS "courseId", c.name AS "courseName", l.responsible_id AS "responsibleId", r.full_name AS "responsibleName",
              l.trial_lesson_id AS "trialLessonId", tl.starts_at AS "trialAt", tg.name AS "trialGroupName",
              l.user_id AS "userId", l.student_id AS "studentId", l.reject_reason AS "rejectReason",
              l.status_changed_at AS "statusChangedAt", l.created_at AS "createdAt"
         FROM leads l
         LEFT JOIN courses c ON c.id = l.course_id
         LEFT JOIN users r ON r.id = l.responsible_id
         LEFT JOIN lessons tl ON tl.id = l.trial_lesson_id
         LEFT JOIN groups tg ON tg.id = tl.group_id
        WHERE ${cond.join(' AND ')}
        ORDER BY l.created_at DESC LIMIT 500`,
      params,
    );
  }

  private async one(id: string) {
    const [row] = (await this.list({})).filter((l: { id: string }) => l.id === id);
    if (!row) throw new NotFoundException('Заявка не найдена');
    return row;
  }

  async create(actor: Actor, dto: LeadInput) {
    const phone = normalizePhone(dto.phone);
    if (!phone) throw new BadRequestException('Неверный номер телефона');
    const repo = this.ds.getRepository(Lead);
    const lead = await repo.save(
      repo.create({
        name: dto.name.trim(),
        phone,
        childName: dto.childName ?? null,
        childAge: dto.childAge ?? null,
        source: dto.source ?? 'Другое',
        comment: dto.comment ?? null,
        courseId: dto.courseId ?? null,
        responsibleId: dto.responsibleId ?? actor.id,
        status: LeadStatus.NEW,
        statusChangedAt: new Date(),
      }),
    );
    await this.audit.log(actor, 'lead.create', 'lead', lead.id, { name: lead.name, source: lead.source });
    return this.one(lead.id);
  }

  async update(actor: Actor, id: string, dto: Partial<LeadInput> & { status?: LeadStatus; rejectReason?: string | null }) {
    const repo = this.ds.getRepository(Lead);
    const lead = await repo.findOne({ where: { id } });
    if (!lead) throw new NotFoundException('Заявка не найдена');
    const patch: Partial<Lead> = {};
    for (const k of ['name', 'childName', 'childAge', 'source', 'comment', 'courseId', 'responsibleId', 'rejectReason'] as const) {
      if (dto[k] !== undefined) (patch as Record<string, unknown>)[k] = dto[k];
    }
    if (dto.phone !== undefined) {
      const phone = normalizePhone(dto.phone);
      if (!phone) throw new BadRequestException('Неверный номер телефона');
      patch.phone = phone;
    }
    if (dto.status && dto.status !== lead.status) {
      if (dto.status === LeadStatus.CONTRACT && !lead.studentId)
        throw new BadRequestException('Чтобы закрыть заявку договором, оформите ребёнка кнопкой «Оформить»');
      patch.status = dto.status;
      patch.statusChangedAt = new Date();
      if (dto.status !== LeadStatus.REJECTED) patch.rejectReason = null;
    }
    await repo.update(id, patch);
    await this.audit.log(actor, 'lead.update', 'lead', id, { ...patch, from: lead.status });
    return this.one(id);
  }

  /** Books a trial lesson: the lead moves to "trial". */
  async bookTrial(actor: Actor, id: string, lessonId: string) {
    const [lesson] = await this.ds.query(`SELECT id, starts_at FROM lessons WHERE id = $1 AND deleted_at IS NULL AND status = 'planned'`, [lessonId]);
    if (!lesson) throw new BadRequestException('Выберите запланированное занятие');
    await this.ds.getRepository(Lead).update(id, { trialLessonId: lessonId, status: LeadStatus.TRIAL, statusChangedAt: new Date() });
    await this.audit.log(actor, 'lead.trial', 'lead', id, { lessonId });
    return this.one(id);
  }

  /** One click: parent account (or the existing one) + child in a group + optionally an active contract. */
  async convert(actor: Actor, id: string, dto: ConvertInput) {
    const lead = await this.ds.getRepository(Lead).findOne({ where: { id } });
    if (!lead) throw new NotFoundException('Заявка не найдена');
    if (lead.studentId) throw new BadRequestException('Заявка уже оформлена');
    const { student, invites } = await this.students.create(
      {
        fullName: dto.childName,
        birthDate: dto.birthDate ?? null,
        groupId: dto.groupId,
        parents: [
          lead.userId
            ? { parentId: lead.userId, relation: dto.relation }
            : { fullName: lead.name, phone: lead.phone, relation: dto.relation ?? Relation.MOTHER },
        ],
      },
      actor,
    );
    const parentId = (student as { parents: { parentId: string }[] }).parents[0].parentId;
    let contract: { id: string; number: string } | null = null;
    if (dto.tariffId) {
      contract = await this.contracts.create(actor, {
        studentId: student.id,
        parentId,
        tariffId: dto.tariffId,
        discountId: dto.discountId ?? null,
        groupId: dto.groupId,
        startDate: dto.startDate ?? todayLocal(),
        activate: true,
      });
    }
    await this.ds.getRepository(Lead).update(id, {
      studentId: student.id,
      userId: parentId,
      status: contract ? LeadStatus.CONTRACT : LeadStatus.TRIAL,
      statusChangedAt: new Date(),
    });
    await this.audit.log(actor, 'lead.convert', 'lead', id, { studentId: student.id, contractId: contract?.id });
    return { lead: await this.one(id), studentId: student.id, parentId, contract, invite: invites[0] ?? null };
  }

  async remove(actor: Actor, id: string) {
    await this.ds.getRepository(Lead).softDelete(id);
    await this.audit.log(actor, 'lead.delete', 'lead', id);
    return { ok: true };
  }
}
