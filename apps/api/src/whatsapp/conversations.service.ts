import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { AiAdminSettingsService } from '../ai-admin/ai-admin-settings.service';
import { AssistantUnavailable, ExternalAssistantService, Turn } from '../ai-admin/external-assistant.service';
import { KnowledgeService } from '../ai-admin/knowledge.service';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { LeadsService } from '../leads/leads.service';
import { CloudApiClient, explainMetaError, MetaApiError, MetaTemplate } from './cloud-api.client';
import { ConversationMode, MessageAuthor, MessageDirection, MessageStatus, WaConversation, WaMessage } from './conversation.entities';
import { WhatsAppIntegrationService } from './whatsapp-integration.service';
import { WhatsAppQueueService } from './whatsapp-queue.service';

const WINDOW_MS = 24 * 60 * 60 * 1000;
export type InboxFilter = 'all' | 'unread' | 'needs_human' | 'drafts' | 'archived';

async function lock(m: { query: (q: string, p: unknown[]) => Promise<unknown> }, key: string) {
  await m.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`wa:${key}`]);
}

/** Administrator operations on external WhatsApp dialogues (ADMIN only, enforced by the controller). */
@Injectable()
export class ConversationsService {
  private templateCache: { at: number; list: MetaTemplate[] } | null = null;

  constructor(
    private readonly ds: DataSource,
    private readonly queue: WhatsAppQueueService,
    private readonly settings: AiAdminSettingsService,
    private readonly integration: WhatsAppIntegrationService,
    private readonly cloud: CloudApiClient,
    private readonly knowledge: KnowledgeService,
    private readonly assistant: ExternalAssistantService,
    private readonly leads: LeadsService,
    private readonly audit: AuditService,
  ) {}

  private window(c: { lastInboundAt: Date | null }) {
    const expiresAt = c.lastInboundAt ? new Date(c.lastInboundAt.getTime() + WINDOW_MS) : null;
    return { windowOpen: !!expiresAt && expiresAt.getTime() > Date.now(), windowExpiresAt: expiresAt };
  }

  async list(q: { filter?: InboxFilter; q?: string; limit?: number }) {
    const params: unknown[] = [];
    const cond = ['c.deleted_at IS NULL'];
    const f = q.filter ?? 'all';
    cond.push(f === 'archived' ? 'c.archived' : 'NOT c.archived');
    if (f === 'unread') cond.push('c.unread_count > 0');
    if (f === 'needs_human') cond.push('c.needs_human');
    if (f === 'drafts') cond.push(`EXISTS (SELECT 1 FROM wa_messages d WHERE d.conversation_id = c.id AND d.status = 'draft' AND d.deleted_at IS NULL)`);
    if (q.q?.trim()) {
      params.push(`%${q.q.trim().replace(/[%_\\]/g, (x) => `\\${x}`)}%`);
      cond.push(
        `(c.profile_name ILIKE $${params.length} OR c.phone LIKE $${params.length} OR l.name ILIKE $${params.length} OR l.child_name ILIKE $${params.length})`,
      );
    }
    params.push(Math.min(Math.max(q.limit ?? 100, 1), 200));
    const rows: Record<string, any>[] = await this.ds.query(
      `SELECT c.id, c.phone, c.profile_name AS "profileName", c.mode, c.needs_human AS "needsHuman", c.handoff_reason AS "handoffReason",
              c.unread_count AS "unreadCount", c.last_message_at AS "lastMessageAt", c.last_message_preview AS "lastMessagePreview",
              c.last_inbound_at AS "lastInboundAt", c.archived, c.language, c.lead_id AS "leadId", l.name AS "leadName", l.status AS "leadStatus",
              (SELECT count(*) FROM wa_messages d WHERE d.conversation_id = c.id AND d.status = 'draft' AND d.deleted_at IS NULL)::int AS drafts,
              (SELECT count(*) FROM wa_messages x WHERE x.conversation_id = c.id AND x.status = 'failed' AND x.deleted_at IS NULL AND x.created_at > now() - interval '2 days')::int AS "recentFailures"
         FROM wa_conversations c LEFT JOIN leads l ON l.id = c.lead_id AND l.deleted_at IS NULL
        WHERE ${cond.join(' AND ')}
        ORDER BY c.needs_human DESC, c.last_message_at DESC NULLS LAST LIMIT $${params.length}`,
      params,
    );
    return rows.map((r) => ({ ...r, ...this.window({ lastInboundAt: r.lastInboundAt ? new Date(r.lastInboundAt) : null }) }));
  }

