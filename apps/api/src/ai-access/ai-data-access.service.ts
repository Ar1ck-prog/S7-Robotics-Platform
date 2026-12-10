import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AccessService } from '../access/access.service';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { Role } from '../users/user.entity';
import { AiDataAccessLog, AiDataPermission, AiGlobalSettings, AiProfileSettings } from './ai-access.entities';
import {
  AccessLevel,
  AiProfile,
  atLeast,
  CEILING,
  DataCategory,
  DEFAULTS,
  HARD_MAX_RECORDS,
  HARD_MAX_TOOL_CALLS,
  MAX_TOOL_RESULT_CHARS,
  minLevel,
  TOOL_TIMEOUT_MS,
} from './ai-access.model';
import { DATA_TOOLS, DataTool, Scope, TOOL_BY_NAME, usableTools } from './ai-data-tools';

/** Who is asking: the profile and the person whose data boundaries apply. */
export interface AccessSubject {
  profile: AiProfile;
  /** the signed-in user (mentor/parent: their own data; admin: themselves); null for WhatsApp customers */
  userId: string | null;
  role: Role | null;
  source: 'chat' | 'test' | 'whatsapp';
  requestId: string | null;
}

export interface ToolCallOutcome {
  tool: string;
  category: DataCategory | null;
  level: AccessLevel | null;
  allowed: boolean;
  reason: string | null;
  records: number;
  durationMs: number;
  /** JSON text handed to the model (only when allowed) */
  content: string;
}

export interface EffectiveProfile {
  settings: AiProfileSettings;
  global: AiGlobalSettings;
  levels: Record<DataCategory, AccessLevel>;
  configured: Record<DataCategory, AccessLevel>;
}

/** Which profile a signed-in role gets; a role can never pick another profile for itself. */
export const profileForRole = (role: Role) => (role === Role.ADMIN ? AiProfile.INTERNAL_ADMIN : role === Role.MENTOR ? AiProfile.MENTOR : AiProfile.PARENT);

const PROFILE_DEFAULTS: Record<AiProfile, Partial<AiProfileSettings>> = {
  internal_admin: { provider: 'anthropic', maxRecords: 30, maxToolCalls: 8, maxAnswerTokens: 1500 },
  // signed-in profiles carry personal data to an external AI provider: off until an administrator enables them
  mentor: { provider: 'deepseek', enabled: false, maxRecords: 20, maxToolCalls: 6, maxAnswerTokens: 1000 },
  parent: { provider: 'deepseek', enabled: false, maxRecords: 20, maxToolCalls: 5, maxAnswerTokens: 800, dailyRequestLimit: 50 },
  whatsapp: { provider: 'deepseek', maxRecords: 15, maxToolCalls: 4, maxAnswerTokens: 600 },
};

/** Argument names whose values are safe to log: ids, numbers, dates, enum words. Free text (query, program) never is. */
const LOGGABLE_KEYS = new Set(['limit', 'offset', 'days', 'months', 'month', 'from', 'to', 'groupId', 'studentId', 'status', 'lowStockOnly', 'number']);
const SAFE_VALUE =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d{4}-\d{2}(-\d{2})?|new|in_progress|done|trial|active|paused|left|draft|terminated|expired|contacted|contract|rejected)$/i;

/** Log form of tool arguments: no personal data, no model-chosen key names beyond the known ones. */
export function sanitizeArgs(input: unknown): Record<string, unknown> | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const out: Record<string, unknown> = {};
  let other = 0;
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (!LOGGABLE_KEYS.has(k)) {
      if (k === 'query' || k === 'program') out[k] = '[text]';
      else other++;
      continue;
    }
    out[k] = typeof v === 'number' || typeof v === 'boolean' ? v : typeof v === 'string' && SAFE_VALUE.test(v) ? v : '[text]';
  }
  if (other) out.otherArgs = other;
  return out;
}

