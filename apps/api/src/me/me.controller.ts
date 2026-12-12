import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { DataSource } from 'typeorm';
import { Actor } from '../common/actor';
import { CurrentUser } from '../common/decorators';

@ApiTags('me')
@ApiBearerAuth()
@Controller('me')
export class MeController {
  constructor(private readonly ds: DataSource) {}

  /** Badges for the navigation: open tasks and unread notifications. */
  @Get('counters')
  async counters(@CurrentUser() actor: Actor) {
    const present = await this.existingTables();
    const safe = async (sql: string, ...tables: string[]) => {
      if (!tables.every((t) => present.has(t))) return 0; // module not migrated yet
      try {
        const r = await this.ds.query(sql, [actor.id]);
        return Number(r[0]?.n ?? 0);
      } catch {
        return 0; // table may not exist yet during partial migrations
      }
    };
    const [notifications, tasks] = await Promise.all([
      safe(`SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL`, 'notifications'),
      safe(`SELECT count(*)::int AS n FROM tasks WHERE assignee_id = $1 AND status <> 'done' AND deleted_at IS NULL`, 'tasks'),
    ]);
    return { notifications, tasks };
  }

  private tables: { at: number; names: Set<string> } | null = null;

  /** Which optional tables exist (cached for a minute) — avoids failing queries before later modules are migrated. */
  private async existingTables() {
    if (this.tables && Date.now() - this.tables.at < 60_000) return this.tables.names;
    const rows: { t: string }[] = await this.ds.query(
      `SELECT table_name AS t FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ANY($1)`,
      [['notifications', 'tasks']],
    );
    this.tables = { at: Date.now(), names: new Set(rows.map((r) => r.t)) };
    return this.tables.names;
  }
}
