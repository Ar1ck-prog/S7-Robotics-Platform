import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { loadEnv } from '../config/env';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { Role, User, UserStatus } from '../users/user.entity';
import { Task, TaskComment, TaskPriority, TaskStatus } from './task.entities';
import { isAdminRole } from '../users/user.entity';

export interface TaskInput {
  title?: string;
  description?: string | null;
  assigneeId?: string;
  priority?: TaskPriority;
  dueAt?: string | null;
  groupId?: string | null;
  studentId?: string | null;
  status?: TaskStatus;
}

const LINK: Record<Role, string> = { [Role.ADMIN]: '/admin/tasks', [Role.SUPER_ADMIN]: '/admin/tasks', [Role.BRANCH_ADMIN]: '/admin/tasks', [Role.MENTOR]: '/mentor/tasks', [Role.PARENT]: '/parent' };
const STATUS_LABEL: Record<TaskStatus, string> = { new: 'новая', in_progress: 'в работе', done: 'готово' };

/**
 * Tasks (spec 5.4): admins assign, mentors see their own and move them through New → In progress → Done.
 * Due-date reminders: 24 h before and once when overdue.
 */
@Injectable()
export class TasksService {
  private readonly log = new Logger('Tasks');

  constructor(
    private readonly ds: DataSource,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeGateway,
    private readonly audit: AuditService,
  ) {}

  async plan(actor: Actor, items: {title:string; assigneeId:string; dueAt:string}[], plan?:{title:string;startsAt:string}, eventId?:string) {
    const result = await this.ds.transaction(async m => {
      const [event] = plan
        ? await m.query('INSERT INTO task_events(title,starts_at,created_by) VALUES ($1,$2,$3) RETURNING id,title',[plan.title.trim(),plan.startsAt,actor.id])
        : await m.query('SELECT id,title FROM task_events WHERE id=$1 AND closed_at IS NULL FOR UPDATE',[eventId]);
      if(!event) throw new BadRequestException('Событие закрыто или не найдено');
      const staff: {id:string;role:Role}[]=await m.query("SELECT id,role FROM users WHERE id=ANY($1::uuid[]) AND deleted_at IS NULL AND status='active' AND role IN ('ADMIN','SUPER_ADMIN','MENTOR')",[items.map(t=>t.assigneeId)]);
      const rows=items.map(item=>{
        if(!item.title.trim() || !staff.some(u=>u.id===item.assigneeId)) throw new BadRequestException('Проверьте название и исполнителя каждой задачи');
        return m.create(Task,{eventId:event.id,title:item.title.trim(),assigneeId:item.assigneeId,createdById:actor.id,dueAt:new Date(item.dueAt)});
      });
      const saved=await m.save(Task,rows);
      await this.audit.log(actor,plan?'event.create':'event.items','event',event.id,{tasks:saved.map(t=>t.id)},m);
      return { event, saved, staff };
    });
    for(const t of result.saved) {
      this.changed(t);
      if(t.assigneeId===actor.id) continue;
      const u=result.staff.find(v=>v.id===t.assigneeId)!;
      await this.notifications.notify([u.id],{
        type:'task.assigned',title:'Новая задача: '+t.title,body:result.event.title+' · '+fmt(t.dueAt!),
        link:LINK[u.role]+'?task='+t.id,data:{taskId:t.id}
      }).catch(()=>this.log.warn('Не удалось отправить уведомление о задаче '+t.id));
    }
    return result.event;
  }


  private repo = () => this.ds.getRepository(Task);

  private select(where: string) {
    return `SELECT t.id, t.event_id AS "eventId", ev.title AS "eventTitle", ev.starts_at AS "eventDate", t.title, t.description, t.status, t.priority, t.due_at AS "dueAt", t.completed_at AS "completedAt",
                   t.created_at AS "createdAt", t.updated_at AS "updatedAt",
                   t.assignee_id AS "assigneeId", a.full_name AS "assigneeName", a.role AS "assigneeRole",
                   t.created_by_id AS "createdById", c.full_name AS "createdByName",
                   t.group_id AS "groupId", g.name AS "groupName", t.student_id AS "studentId", s.full_name AS "studentName",
                   (t.status <> 'done' AND t.due_at < now()) AS overdue,
                   (SELECT count(*)::int FROM task_comments tc WHERE tc.task_id = t.id AND tc.deleted_at IS NULL) AS comments
              FROM tasks t
              LEFT JOIN task_events ev ON ev.id=t.event_id
              JOIN users a ON a.id = t.assignee_id
              JOIN users c ON c.id = t.created_by_id
              LEFT JOIN groups g ON g.id = t.group_id
              LEFT JOIN students s ON s.id = t.student_id
             WHERE t.deleted_at IS NULL AND ${where}`;
  }