  private async conv(id: string) {
    const c = await this.ds.getRepository(WaConversation).findOne({ where: { id } });
    if (!c) throw new NotFoundException('Диалог не найден');
    return c;
  }

  async get(id: string) {
    const c = await this.conv(id);
    const messages = await this.ds.getRepository(WaMessage).find({ where: { conversationId: id }, order: { createdAt: 'DESC' }, take: 300 });
    const lead = c.leadId
      ? ((
          await this.ds.query(
            `SELECT id, name, child_name AS "childName", child_age AS "childAge", status, source FROM leads WHERE id = $1 AND deleted_at IS NULL`,
            [c.leadId],
          )
        )[0] ?? null)
      : null;
    return {
      ...c,
      ...this.window(c),
      lead,
      messages: messages.reverse().map((m) => ({
        id: m.id,
        direction: m.direction,
        author: m.author,
        type: m.type,
        body: m.body,
        media: m.media,
        template: m.template,
        status: m.status,
        errorCode: m.errorCode,
        errorMessage: m.errorMessage,
        createdAt: m.createdAt,
        sentAt: m.sentAt,
        deliveredAt: m.deliveredAt,
        readAt: m.readAt,
        approvedAt: m.approvedAt,
        aiMeta: m.aiMeta,
      })),
    };
  }

  /** Mode change bumps the revision; MANUAL cancels every unsent AI message of the dialogue at once. */
  async setMode(actor: Actor, id: string, mode: ConversationMode) {
    const cancelled = await this.ds.transaction(async (tx) => {
      await lock(tx, id);
      const c = await tx.getRepository(WaConversation).findOne({ where: { id } });
      if (!c) throw new NotFoundException('Диалог не найден');
      await tx.getRepository(WaConversation).update(id, { mode, modeRevision: c.modeRevision + 1 });
      return mode === ConversationMode.MANUAL ? this.settings.cancelAiDrafts(id, tx) : 0;
    });
    await this.audit.log(actor, 'ai_admin.conversation.mode', 'wa_conversation', id, { mode, cancelled });
    return { ...(await this.get(id)), cancelled };
  }

  async update(actor: Actor, id: string, patch: { archived?: boolean; needsHuman?: boolean }) {
    await this.conv(id);
    const p: Partial<WaConversation> = {};
    if (patch.archived !== undefined) p.archived = patch.archived;
    if (patch.needsHuman === false) Object.assign(p, { needsHuman: false, handoffReason: null });
    if (patch.needsHuman === true) p.needsHuman = true;
    await this.ds.getRepository(WaConversation).update(id, p);
    await this.audit.log(actor, 'ai_admin.conversation.update', 'wa_conversation', id, patch);
    return this.get(id);
  }

  /** Clears the unread counter; also sends Meta "read" for the last customer message when the integration is on. */
  async markRead(id: string) {
    const c = await this.conv(id);
    await this.ds.getRepository(WaConversation).update(id, { unreadCount: 0 });
    const last = await this.ds
      .getRepository(WaMessage)
      .findOne({ where: { conversationId: id, direction: MessageDirection.IN }, order: { createdAt: 'DESC' } });
    const rt = await this.integration.runtime().catch(() => null);
    let metaRead = false;
    if (rt?.enabled && last?.wamid && c.lastInboundAt && Date.now() - c.lastInboundAt.getTime() < 30 * 86_400_000) {
      metaRead = await this.cloud.markRead(rt.accessToken, rt.graphVersion, rt.phoneNumberId, last.wamid).then(
        () => true,
        () => false,
      );
    }
    return { ok: true, metaRead };
  }

