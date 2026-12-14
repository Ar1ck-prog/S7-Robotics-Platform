import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { In, IsNull, Repository } from 'typeorm';
import { Actor } from '../common/actor';
import { pageArgs, PageQuery } from '../common/pagination';
import { loadEnv } from '../config/env';
import { QUEUE_NOTIFICATIONS } from '../queue/queues';
import { Role, User, UserStatus } from '../users/user.entity';
import { Notification, NotificationType } from './notification.entity';

export interface NotifyInput {
  type: NotificationType;
  title: string;
  body?: string | null;
  link?: string | null;
  data?: Record<string, unknown>;
  /** If set, a user gets this notification at most once. */
  dedupKey?: string;
  /** Also deliver via external channel (Telegram/SMS) — respecting quiet hours. */
  external?: boolean;
}

export const NOTIFICATION_CREATED = 'notification.created';

@Injectable()
export class NotificationsService {
  private readonly log = new Logger('Notifications');

  constructor(
    @InjectRepository(Notification) private readonly repo: Repository<Notification>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectQueue(QUEUE_NOTIFICATIONS) private readonly queue: Queue,
    private readonly events: EventEmitter2,
  ) {}

  /** Creates in-app notifications (deduplicated) and emits them to connected clients. */
  async notify(userIds: string[], input: NotifyInput): Promise<Notification[]> {
    const ids = [...new Set(userIds.filter(Boolean))];
    if (!ids.length) return [];
    let targets = ids;
    if (input.dedupKey) {
      const existing = await this.repo.find({ where: { userId: In(ids), dedupKey: input.dedupKey }, select: { userId: true } });
      const done = new Set(existing.map((e) => e.userId));
      targets = ids.filter((id) => !done.has(id));
    }
    if (!targets.length) return [];
    const rows = await this.repo.save(
      targets.map((userId) =>
        this.repo.create({
          userId,
          type: input.type,
          title: input.title,
          body: input.body ?? null,
          link: input.link ?? null,
          data: input.data ?? null,
          dedupKey: input.dedupKey ?? null,
        }),
      ),
    );
    for (const n of rows) this.events.emit(NOTIFICATION_CREATED, n);
    if (input.external && loadEnv().QUEUES_ENABLED) {
      await Promise.all(
        rows.map((n) => this.queue.add('deliver', { notificationId: n.id }, { removeOnComplete: 1000, removeOnFail: 1000, attempts: 3 })),
      ).catch((e) => this.log.warn(`queue unavailable: ${(e as Error).message}`));
    }
    return rows;
  }

  async notifyAdmins(input: NotifyInput) {
    const admins = await this.users.find({ where: { role: In([Role.ADMIN, Role.SUPER_ADMIN]), status: UserStatus.ACTIVE }, select: { id: true } });
    return this.notify(
      admins.map((a) => a.id),
      input,
    );
  }

  async list(actor: Actor, q: PageQuery & { unread?: boolean }) {
    const { skip, take, page, pageSize } = pageArgs(q);
    const [items, total] = await this.repo.findAndCount({
      where: { userId: actor.id, ...(q.unread ? { readAt: IsNull() } : {}) },
      order: { createdAt: 'DESC' },
      skip,
      take,
    });
    const unread = await this.repo.count({ where: { userId: actor.id, readAt: IsNull() } });
    return { items, total, page, pageSize, unread };
  }

  async markRead(actor: Actor, id: string) {
    const n = await this.repo.findOne({ where: { id, userId: actor.id } });
    if (!n) throw new NotFoundException();
    if (!n.readAt) await this.repo.update(id, { readAt: new Date() });
    return { ok: true };
  }

  async markAllRead(actor: Actor) {
    await this.repo.update({ userId: actor.id, readAt: IsNull() }, { readAt: new Date() });
    return { ok: true };
  }
}