  async list(actor: Actor, q: { assigneeId?: string; status?: TaskStatus; q?: string }) {
    const params: unknown[] = [];
    const cond: string[] = [];
    if (!isAdminRole(actor.role)) {
      params.push(actor.id);
      cond.push(`t.assignee_id = $${params.length}`);
    } else if (q.assigneeId) {
      params.push(q.assigneeId);
      cond.push(`t.assignee_id = $${params.length}`);
    }
    if (q.status) {
      params.push(q.status);
      cond.push(`t.status = $${params.length}`);
    }
    if (q.q?.trim()) {
      params.push(`%${q.q.trim()}%`);
      cond.push(`(t.title ILIKE $${params.length} OR t.description ILIKE $${params.length})`);
    }
    // done tasks older than 30 days fall off the board to keep it light
    cond.push(`(t.status <> 'done' OR t.completed_at > now() - interval '30 days')`);
    return this.ds.query(
      `${this.select(cond.join(' AND '))}
       ORDER BY (t.status = 'done'), (t.priority = 'high') DESC, t.due_at NULLS LAST, t.created_at DESC LIMIT 500`,
      params,
    );
  }

  private async load(actor: Actor, id: string) {
    const t = await this.repo().findOne({ where: { id } });
    if (!t) throw new NotFoundException('Задача не найдена');
    if (!isAdminRole(actor.role) && t.assigneeId !== actor.id) throw new ForbiddenException('Это не ваша задача');
    return t;
  }

  async get(actor: Actor, id: string) {
    await this.load(actor, id);
    const [task] = await this.ds.query(this.select('t.id = $1'), [id]);
    const comments = await this.ds.query(
      `SELECT tc.id, tc.text, tc.created_at AS "createdAt", tc.author_id AS "authorId", u.full_name AS "authorName", u.role AS "authorRole"
         FROM task_comments tc JOIN users u ON u.id = tc.author_id
        WHERE tc.task_id = $1 AND tc.deleted_at IS NULL ORDER BY tc.created_at`,
      [id],
    );
    return { ...task, comments };
  }

  private async assertAssignee(id: string) {
    const u = await this.ds.getRepository(User).findOne({ where: { id } });
    if (!u || u.status === UserStatus.BLOCKED || u.role === Role.PARENT) throw new BadRequestException('Задачу можно поставить ментору или администратору');
    return u;
  }

  async create(actor: Actor, dto: TaskInput) {
    if (!dto.title?.trim()) throw new BadRequestException('Напишите, что нужно сделать');
    const assignee = await this.assertAssignee(dto.assigneeId!);
    const t = await this.repo().save(
      this.repo().create({
        title: dto.title.trim(),
        description: dto.description?.trim() || null,
        assigneeId: assignee.id,
        createdById: actor.id,
        priority: dto.priority ?? TaskPriority.NORMAL,
        dueAt: dto.dueAt ? new Date(dto.dueAt) : null,
        groupId: dto.groupId ?? null,
        studentId: dto.studentId ?? null,
      }),
    );
    await this.audit.log(actor, 'task.create', 'task', t.id, { assigneeId: assignee.id, title: t.title });
    if (assignee.id !== actor.id) {
      await this.notifications.notify([assignee.id], {
        type: 'task.assigned',
        title: dto.priority === TaskPriority.HIGH ? `Срочная задача: ${t.title}` : `Новая задача: ${t.title}`,
        body: t.dueAt ? `Срок — ${fmt(t.dueAt)}` : null,
        link: `${LINK[assignee.role]}?task=${t.id}`,
        data: { taskId: t.id },
        external: true,
      });
    }
    this.changed(t);
    return this.get(actor, t.id);
  }

  /** Admin edits anything; the assignee may only move the status. */
  async update(actor: Actor, id: string, dto: TaskInput) {
    const t = await this.load(actor, id);
    if (!isAdminRole(actor.role)) {
      const extra = Object.keys(dto).filter((k) => k !== 'status' && (dto as Record<string, unknown>)[k] !== undefined);
      if (extra.length) throw new ForbiddenException('Можно менять только статус');
    }
    const patch: Partial<Task> = {};
    if (dto.title !== undefined) {
      if (!dto.title.trim()) throw new BadRequestException('Название не может быть пустым');
      patch.title = dto.title.trim();
    }
    if (dto.description !== undefined) patch.description = dto.description?.trim() || null;
    if (dto.priority) patch.priority = dto.priority;
    if (t.eventId && dto.dueAt === null) throw new BadRequestException('Укажите срок задачи события');
    if (dto.dueAt !== undefined) {
      patch.dueAt = dto.dueAt ? new Date(dto.dueAt) : null;
      patch.remindersSent = []; // new deadline → remind again
    }
    if (dto.groupId !== undefined) patch.groupId = dto.groupId;
    if (dto.studentId !== undefined) patch.studentId = dto.studentId;
    if (dto.assigneeId && dto.assigneeId !== t.assigneeId) patch.assigneeId = (await this.assertAssignee(dto.assigneeId)).id;
    if (dto.status && dto.status !== t.status) {
      patch.status = dto.status;
      patch.completedAt = dto.status === TaskStatus.DONE ? new Date() : null;
    }
    await this.repo().update(id, patch);
    const next = { ...t, ...patch } as Task;
    await this.audit.log(actor, 'task.update', 'task', id, patch as Record<string, unknown>);

    if (patch.status) {
      // tell the author when the assignee moves the task (most of all — when it is done)
      if (actor.id !== t.createdById) {
        const [author] = await this.ds.query(`SELECT role FROM users WHERE id = $1`, [t.createdById]);
        await this.notifications.notify([t.createdById], {
          type: patch.status === TaskStatus.DONE ? 'task.done' : 'task.assigned',
          title: patch.status === TaskStatus.DONE ? `Выполнено: ${t.title}` : `Задача «${t.title}» — ${STATUS_LABEL[patch.status]}`,
          body: actor.fullName,
          link: `${LINK[(author?.role as Role) ?? Role.ADMIN]}?task=${id}`,
          data: { taskId: id },
        });
      }
    }
    if (patch.assigneeId) {
      const u = await this.ds.getRepository(User).findOneByOrFail({ id: patch.assigneeId });
      await this.notifications.notify([u.id], {
        type: 'task.assigned',
        title: `Новая задача: ${next.title}`,
        link: `${LINK[u.role]}?task=${id}`,
        data: { taskId: id },
      });
    }
    this.changed(next, t.assigneeId);
    return this.get(actor, id);
  }