/** Tool names that do not exist are logged in a neutral form: the model must not be able to forge internal markers. */
const logToolName = (name: string, known: boolean) =>
  known
    ? name
    : `unknown:${String(name)
        .replace(/[^a-z0-9_]/gi, '')
        .slice(0, 40)}`;

const CACHE_MAX = 200;
const CACHE_TTL_MS = 30_000;

/**
 * The single gate between an AI model and platform data.
 *
 * execute() is the only way a tool runs. On every call it re-reads (no restart needed, no stale cache):
 * global switches → profile enabled → data access enabled → tool allowed → effective level of the category
 * (setting ∧ hard ceiling) → input schema → ownership scope (mentor groups, parent children) → limit.
 * The query runs in a READ ONLY transaction with a statement timeout, under the SELECT-only role when the
 * database has it. Every decision, allowed or blocked, goes to ai_data_access_log without personal data.
 */
@Injectable()
export class AiDataAccessService {
  private readonly log = new Logger('AiDataAccess');
  private readerRole: boolean | null = null;
  private publicCache = new Map<string, { at: number; value: ToolCallOutcome }>();

  constructor(
    private readonly ds: DataSource,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  // ───────────── configuration ─────────────

  async global(): Promise<AiGlobalSettings> {
    const repo = this.ds.getRepository(AiGlobalSettings);
    const found = (await repo.find({ order: { createdAt: 'ASC' }, take: 1 }))[0];
    if (found) return found;
    await repo.insert(repo.create({}));
    return (await repo.find({ order: { createdAt: 'ASC' }, take: 1 }))[0];
  }

  async profileSettings(profile: AiProfile): Promise<AiProfileSettings> {
    const repo = this.ds.getRepository(AiProfileSettings);
    const found = await repo.findOne({ where: { profile } });
    if (found) return found;
    // re-read after insert: column defaults come from the database, not from the entity object
    await repo.insert(repo.create({ profile, ...PROFILE_DEFAULTS[profile] })).catch(() => undefined); // may exist concurrently
    return repo.findOneOrFail({ where: { profile } });
  }

  async effective(profile: AiProfile): Promise<EffectiveProfile> {
    const [settings, global, perms] = await Promise.all([
      this.profileSettings(profile),
      this.global(),
      this.ds.getRepository(AiDataPermission).find({ where: { profile } }),
    ]);
    const configured = { ...DEFAULTS[profile] };
    for (const p of perms) if (p.category in configured && Object.values(AccessLevel).includes(p.level)) configured[p.category] = p.level;
    const levels = Object.fromEntries(Object.values(DataCategory).map((c) => [c, minLevel(configured[c], CEILING[profile][c])])) as Record<
      DataCategory,
      AccessLevel
    >;
    return { settings, global, levels, configured };
  }

  /** Full view for the admin screen: every profile, its levels, ceilings, settings and the tool catalogue. */
  async overview() {
    const g = await this.global();
    const profiles = [];
    for (const p of Object.values(AiProfile)) {
      const e = await this.effective(p);
      profiles.push({
        profile: p,
        settings: this.viewSettings(e.settings),
        configured: e.configured,
        effective: e.levels,
        ceiling: CEILING[p],
        tools: usableTools(e.levels).map((t) => t.name),
      });
    }
    return {
      global: { aiEnabled: g.aiEnabled, dataAccessEnabled: g.dataAccessEnabled },
      profiles,
      tools: DATA_TOOLS.map((t) => ({ name: t.name, category: t.category, minLevel: t.minLevel, description: t.description })),
      readerRole: await this.hasReaderRole(),
    };
  }

  viewSettings(s: AiProfileSettings) {
    return {
      enabled: s.enabled,
      dataAccessEnabled: s.dataAccessEnabled,
      provider: s.provider,
      model: s.model,
      systemPrompt: s.systemPrompt,
      language: s.language,
      style: s.style,
      maxAnswerTokens: s.maxAnswerTokens,
      maxRecords: s.maxRecords,
      maxToolCalls: s.maxToolCalls,
      dailyRequestLimit: s.dailyRequestLimit,
      dailyBudgetUsd: Number(s.dailyBudgetUsd),
      allowedTools: s.allowedTools,
      updatedAt: s.updatedAt,
    };
  }

  async setPermissions(actor: Actor, profile: AiProfile, levels: Partial<Record<DataCategory, AccessLevel>>) {
    const entries = Object.entries(levels) as [DataCategory, AccessLevel][];
    // validate everything first: a request is applied entirely or not at all
    for (const [category, level] of entries)
      if (!Object.values(DataCategory).includes(category) || !Object.values(AccessLevel).includes(level))
        throw new BadRequestException('Неизвестная категория или уровень');
    const rejected = entries.filter(([category, level]) => !atLeast(CEILING[profile][category], level)).map(([c]) => c);
    if (rejected.length) throw new BadRequestException(`Выше допустимого для профиля (ограничение безопасности): ${rejected.join(', ')}`);
    await this.ds.transaction(async (m) => {
      for (const [category, level] of entries) await m.getRepository(AiDataPermission).upsert({ profile, category, level }, ['profile', 'category']);
    });
    await this.audit.log(actor, 'ai_access.permissions', 'ai_profile', null, { profile, levels });
    this.publicCache.clear();
    return (await this.overview()).profiles.find((p) => p.profile === profile);
  }

  async updateSettings(actor: Actor, profile: AiProfile, patch: Partial<Omit<AiProfileSettings, 'dailyBudgetUsd'>> & { dailyBudgetUsd?: number }) {
    // DTO instances carry every declared field; only the ones actually sent are a change
    patch = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as typeof patch;
    const s = await this.profileSettings(profile);
    if (patch.allowedTools) {
      const unknown = patch.allowedTools.filter((t) => !TOOL_BY_NAME.has(t));
      if (unknown.length) throw new BadRequestException(`Неизвестные инструменты: ${unknown.join(', ')}`);
    }
    if (profile === AiProfile.WHATSAPP && patch.provider && patch.provider !== 'deepseek')
      throw new BadRequestException('WhatsApp-ассистент работает только через DeepSeek');
    if (patch.model && /reasoner/i.test(patch.model)) throw new BadRequestException('Эта модель не поддерживает вызов инструментов — выберите deepseek-chat');
    Object.assign(s, { ...patch, dailyBudgetUsd: patch.dailyBudgetUsd !== undefined ? patch.dailyBudgetUsd.toFixed(2) : s.dailyBudgetUsd });
    s.maxRecords = Math.min(Math.max(s.maxRecords, 1), HARD_MAX_RECORDS);
    s.maxToolCalls = Math.min(Math.max(s.maxToolCalls, 0), HARD_MAX_TOOL_CALLS);
    await this.ds.getRepository(AiProfileSettings).save(s);
    // the prompt text itself is not audited (may be long); which fields changed is
    await this.audit.log(actor, 'ai_access.settings', 'ai_profile', s.id, { profile, changed: Object.keys(patch) });
    this.publicCache.clear();
    return this.viewSettings(s);
  }

  async updateGlobal(actor: Actor, patch: { aiEnabled?: boolean; dataAccessEnabled?: boolean }) {
    patch = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    const g = await this.global();
    Object.assign(g, patch);
    await this.ds.getRepository(AiGlobalSettings).save(g);
    await this.audit.log(actor, 'ai_access.global', 'ai_global', g.id, patch);
    this.publicCache.clear();
    return { aiEnabled: g.aiEnabled, dataAccessEnabled: g.dataAccessEnabled };
  }

  // ───────────── scope ─────────────

  /** Ownership boundaries of the subject. Mentor → assigned groups; parent → own children and their groups. */
  async scopeFor(subject: AccessSubject): Promise<Scope> {
    if (subject.profile === AiProfile.MENTOR) {
      if (!subject.userId) return { groupIds: [], studentIds: [], parentId: null, mentorId: null };
      const groupIds = await this.access.mentorGroupIds(subject.userId);
      return { groupIds, studentIds: await this.access.mentorStudentIds(subject.userId), parentId: null, mentorId: subject.userId };
    }
    if (subject.profile === AiProfile.PARENT) {
      if (!subject.userId) return { groupIds: [], studentIds: [], parentId: null, mentorId: null };
      const studentIds = await this.access.parentStudentIds(subject.userId);
      const groups: { group_id: string }[] = studentIds.length
        ? await this.ds.query(
            `SELECT DISTINCT group_id FROM group_enrollments WHERE student_id = ANY($1::uuid[]) AND end_date IS NULL AND deleted_at IS NULL`,
            [studentIds],
          )
        : [];
      return { groupIds: groups.map((g) => g.group_id), studentIds, parentId: subject.userId, mentorId: null };
    }
    // admin: unrestricted; WhatsApp: no person-level scope exists — its ceiling allows only public/aggregated data
    return { groupIds: null, studentIds: null, parentId: null, mentorId: null };
  }

  /** Tools the model is offered: allowed by the effective levels and by the profile's tool list. */
  offeredTools(e: EffectiveProfile): DataTool[] {
    if (!e.global.aiEnabled || !e.global.dataAccessEnabled || !e.settings.enabled || !e.settings.dataAccessEnabled) return [];
    return usableTools(e.levels).filter((t) => !e.settings.allowedTools || e.settings.allowedTools.includes(t.name));
  }

  // ───────────── the gate ─────────────

  async execute(subject: AccessSubject, toolName: string, rawInput: unknown): Promise<ToolCallOutcome> {
    const started = Date.now();
    const tool = TOOL_BY_NAME.get(toolName);
    const done = async (o: Omit<ToolCallOutcome, 'durationMs' | 'tool'>) => {
      const outcome: ToolCallOutcome = { ...o, tool: logToolName(toolName, !!tool), durationMs: Date.now() - started };
      await this.ds
        .getRepository(AiDataAccessLog)
        .insert({
          profile: subject.profile,
          userId: subject.userId,
          source: subject.source,
          tool: outcome.tool,
          category: o.category,
          level: o.level,
          records: o.records,
          allowed: o.allowed,
          reason: o.reason?.slice(0, 200) ?? null,
          durationMs: outcome.durationMs,
          args: sanitizeArgs(rawInput) as never,
          requestId: subject.requestId,
        })
        .catch((e) => this.log.warn(`access log failed: ${(e as Error).message}`));
      return outcome;
    };
    const deny = (reason: string, category: DataCategory | null = tool?.category ?? null, level: AccessLevel | null = null) =>
      done({
        category,
        level,
        allowed: false,
        reason,
        records: 0,
        content: JSON.stringify({ error: `Доступ запрещён: ${reason}. Не пытайся получить эти данные иначе и не придумывай их.` }),
      });

    // no such tool: includes every attempt to call something that would write («delete_student», «run_sql»…)
    if (!tool) return deny('инструмент не существует (ИИ доступно только чтение через заранее определённые инструменты)', null);
    const e = await this.effective(subject.profile);
    if (!e.global.aiEnabled) return deny('ИИ отключён глобально');
    if (!e.global.dataAccessEnabled) return deny('доступ ИИ к данным отключён глобально');
    if (!e.settings.enabled) return deny('профиль ИИ отключён');
    if (!e.settings.dataAccessEnabled) return deny('доступ к данным для профиля отключён');
    if (e.settings.allowedTools && !e.settings.allowedTools.includes(tool.name)) return deny('инструмент не разрешён для профиля');
    const level = e.levels[tool.category];
    if (!atLeast(level, tool.minLevel)) return deny(`категория «${tool.category}» недоступна на уровне ${level}`, tool.category, level);
    // signed-in profiles need a signed-in subject of the right role
    if (subject.profile === AiProfile.MENTOR && (subject.role !== Role.MENTOR || !subject.userId)) return deny('нужен вход преподавателя');
    if (subject.profile === AiProfile.PARENT && (subject.role !== Role.PARENT || !subject.userId)) return deny('нужен вход родителя');
    if (subject.profile === AiProfile.INTERNAL_ADMIN && subject.role !== Role.ADMIN) return deny('нужен вход администратора');

    const cleaned =
      rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)
        ? Object.fromEntries(Object.entries(rawInput as Record<string, unknown>).filter(([, v]) => v !== null))
        : {};
    const parsed = tool.input.safeParse(cleaned);
    if (!parsed.success)
      return deny(
        `неверные параметры${parsed.error.issues.some((i) => i.code === 'unrecognized_keys') ? ' (лишние поля)' : ''}: ${parsed.error.issues
          .map((i) => i.path.filter((x) => LOGGABLE_KEYS.has(String(x)) || x === 'query' || x === 'program').join('.') || i.code)
          .join(', ')
          .slice(0, 120)}`,
        tool.category,
        level,
      );
    const input = parsed.data as Record<string, unknown>;
    const limit = Math.min(Number(input.limit ?? e.settings.maxRecords), e.settings.maxRecords, HARD_MAX_RECORDS);
    const offset = Number(input.offset ?? 0);

    const scope = await this.scopeFor(subject);
    // ids the model passes must belong to the subject: no probing other families or groups
    if (scope.studentIds && typeof input.studentId === 'string' && !scope.studentIds.includes(input.studentId))
      return deny('ученик не относится к пользователю', tool.category, level);
    if (scope.groupIds && typeof input.groupId === 'string' && !scope.groupIds.includes(input.groupId))
      return deny('группа не относится к пользователю', tool.category, level);

    // public data of the WhatsApp profile is the same for everyone: a short cache is safe there
    const cacheKey = subject.profile === AiProfile.WHATSAPP ? `${tool.name}:${level}:${limit}:${JSON.stringify(input)}` : null;
    const hit = cacheKey ? this.publicCache.get(cacheKey) : undefined;
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return done({ ...hit.value, reason: 'cache' });
    if (hit && cacheKey) this.publicCache.delete(cacheKey);

    try {
      const result = await this.readOnly((m) => tool.run({ m, profile: subject.profile, level, scope, limit, offset }, input));
      let content = JSON.stringify({ category: tool.category, level, ...(result.note ? { note: result.note } : {}), data: result.data });
      if (content.length > MAX_TOOL_RESULT_CHARS) content = `${content.slice(0, MAX_TOOL_RESULT_CHARS)}… (обрезано: уточни запрос или используй limit/offset)`;
      const outcome = { category: tool.category, level, allowed: true, reason: null, records: result.records, content };
      if (cacheKey) {
        // bounded: the oldest entry goes first (Map keeps insertion order)
        if (this.publicCache.size >= CACHE_MAX) this.publicCache.delete(this.publicCache.keys().next().value as string);
        this.publicCache.set(cacheKey, { at: Date.now(), value: { ...outcome, tool: tool.name, durationMs: 0 } });
      }
      return done(outcome);
    } catch (err) {
      const timeout = /statement timeout|canceling statement/i.test((err as Error).message);
      this.log.warn(`${tool.name} failed: ${timeout ? 'timeout' : (err as Error).message}`);
      return done({
        category: tool.category,
        level,
        allowed: false,
        reason: timeout ? 'превышено время запроса' : 'ошибка чтения данных',
        records: 0,
        content: JSON.stringify({ error: 'Данные сейчас недоступны. Не придумывай ответ.' }),
      });
    }
  }