  private async requireSending() {
    const rt = await this.integration.runtime();
    if (!rt?.enabled) throw new BadRequestException('WhatsApp не подключён или выключен — включите интеграцию, чтобы отправлять сообщения');
  }

  /** A person writes: the message is queued for the sender; open AI drafts of this dialogue are cancelled. */
  async sendManual(actor: Actor, id: string, body: string) {
    const text = body.trim();
    if (!text) throw new BadRequestException('Пустое сообщение');
    await this.requireSending();
    const msg = await this.ds.transaction(async (tx) => {
      await lock(tx, id);
      const c = await tx.getRepository(WaConversation).findOne({ where: { id } });
      if (!c) throw new NotFoundException('Диалог не найден');
      if (!this.window(c).windowOpen) throw new ConflictException(explainMetaError('window_closed'));
      await this.settings.cancelAiDrafts(id, tx);
      await tx.getRepository(WaConversation).update(id, { needsHuman: false, handoffReason: null, unreadCount: 0 });
      return tx.getRepository(WaMessage).save(
        tx.getRepository(WaMessage).create({
          conversationId: id,
          direction: MessageDirection.OUT,
          author: MessageAuthor.ADMIN,
          authorUserId: actor.id,
          type: 'text',
          body: text,
          status: MessageStatus.QUEUED,
        }),
      );
    });
    await this.queue.add({ kind: 'send', messageId: msg.id }, `send:${msg.id}`);
    await this.audit.log(actor, 'ai_admin.message.send', 'wa_message', msg.id, { conversationId: id });
    return { id: msg.id, status: msg.status };
  }

  async sendTemplate(actor: Actor, id: string, t: { name: string; language: string; params: string[] }) {
    await this.requireSending();
    const templates = await this.templates();
    const tpl = templates.find((x) => x.name === t.name && x.language === t.language);
    if (!tpl || tpl.status !== 'APPROVED') throw new BadRequestException('Шаблон не найден среди одобренных в Meta');
    if (tpl.bodyParams !== t.params.length) throw new BadRequestException(`Шаблон ожидает параметров: ${tpl.bodyParams}`);
    await this.conv(id);
    const body = (tpl.bodyText ?? `[шаблон ${tpl.name}]`).replace(/\{\{\s*(\d+)\s*\}\}/g, (_, n) => t.params[Number(n) - 1] ?? '');
    const msg = await this.ds.getRepository(WaMessage).save(
      this.ds.getRepository(WaMessage).create({
        conversationId: id,
        direction: MessageDirection.OUT,
        author: MessageAuthor.ADMIN,
        authorUserId: actor.id,
        type: 'template',
        template: t,
        body,
        status: MessageStatus.QUEUED,
      }),
    );
    await this.queue.add({ kind: 'send', messageId: msg.id }, `send:${msg.id}`);
    await this.audit.log(actor, 'ai_admin.message.template', 'wa_message', msg.id, { conversationId: id, template: t.name });
    return { id: msg.id, status: msg.status };
  }

  /** Approves (optionally edits) an AI draft: it becomes an administrator decision and goes to the sender. */
  async approve(actor: Actor, messageId: string, body?: string) {
    await this.requireSending();
    const msg = await this.ds.transaction(async (tx) => {
      const m = await tx.getRepository(WaMessage).findOne({ where: { id: messageId } });
      if (!m) throw new NotFoundException('Сообщение не найдено');
      await lock(tx, m.conversationId);
      const cur = await tx.getRepository(WaMessage).findOneOrFail({ where: { id: messageId } });
      if (cur.author !== MessageAuthor.AI || cur.status !== MessageStatus.DRAFT) throw new ConflictException('Черновик уже обработан');
      const c = await tx.getRepository(WaConversation).findOneOrFail({ where: { id: cur.conversationId } });
      if (!this.window(c).windowOpen) throw new ConflictException(explainMetaError('window_closed'));
      const text = (body ?? cur.body ?? '').trim();
      if (!text) throw new BadRequestException('Пустое сообщение');
      await tx.getRepository(WaMessage).update(cur.id, {
        body: text.slice(0, 4096),
        status: MessageStatus.QUEUED,
        approvedById: actor.id,
        approvedAt: new Date(),
        aiMeta: { ...(cur.aiMeta ?? {}), edited: body !== undefined && body.trim() !== cur.body },
      });
      await tx.getRepository(WaConversation).update(c.id, { needsHuman: false, handoffReason: null, unreadCount: 0 });
      return cur;
    });
    await this.queue.add({ kind: 'send', messageId: msg.id }, `send:${msg.id}`);
    await this.audit.log(actor, 'ai_admin.draft.approve', 'wa_message', msg.id, { conversationId: msg.conversationId });
    return { id: msg.id, status: MessageStatus.QUEUED };
  }