  async remove(actor: Actor, id: string) {
    const t = await this.load(actor, id);
    await this.repo().softDelete(id);
    await this.audit.log(actor, 'task.delete', 'task', id, { title: t.title });
    this.changed(t);
    return { ok: true };
  }

  async comment(actor: Actor, id: string, text: string) {
    const t = await this.load(actor, id);
    const body = text?.trim();
    if (!body) throw new BadRequestException('Пустой комментарий');
    const repo = this.ds.getRepository(TaskComment);
    await repo.save(repo.create({ taskId: id, authorId: actor.id, text: body.slice(0, 4000) }));
    const others = [t.assigneeId, t.createdById].filter((u) => u !== actor.id);
    for (const uid of new Set(others)) {
      const [u] = await this.ds.query(`SELECT role FROM users WHERE id = $1`, [uid]);
      if (!u) continue;
      await this.notifications.notify([uid], {
        type: 'task.assigned',
        title: `Комментарий к задаче «${t.title}»`,
        body: `${actor.fullName}: ${body.slice(0, 140)}`,
        link: `${LINK[u.role as Role]}?task=${id}`,
        data: { taskId: id },
      });
    }
    this.changed(t);
    return this.get(actor, id);
  }

  private changed(t: Task, previousAssignee?: string) {
    this.realtime.toUsers([...new Set([t.assigneeId, t.createdById, previousAssignee].filter(Boolean) as string[])], 'tasks.changed', { id: t.id });
    this.realtime.toUsers([...new Set([t.assigneeId, previousAssignee].filter(Boolean) as string[])], 'counters', {});
  }

  /** Every 10 minutes: remind about tasks due within 24 h and about overdue ones (each once). */
  @Cron(CronExpression.EVERY_10_MINUTES)
  async cronReminders() {
    if (loadEnv().NODE_ENV === 'test') return;
    await this.runReminders().catch((e) => this.log.error(`task reminders: ${(e as Error).message}`));
  }

  async runReminders() {
    const due: (Task & { role: Role })[] = await this.ds.query(
      `SELECT t.id, t.title, t.due_at AS "dueAt", t.assignee_id AS "assigneeId", t.created_by_id AS "createdById", u.role,
              t.reminders_sent AS "remindersSent"
         FROM tasks t JOIN users u ON u.id = t.assignee_id
        WHERE t.deleted_at IS NULL AND t.status <> 'done' AND t.due_at IS NOT NULL AND t.due_at < now() + interval '24 hours'`,
    );
    let sent = 0;
    for (const t of due) {
      const overdue = new Date(t.dueAt!).getTime() < Date.now();
      const kind = overdue ? 'overdue' : 'soon';
      if (t.remindersSent.includes(kind)) continue;
      await this.notifications.notify([t.assigneeId], {
        type: 'task.due',
        title: overdue ? `Просрочена задача: ${t.title}` : `Срок задачи завтра: ${t.title}`,
        body: `Срок — ${fmt(t.dueAt!)}`,
        link: `${LINK[t.role]}?task=${t.id}`,
        dedupKey: `task:${t.id}:${kind}:${new Date(t.dueAt!).getTime()}`,
        data: { taskId: t.id },
        external: true,
      });
      if (overdue && t.createdById !== t.assigneeId) {
        await this.notifications.notify([t.createdById], {
          type: 'task.due',
          title: `Ментор не успел: ${t.title}`,
          link: `/admin/tasks?task=${t.id}`,
          dedupKey: `task:${t.id}:overdue-author:${new Date(t.dueAt!).getTime()}`,
          data: { taskId: t.id },
        });
      }
      await this.ds.query(`UPDATE tasks SET reminders_sent = array_append(reminders_sent, $2) WHERE id = $1`, [t.id, kind]);
      sent++;
    }
    return { sent };
  }
}

const fmt = (d: Date) =>
  new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Almaty', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(d));