  /** READ ONLY transaction + statement timeout + SELECT-only role when available. Nothing a tool does can write. */
  async readOnly<T>(fn: (m: import('typeorm').EntityManager) => Promise<T>): Promise<T> {
    const qr = this.ds.createQueryRunner();
    await qr.connect();
    try {
      await qr.query('START TRANSACTION READ ONLY');
      await qr.query(`SET LOCAL statement_timeout = ${TOOL_TIMEOUT_MS}`);
      if (await this.hasReaderRole()) await qr.query('SET LOCAL ROLE s7_ai_reader');
      const r = await fn(qr.manager);
      await qr.query('COMMIT');
      return r;
    } catch (e) {
      await qr.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      await qr.release();
    }
  }

  async hasReaderRole() {
    if (this.readerRole === null) {
      const [r] = await this.ds
        .query(`SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 's7_ai_reader') AND pg_has_role(current_user, 's7_ai_reader', 'MEMBER') AS ok`)
        .catch(() => [{ ok: false }]);
      this.readerRole = !!r?.ok;
      if (!this.readerRole) this.log.warn('s7_ai_reader role not available: AI queries rely on READ ONLY transactions only');
    }
    return this.readerRole;
  }

  // ───────────── log ─────────────

  async logList(q: { profile?: AiProfile; allowed?: boolean; tool?: string; category?: string; source?: string; limit?: number; before?: string }) {
    const params: unknown[] = [];
    const cond: string[] = [`l.tool <> '__request__'`];
    if (q.profile) cond.push(`l.profile = $${params.push(q.profile)}`);
    if (q.allowed !== undefined) cond.push(`l.allowed = $${params.push(q.allowed)}`);
    if (q.tool) cond.push(`l.tool = $${params.push(q.tool)}`);
    if (q.category) cond.push(`l.category = $${params.push(q.category)}`);
    if (q.source) cond.push(`l.source = $${params.push(q.source)}`);
    if (q.before) cond.push(`l.created_at < $${params.push(q.before)}`);
    params.push(Math.min(Math.max(q.limit ?? 100, 1), 500));
    return this.ds.query(
      `SELECT l.id, l.created_at AS "createdAt", l.profile, l.source, l.tool, l.category, l.level, l.records, l.allowed, l.reason,
              l.duration_ms AS "durationMs", l.args, l.request_id AS "requestId", l.user_id AS "userId", u.full_name AS "userName", u.role AS "userRole"
         FROM ai_data_access_log l LEFT JOIN users u ON u.id = l.user_id
        WHERE ${cond.join(' AND ')} ORDER BY l.created_at DESC LIMIT $${params.length}`,
      params,
    );
  }

