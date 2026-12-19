import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CurrentUser, Roles } from '../common/decorators';
import { Actor } from '../common/actor';
import { Role } from '../users/user.entity';
import { IsDay } from '../common/validators';

class TrialDates {
  @IsDay() from: string;
  @IsDay() to: string;
}
@Controller('mentor/trials')
@Roles(Role.MENTOR)
export class TrialsController {
  constructor(private ds: DataSource) {}

  @Get()
  async list(@CurrentUser() actor:Actor,@Query() dates:TrialDates) {
    const span=Date.parse(dates.to)-Date.parse(dates.from);
    if (!Number.isFinite(span) || span<0 || span>31*86400000) throw new BadRequestException('Проверьте даты');
    return this.ds.query(`WITH bookings AS (
      SELECT s.id,s.full_name AS name,s.trial_lesson_id AS lesson_id,s.trial_mentor_id AS mentor_id,s.trial_at AS starts,s.branch_id
        FROM students s WHERE s.deleted_at IS NULL AND s.status='trial'
      UNION ALL
      SELECT a.id,coalesce(nullif(trim(a.child_name),''),'Имя уточняется'),a.trial_lesson_id,NULL,NULL,a.branch_id
        FROM leads a WHERE a.deleted_at IS NULL AND a.status='trial' AND a.trial_lesson_id IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM students s WHERE s.id=a.student_id AND s.deleted_at IS NULL AND s.status='trial' AND (s.trial_at IS NOT NULL OR s.trial_lesson_id IS NOT NULL))
    )
    SELECT b.id,b.name,coalesce(l.starts_at,b.starts) AS "startsAt",l.id AS "lessonId",g.name AS "groupName",
           br.name AS "branchName",coalesce(l.room,g.room) AS room
      FROM bookings b LEFT JOIN lessons l ON b.lesson_id=l.id
      LEFT JOIN groups g ON g.id=l.group_id
      LEFT JOIN branches br ON br.id=coalesce(g.branch_id,b.branch_id)
      WHERE ((b.lesson_id IS NULL AND b.mentor_id=$1) OR
        (l.id IS NOT NULL AND l.deleted_at IS NULL AND l.status='planned' AND g.deleted_at IS NULL AND g.status<>'archived'
           AND coalesce(l.mentor_id,g.mentor_id)=$1))
      AND (coalesce(l.starts_at,b.starts) AT TIME ZONE 'Asia/Aqtau')::date BETWEEN $2::date AND $3::date
      ORDER BY "startsAt",b.name`,[actor.id,dates.from,dates.to]);
  }
}