  async reject(actor: Actor, messageId: string) {
    const r = await this.ds
      .getRepository(WaMessage)
      .update(
        { id: messageId, author: MessageAuthor.AI, status: In([MessageStatus.DRAFT, MessageStatus.QUEUED]) },
        { status: MessageStatus.CANCELLED, errorCode: 'rejected', errorMessage: 'Отклонено администратором' },
      );
    if (!r.affected) throw new ConflictException('Черновик уже обработан');
    await this.audit.log(actor, 'ai_admin.draft.reject', 'wa_message', messageId);
    return { ok: true };
  }

  /** Failed message → queue again (not for a closed 24-hour window or an unknown delivery: those need a decision). */
  async retry(actor: Actor, messageId: string) {
    await this.requireSending();
    const m = await this.ds.getRepository(WaMessage).findOne({ where: { id: messageId } });
    if (!m || m.status !== MessageStatus.FAILED || m.direction !== MessageDirection.OUT)
      throw new ConflictException('Повторить можно только неотправленное сообщение');
    if (m.errorCode === 'window_closed' || m.errorCode === '131047') throw new ConflictException(explainMetaError('window_closed'));
    // the customer may already have it: a blind retry could send it twice — write a new message instead
    if (m.errorCode === 'unknown_delivery') throw new ConflictException(explainMetaError('unknown_delivery'));
    if (m.author === MessageAuthor.AI && !m.approvedAt) throw new ConflictException('Черновик ИИ сначала нужно одобрить');
    await this.ds.getRepository(WaMessage).update(m.id, { status: MessageStatus.QUEUED, errorCode: null, errorMessage: null });
    await this.queue.add({ kind: 'send', messageId: m.id }, `send:${m.id}:retry${m.attempts}`);
    await this.audit.log(actor, 'ai_admin.message.retry', 'wa_message', m.id);
    return { ok: true };
  }

  /** Lead in the existing CRM, by the administrator; phone always from WhatsApp. One open lead per dialogue. */
  async createLead(actor: Actor, id: string, dto: { name: string; childName?: string | null; childAge?: number | null; comment?: string | null }) {
    const c = await this.conv(id);
    if (c.leadId) {
      const [open] = await this.ds.query(`SELECT id FROM leads WHERE id = $1 AND deleted_at IS NULL`, [c.leadId]);
      if (open) throw new ConflictException('У диалога уже есть заявка');
    }
    const lead = await this.leads.create(actor, {
      name: dto.name,
      phone: c.phone,
      childName: dto.childName ?? null,
      childAge: dto.childAge ?? null,
      comment: dto.comment ?? null,
      source: 'WhatsApp',
    });
    await this.ds.getRepository(WaConversation).update(id, { leadId: lead.id });
    return lead;
  }

  /** Right to erasure: the dialogue and all its messages are deleted for good (the CRM lead stays — delete it in «Заявки»). */
  async erase(actor: Actor, id: string) {
    await this.conv(id);
    await this.ds.query(`DELETE FROM wa_conversations WHERE id = $1`, [id]);
    await this.audit.log(actor, 'ai_admin.conversation.erase', 'wa_conversation', id);
    return { ok: true };
  }