  /** Requests of one user today (chat request markers) — the per-user daily limit. */
  async requestsToday(userId: string | null, profile: AiProfile) {
    const [r] = await this.ds.query(
      `SELECT count(*)::int AS n FROM ai_data_access_log WHERE tool = '__request__' AND allowed AND source <> 'test' AND profile = $1 AND ($2::uuid IS NULL OR user_id = $2) AND created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Almaty') AT TIME ZONE 'Asia/Almaty'`,
      [profile, userId],
    );
    return Number(r?.n ?? 0);
  }

  /** A call refused before reaching the gate (over the per-request limit) is logged too. */
  async logDenied(subject: AccessSubject, toolName: string, reason: string) {
    await this.ds
      .getRepository(AiDataAccessLog)
      .insert({
        profile: subject.profile,
        userId: subject.userId,
        source: subject.source,
        tool: logToolName(toolName, TOOL_BY_NAME.has(toolName)),
        category: TOOL_BY_NAME.get(toolName)?.category ?? null,
        level: null,
        records: 0,
        allowed: false,
        reason: reason.slice(0, 200),
        durationMs: 0,
        args: null,
        requestId: subject.requestId,
      })
      .catch((e) => this.log.warn(`access log failed: ${(e as Error).message}`));
  }

  async markRequest(subject: AccessSubject, allowed: boolean, reason: string | null) {
    await this.ds.getRepository(AiDataAccessLog).insert({
      profile: subject.profile,
      userId: subject.userId,
      source: subject.source,
      tool: '__request__',
      category: null,
      level: null,
      records: 0,
      allowed,
      reason,
      durationMs: 0,
      args: null,
      requestId: subject.requestId,
    });
  }
}
