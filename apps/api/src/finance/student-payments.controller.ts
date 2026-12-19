import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Put, Query } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { IsBoolean, IsDateString, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { AccessService } from '../access/access.service';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { CurrentUser, Roles } from '../common/decorators';
import { Role } from '../users/user.entity';

class RegisterQuery {
  @Matches(/^\d{4}-\d{2}-01$/) period: string;
  @IsOptional() @IsUUID() branchId?: string;
}
class RegisterPayment extends RegisterQuery {
  @IsInt() @Min(0) @Max(100000000000) amount: number;
  @IsBoolean() paid: boolean;
  @IsOptional() @IsDateString() paidAt?: string;
  @IsString() @MaxLength(40) method: string;
}

@Controller('student-payments')
@Roles(Role.ADMIN)
export class StudentPaymentsController {
  constructor(private readonly ds: DataSource, private readonly access: AccessService, private readonly audit: AuditService) {}

  @Get()
  async list(@CurrentUser() actor: Actor, @Query() q: RegisterQuery) {
    const scope = this.access.isGlobalAdmin(actor) ? null : await this.access.branchIds(actor);
    return this.ds.query(`SELECT s.id, s.phone AS "studentPhone",
      substring(s.notes from '(?i)(?:^|;) *стоимость +([0-9]{1,8}) *(?:;|$)')::float8 * 100 AS "subscription",
      substring(s.notes from '(?i)(?:^|;) *дата оплаты +([0-9]{1,2}) *(?:;|$)')::int AS "dueDay",
      inv.due_date::text AS "dueDate", s.full_name AS "studentName", b.name AS "branchName",
      COALESCE(gr.names, '') AS "groupName", COALESCE(pr.names, '') AS "parentName",
      COALESCE(pr.phones, '') AS "parentPhone", COALESCE(inv.amount, r.amount, 0)::float8 AS amount,
      COALESCE(inv.paid_amount, CASE WHEN r.paid THEN r.amount ELSE 0 END, 0)::float8 AS "paidAmount",
      CASE WHEN inv.n > 0 THEN CASE WHEN inv.paid_amount >= inv.amount THEN 'paid' WHEN inv.paid_amount > 0 THEN 'partial' ELSE 'unpaid' END
        WHEN r.paid THEN 'paid' ELSE 'unpaid' END AS status,
      r.paid_at::text AS "paidAt", COALESCE(r.method, 'Kaspi') AS method,
      COALESCE(inv.ids, '[]'::jsonb) AS "invoiceIds"
      FROM students s LEFT JOIN branches b ON b.id=s.branch_id
      LEFT JOIN student_payment_register r ON r.student_id=s.id AND r.period=$1::date
      LEFT JOIN LATERAL (SELECT string_agg(DISTINCT g.name, ', ') AS names FROM group_enrollments e JOIN groups g ON g.id=e.group_id
        WHERE e.student_id=s.id AND e.deleted_at IS NULL AND e.end_date IS NULL AND g.deleted_at IS NULL) gr ON true
      LEFT JOIN LATERAL (SELECT string_agg(DISTINCT u.full_name, ', ') AS names, string_agg(DISTINCT u.phone, ', ') AS phones
        FROM parent_students ps JOIN users u ON u.id=ps.parent_id WHERE ps.student_id=s.id AND ps.deleted_at IS NULL AND u.deleted_at IS NULL) pr ON true
      LEFT JOIN LATERAL (SELECT count(*) AS n, min(i.due_date) FILTER (WHERE i.paid_amount < i.amount) AS due_date, sum(i.amount) AS amount, sum(i.paid_amount) AS paid_amount, jsonb_agg(i.id ORDER BY i.created_at) AS ids
        FROM invoices i WHERE i.student_id=s.id AND i.period=$1::date AND i.deleted_at IS NULL AND i.status <> 'cancelled') inv ON true
      WHERE s.deleted_at IS NULL
        AND ($2::uuid IS NULL OR s.branch_id=$2 OR EXISTS (SELECT 1 FROM group_enrollments e JOIN groups g ON g.id=e.group_id WHERE e.student_id=s.id AND e.deleted_at IS NULL AND e.end_date IS NULL AND g.branch_id=$2))
        AND ($3::uuid[] IS NULL OR s.branch_id=ANY($3) OR EXISTS (SELECT 1 FROM group_enrollments e JOIN groups g ON g.id=e.group_id WHERE e.student_id=s.id AND e.deleted_at IS NULL AND e.end_date IS NULL AND g.branch_id=ANY($3)))
      ORDER BY s.full_name, s.id`, [q.period, q.branchId ?? null, scope]);
  }

  @Put(':id')
  async save(@CurrentUser() actor: Actor, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: RegisterPayment) {
    await this.access.assertStudent(actor, id);
    if (dto.paid && (!dto.amount || !dto.paidAt)) throw new BadRequestException('Укажите сумму и дату оплаты');
    return this.ds.transaction(async m => {
      const [student] = await m.query('SELECT id FROM students WHERE id=$1 AND deleted_at IS NULL FOR UPDATE', [id]);
      if (!student) throw new BadRequestException('Ученик не найден');
      const invoices = await m.query(`SELECT id FROM invoices WHERE student_id=$1 AND period=$2::date AND deleted_at IS NULL AND status <> 'cancelled'`, [id, dto.period]);
      if (invoices.length) throw new BadRequestException('У ученика есть начисление. Внесите оплату в карточке счёта.');
      const [before] = await m.query('SELECT * FROM student_payment_register WHERE student_id=$1 AND period=$2::date', [id, dto.period]);
      await m.query(`INSERT INTO student_payment_register(student_id,period,amount,paid,paid_at,method,updated_by)
        VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(student_id,period) DO UPDATE SET amount=EXCLUDED.amount, paid=EXCLUDED.paid,
        paid_at=EXCLUDED.paid_at, method=EXCLUDED.method, updated_by=EXCLUDED.updated_by, updated_at=now()`,
        [id, dto.period, dto.amount, dto.paid, dto.paid ? dto.paidAt : null, dto.method, actor.id]);
      await this.audit.log(actor, 'student.payment.update', 'student', id, { before: before ?? null, after: dto }, m);
      return { ok: true };
    });
  }
}