  async templates(refresh = false): Promise<MetaTemplate[]> {
    if (!refresh && this.templateCache && Date.now() - this.templateCache.at < 5 * 60_000) return this.templateCache.list;
    const rt = await this.integration.runtime();
    if (!rt) throw new BadRequestException('WhatsApp не настроен');
    if (!rt.businessAccountId) throw new BadRequestException('Укажите WhatsApp Business Account ID в «Интеграции», чтобы загрузить шаблоны');
    try {
      const list = await this.cloud.templates(rt.accessToken, rt.graphVersion, rt.businessAccountId);
      this.templateCache = { at: Date.now(), list };
      return list;
    } catch (e) {
      const err = e instanceof MetaApiError ? e : new MetaApiError('network', 'Нет связи с Meta API', true);
      throw new BadRequestException(`Meta API: ${explainMetaError(err.code) ?? err.message}`);
    }
  }

  // ───────────── overview, analytics, test chat ─────────────

  async overview() {
    const s = await this.settings.get();
    const [row] = await this.ds.query(`
      SELECT (SELECT count(*) FROM wa_conversations WHERE NOT archived AND deleted_at IS NULL)::int AS conversations,
             (SELECT count(*) FROM wa_conversations WHERE unread_count > 0 AND NOT archived AND deleted_at IS NULL)::int AS unread,
             (SELECT count(*) FROM wa_conversations WHERE needs_human AND NOT archived AND deleted_at IS NULL)::int AS "needsHuman",
             (SELECT count(*) FROM wa_messages WHERE status = 'draft' AND deleted_at IS NULL)::int AS drafts,
             (SELECT count(*) FROM wa_messages WHERE status = 'failed' AND created_at > now() - interval '1 day')::int AS "failedToday",
             (SELECT count(*) FROM wa_conversations WHERE last_inbound_at > now() - interval '24 hours' AND deleted_at IS NULL)::int AS "openWindows",
             (SELECT count(*) FROM whatsapp_webhook_events WHERE processed_at IS NULL)::int AS "pendingEvents",
             (SELECT count(*) FROM whatsapp_webhook_events WHERE attempts >= 20 AND processing_error IS NOT NULL AND processed_at > now() - interval '7 days')::int AS "lostEvents",
             (SELECT count(*) FROM leads WHERE source = 'WhatsApp' AND created_at > now() - interval '7 days' AND deleted_at IS NULL)::int AS "leadsWeek"`);
    const integration = await this.integration.viewCurrent();
    const deepseek = (
      await this.ds.query(
        `SELECT enabled, secret_ciphertext IS NOT NULL AS "hasKey", last_error AS "lastError", last_checked_at AS "lastCheckedAt" FROM ai_provider_configs WHERE provider = 'deepseek' AND deleted_at IS NULL`,
      )
    )[0] ?? { enabled: false, hasKey: false, lastError: null, lastCheckedAt: null };
    return {
      ...row,
      spentTodayUsd: Number((await this.assistant.spentToday()).toFixed(4)),
      dailyBudgetUsd: Number(s.dailyBudgetUsd),
      aiEnabled: s.aiEnabled,
      autoSendEnabled: s.autoSendEnabled,
      defaultMode: s.defaultMode,
      whatsapp: {
        configured: integration.configured,
        enabled: integration.enabled,
        lastError: integration.lastError,
        lastCheckedAt: integration.lastCheckedAt,
      },
      deepseek,
      queue: await this.queue.counts(),
    };
  }

