import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { KnowledgeKind, WaKnowledgeItem } from '../whatsapp/conversation.entities';

export interface KnowledgeInput {
  kind: KnowledgeKind;
  title: string;
  content: string;
  lang?: string;
  published?: boolean;
  sort?: number;
}

/** One fact the external assistant may use. `ref` is what the model cites back. */
export interface PublicFact {
  ref: string;
  kind: string;
  title: string;
  content: string;
}

/** Every call sends the whole list: keep cost bounded. Knowledge items come first and win over the catalog. */
export const MAX_FACTS_CHARS = 20_000;
function capFacts(facts: PublicFact[]) {
  const out: PublicFact[] = [];
  let total = 0;
  for (const f of facts) {
    total += f.title.length + f.content.length + 16;
    if (total > MAX_FACTS_CHARS) break;
    out.push(f);
  }
  return out;
}

const DAYS = ['', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

/**
 * Public knowledge base for external customers.
 *
 * This is the ONLY data source of the WhatsApp assistant. It reads an explicit allowlist of columns:
 * published knowledge items written by administrators, and (when enabled) course names/descriptions/ages,
 * branch names/addresses/phones and group schedules with a free-places count. It never touches students,
 * parents, phones of customers, contracts, invoices, debts, payroll, users or settings.
 * Prices are published only as knowledge items: tariffs in the CRM include individual agreements.
 */
@Injectable()
export class KnowledgeService {
  constructor(
    private readonly ds: DataSource,
    private readonly audit: AuditService,
  ) {}

  list() {
    return this.ds.getRepository(WaKnowledgeItem).find({ order: { kind: 'ASC', sort: 'ASC', createdAt: 'ASC' } });
  }

  async create(actor: Actor, dto: KnowledgeInput) {
    const repo = this.ds.getRepository(WaKnowledgeItem);
    const item = await repo.save(repo.create({ ...dto, title: dto.title.trim(), content: dto.content.trim(), lang: dto.lang ?? 'any', updatedById: actor.id }));
    await this.audit.log(actor, 'ai_admin.knowledge.create', 'wa_knowledge_item', item.id, { kind: item.kind, title: item.title });
    return item;
  }

  async update(actor: Actor, id: string, dto: Partial<KnowledgeInput>) {
    const repo = this.ds.getRepository(WaKnowledgeItem);
    const item = await repo.findOne({ where: { id } });
    if (!item) throw new NotFoundException('Запись не найдена');
    Object.assign(item, dto, { updatedById: actor.id });
    if (dto.title) item.title = dto.title.trim();
    if (dto.content) item.content = dto.content.trim();
    await repo.save(item);
    await this.audit.log(actor, 'ai_admin.knowledge.update', 'wa_knowledge_item', id, { changed: Object.keys(dto) });
    return item;
  }

  async remove(actor: Actor, id: string) {
    await this.ds.getRepository(WaKnowledgeItem).softDelete(id);
    await this.audit.log(actor, 'ai_admin.knowledge.delete', 'wa_knowledge_item', id);
    return { ok: true };
  }

  /** Facts the model may see. `catalog` adds courses, branches and group schedules from the CRM (allowlisted columns). */
  async publicFacts(catalog: boolean): Promise<PublicFact[]> {
    const items = await this.ds.getRepository(WaKnowledgeItem).find({ where: { published: true }, order: { kind: 'ASC', sort: 'ASC', createdAt: 'ASC' } });
    const facts: PublicFact[] = items.map((i, n) => ({ ref: `K${n + 1}`, kind: i.kind, title: i.title, content: i.content.slice(0, 2000) }));
    if (!catalog) return capFacts(facts);

    const courses: { name: string; direction: string; level: string | null; description: string | null; age_from: number | null; age_to: number | null }[] =
      await this.ds.query(`SELECT name, direction, level, description, age_from, age_to FROM courses WHERE deleted_at IS NULL AND is_active ORDER BY name`);
    courses.forEach((c, n) => {
      const ages = c.age_from || c.age_to ? `Возраст: ${c.age_from ?? '?'}–${c.age_to ?? '?'} лет.` : '';
      facts.push({
        ref: `C${n + 1}`,
        kind: 'direction',
        title: c.name,
        content: [`Направление: ${c.direction}${c.level ? `, уровень ${c.level}` : ''}.`, ages, c.description ?? ''].filter(Boolean).join(' '),
      });
    });
    const branches: { name: string; address: string | null; phone: string | null }[] = await this.ds.query(
      `SELECT name, address, phone FROM branches WHERE deleted_at IS NULL AND is_active ORDER BY name`,
    );
    branches.forEach((b, n) =>
      facts.push({
        ref: `B${n + 1}`,
        kind: 'address',
        title: b.name,
        content:
          [b.address && `Адрес: ${b.address}.`, b.phone && `Телефон филиала: ${b.phone}.`].filter(Boolean).join(' ') || 'Адрес уточняйте у администратора.',
      }),
    );
    // free places = capacity − active enrollments; names of children are never selected
    const groups: {
      name: string;
      course: string;
      branch: string | null;
      schedule: { weekday: number; startTime: string; durationMin: number }[];
      free: number;
    }[] = await this.ds.query(
      `SELECT g.name, c.name AS course, b.name AS branch, g.schedule,
              GREATEST(g.capacity - (SELECT count(*) FROM group_enrollments e WHERE e.group_id = g.id AND e.end_date IS NULL AND e.deleted_at IS NULL), 0)::int AS free
         FROM groups g JOIN courses c ON c.id = g.course_id LEFT JOIN branches b ON b.id = g.branch_id
        WHERE g.deleted_at IS NULL AND g.status IN ('active', 'recruiting') ORDER BY c.name, g.name`,
    );
    groups.forEach((g, n) => {
      const slots = (Array.isArray(g.schedule) ? g.schedule : []).map((s) => `${DAYS[s.weekday] ?? '?'} ${s.startTime} (${s.durationMin} мин)`).join(', ');
      facts.push({
        ref: `G${n + 1}`,
        kind: 'schedule',
        title: `Группа ${g.name} · ${g.course}`,
        content: `${g.branch ? `Филиал: ${g.branch}. ` : ''}Расписание: ${slots || 'уточняется'}. ${g.free > 0 ? `Есть свободные места (${g.free}).` : 'Свободных мест нет.'}`,
      });
    });
    return capFacts(facts);
  }
}
