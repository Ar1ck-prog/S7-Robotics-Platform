import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Actor } from '../common/actor';
import { Group, Lesson } from '../center/center.entities';
import { Role } from '../users/user.entity';

/**
 * Ownership checks used by every service:
 *  - mentor ↔ group (own groups) and mentor ↔ lesson (own or substitution)
 *  - parent ↔ child (ParentStudent link)
 * Admins pass every check. Never rely on the frontend for these rules.
 */
@Injectable()
export class AccessService {
  constructor(private readonly ds: DataSource) {}

  async mentorGroupIds(mentorId: string): Promise<string[]> {
    const rows = await this.ds.query(`SELECT id FROM groups WHERE mentor_id = $1 AND deleted_at IS NULL`, [mentorId]);
    return rows.map((r: { id: string }) => r.id);
  }

  async parentStudentIds(parentId: string): Promise<string[]> {
    const rows = await this.ds.query(`SELECT student_id FROM parent_students WHERE parent_id = $1 AND deleted_at IS NULL`, [parentId]);
    return rows.map((r: { student_id: string }) => r.student_id);
  }

  /** Students currently or previously in groups of this mentor (for chats and student cards). */
  async mentorStudentIds(mentorId: string): Promise<string[]> {
    const rows = await this.ds.query(
      `SELECT DISTINCT e.student_id FROM group_enrollments e
         JOIN groups g ON g.id = e.group_id AND g.deleted_at IS NULL
        WHERE e.deleted_at IS NULL AND g.mentor_id = $1 AND (e.end_date IS NULL OR e.end_date >= now()::date - 30)`,
      [mentorId],
    );
    return rows.map((r: { student_id: string }) => r.student_id);
  }

  async assertGroup(actor: Actor, groupId: string) {
    const group = await this.ds.getRepository(Group).findOne({ where: { id: groupId } });
    if (!group) throw new NotFoundException('Группа не найдена');
    if (actor.role === Role.ADMIN) return group;
    if (actor.role === Role.MENTOR && group.mentorId === actor.id) return group;
    throw new ForbiddenException('Нет доступа к этой группе');
  }

  async assertLesson(actor: Actor, lessonId: string) {
    const lesson = await this.ds.getRepository(Lesson).findOne({ where: { id: lessonId }, relations: { group: true } });
    if (!lesson) throw new NotFoundException('Занятие не найдено');
    if (actor.role === Role.ADMIN) return lesson;
    if (actor.role === Role.MENTOR && (lesson.mentorId === actor.id || (!lesson.mentorId && lesson.group.mentorId === actor.id))) return lesson;
    throw new ForbiddenException('Нет доступа к этому занятию');
  }

  async canSeeStudent(actor: Actor, studentId: string) {
    if (actor.role === Role.ADMIN) return true;
    if (actor.role === Role.PARENT) return (await this.parentStudentIds(actor.id)).includes(studentId);
    if (actor.role === Role.MENTOR) {
      if ((await this.mentorStudentIds(actor.id)).includes(studentId)) return true;
      // substitution: student enrolled in a group where this mentor teaches a lesson today ± 1 day
      const rows = await this.ds.query(
        `SELECT 1 FROM lessons l JOIN group_enrollments e ON e.group_id = l.group_id AND e.deleted_at IS NULL AND e.end_date IS NULL
          WHERE l.mentor_id = $1 AND e.student_id = $2 AND l.deleted_at IS NULL
            AND l.starts_at BETWEEN now() - interval '2 days' AND now() + interval '2 days' LIMIT 1`,
        [actor.id, studentId],
      );
      return rows.length > 0;
    }
    return false;
  }

  async assertStudent(actor: Actor, studentId: string) {
    if (!(await this.canSeeStudent(actor, studentId))) throw new ForbiddenException('Нет доступа к этому ребёнку');
  }
}