  async analytics(days: number) {
    const d = Math.min(Math.max(Math.round(days) || 30, 1), 365);
    const [totals] = await this.ds.query(
      `SELECT count(*) FILTER (WHERE direction = 'in')::int AS inbound,
              count(*) FILTER (WHERE direction = 'out' AND status IN ('accepted','sent','delivered','read'))::int AS outbound,
              count(*) FILTER (WHERE author = 'ai')::int AS "aiDrafts",
              count(*) FILTER (WHERE author = 'ai' AND approved_at IS NOT NULL AND status IN ('accepted','sent','delivered','read'))::int AS "aiApproved",
              count(*) FILTER (WHERE author = 'ai' AND approved_at IS NULL AND status IN ('accepted','sent','delivered','read'))::int AS "aiAuto",
              count(*) FILTER (WHERE author = 'ai' AND (ai_meta->>'edited')::boolean)::int AS "aiEdited",
              count(*) FILTER (WHERE author = 'ai' AND status = 'cancelled')::int AS "aiRejected",
              count(*) FILTER (WHERE direction = 'out' AND status = 'failed')::int AS failed,
              count(*) FILTER (WHERE status IN ('delivered','read'))::int AS delivered,
              count(*) FILTER (WHERE status = 'read')::int AS "read"
         FROM wa_messages WHERE created_at > now() - make_interval(days => $1) AND deleted_at IS NULL`,
      [d],
    );
    const [conv] = await this.ds.query(
      `SELECT count(*)::int AS conversations, count(*) FILTER (WHERE needs_human)::int AS handoffs, count(lead_id)::int AS "withLead"
         FROM wa_conversations WHERE created_at > now() - make_interval(days => $1) AND deleted_at IS NULL`,
      [d],
    );
    // first human-or-AI answer after a customer message, minutes (median), from sent messages only
    const [resp] = await this.ds.query(
      `SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY mins) AS median FROM (
         SELECT EXTRACT(EPOCH FROM (min(o.sent_at) - i.sent_at)) / 60 AS mins
           FROM wa_messages i JOIN wa_messages o ON o.conversation_id = i.conversation_id AND o.direction = 'out' AND o.sent_at > i.sent_at
          WHERE i.direction = 'in' AND i.created_at > now() - make_interval(days => $1)
          GROUP BY i.id) x`,
      [d],
    );
    const daily = await this.ds.query(
      `SELECT to_char(date_trunc('day', created_at AT TIME ZONE 'Asia/Almaty'), 'YYYY-MM-DD') AS day,
              count(*) FILTER (WHERE direction = 'in')::int AS inbound,
              count(*) FILTER (WHERE direction = 'out' AND status IN ('accepted','sent','delivered','read'))::int AS outbound
         FROM wa_messages WHERE created_at > now() - make_interval(days => $1) AND deleted_at IS NULL GROUP BY 1 ORDER BY 1`,
      [d],
    );
    const [cost] = await this.ds.query(
      `SELECT COALESCE(sum(estimated_cost_usd), 0)::float AS usd, count(*)::int AS calls, count(*) FILTER (WHERE NOT succeeded)::int AS errors
         FROM ai_usage WHERE operation LIKE 'whatsapp_%' AND created_at > now() - make_interval(days => $1)`,
      [d],
    );
    const leads = await this.ds.query(
      `SELECT status, count(*)::int AS n FROM leads WHERE source = 'WhatsApp' AND created_at > now() - make_interval(days => $1) AND deleted_at IS NULL GROUP BY status`,
      [d],
    );
    return { days: d, ...totals, ...conv, medianFirstResponseMin: resp?.median != null ? Number(Number(resp.median).toFixed(1)) : null, daily, cost, leads };
  }

  /**
   * Sandbox: the same assistant and knowledge base, but nothing is stored, nothing is sent, no lead is created.
   * It does spend DeepSeek tokens (counted as whatsapp_test).
   */
  async testChat(messages: Turn[], mode: ConversationMode) {
    const s = await this.settings.get();
    try {
      const facts = await this.knowledge.publicFacts(s.publishCatalog);
      const d = await this.assistant.decide(messages, facts, { persona: s.persona, model: s.model, operation: 'whatsapp_test' });
      const wouldAutoSend = s.aiEnabled && s.autoSendEnabled && mode === ConversationMode.AUTO && !d.handoff && !!d.reply;
      return {
        ...d,
        facts: facts.filter((f) => d.usedFacts.includes(f.ref)).map((f) => ({ ref: f.ref, title: f.title })),
        outcome: mode === ConversationMode.MANUAL ? 'manual' : !d.reply ? 'handoff' : wouldAutoSend ? 'would_send' : 'draft',
        sandbox: true,
      };
    } catch (e) {
      if (e instanceof AssistantUnavailable) throw new BadRequestException(e.message);
      throw e;
    }
  }
}
