import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Actor } from '../common/actor';
import { likeTerm, Page, pageArgs } from '../common/pagination';
import { AuditLog } from './audit-log.entity';
import { AuditQuery } from './audit.dto';

@Injectable()
export class AuditService {
  constructor(@InjectRepository(AuditLog) private readonly repo: Repository<AuditLog>) {}

  /** Writes an audit record. Pass `manager` to stay inside the caller's transaction. */
  async log(
    actor: Actor | null,
    action: string,
    entityType: string,
    entityId: string | null,
    data?: Record<string, unknown> | null,
    manager?: EntityManager,
  ) {
    const repo = manager ? manager.getRepository(AuditLog) : this.repo;
    await repo.insert({
      actorId: actor && actor.id !== '00000000-0000-0000-0000-000000000000' ? actor.id : null,
      actorName: actor?.fullName ?? null,
      action,
      entityType,
      entityId,
      data: (data ?? null) as never,
      ip: actor?.ip ?? null,
    });
  }

  async list(q: AuditQuery): Promise<Page<AuditLog>> {
    const { skip, take, page, pageSize } = pageArgs(q);
    const qb = this.repo.createQueryBuilder('a').orderBy('a.created_at', 'DESC').skip(skip).take(take);
    if (q.entityType) qb.andWhere('a.entity_type = :t', { t: q.entityType });
    if (q.entityId) qb.andWhere('a.entity_id = :eid', { eid: q.entityId });
    if (q.actorId) qb.andWhere('a.actor_id = :aid', { aid: q.actorId });
    if (q.action) qb.andWhere('a.action LIKE :act', { act: `${q.action}%` });
    if (q.from) qb.andWhere('a.created_at >= :from', { from: q.from });
    if (q.to) qb.andWhere('a.created_at < :to', { to: q.to });
    const term = likeTerm(q.q);
    if (term) qb.andWhere('(a.actor_name ILIKE :term OR a.action ILIKE :term)', { term });
    const [items, total] = await qb.getManyAndCount();
    return { items, total, page, pageSize };
  }
}
