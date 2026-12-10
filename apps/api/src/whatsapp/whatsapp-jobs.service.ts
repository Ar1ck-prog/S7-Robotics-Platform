import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource, EntityManager, In, IsNull, LessThan, Not } from 'typeorm';
import { AiAdminSettingsService } from '../ai-admin/ai-admin-settings.service';
import { AssistantUnavailable, ExternalAssistantService, Turn } from '../ai-admin/external-assistant.service';
import { KnowledgeService } from '../ai-admin/knowledge.service';
import { AuditService } from '../audit/audit.service';
import { Lead, LeadStatus } from '../leads/lead.entity';
import { WhatsAppJob } from '../queue/queues';
import { CloudApiClient, explainMetaError, MetaApiError } from './cloud-api.client';
import { ConversationMode, MessageAuthor, MessageDirection, MessageStatus, WaConversation, WaMessage } from './conversation.entities';
import { parseInbound, parseStatus, phoneFromWaId } from './webhook-parser';
import { WhatsAppIntegrationService } from './whatsapp-integration.service';
import { WhatsAppQueueService } from './whatsapp-queue.service';
import { WhatsAppWebhookEvent } from './whatsapp.entity';

const WINDOW_MS = 24 * 60 * 60 * 1000;
const STATUS_RANK: Partial<Record<MessageStatus, number>> = {
  [MessageStatus.ACCEPTED]: 1,
  [MessageStatus.SENT]: 2,
  [MessageStatus.DELIVERED]: 3,
  [MessageStatus.READ]: 4,
};
const TEXTUAL = new Set(['text', 'interactive', 'button']);

/** Retry me later (BullMQ backoff). */
export class RetryLater extends Error {}

/** Serialises all work on one conversation; independent conversations run in parallel. Held until the transaction ends. */
async function lock(m: EntityManager, key: string) {
  await m.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`wa:${key}`]);
}

/**
 * Worker logic of the WhatsApp pipeline (called by WhatsAppProcessor, or by `drain()` in tests):
 *   event    → idempotent conversation/message/status update, then maybe an AI reply job
 *   ai-reply → DeepSeek decision → draft (APPROVAL) or queued (AUTO), lead in the CRM
 *   send     → re-check mode, global switches, integration and the 24-hour window → Meta → status
 * Every step is idempotent, so duplicate deliveries and re-enqueued jobs are harmless.
 */
@Injectable()
export class WhatsAppJobsService {
  private readonly log = new Logger('WhatsAppJobs');

  constructor(
    private readonly ds: DataSource,
    private readonly integration: WhatsAppIntegrationService,
    private readonly cloud: CloudApiClient,
    private readonly queue: WhatsAppQueueService,
    private readonly settings: AiAdminSettingsService,
    private readonly knowledge: KnowledgeService,
    private readonly assistant: ExternalAssistantService,
    private readonly audit: AuditService,
  ) {}

  async run(job: WhatsAppJob, lastAttempt: boolean) {
    if (job.kind === 'event') return this.handleEvent(job.eventId, lastAttempt);
    if (job.kind === 'ai-reply') return this.aiReply(job.conversationId, job.messageId, lastAttempt);
    return this.send(job.messageId, lastAttempt);
  }

  /** Tests and QUEUES_ENABLED=false: run buffered jobs until none are left (each once, no backoff). */
  async drain(max = 200) {
    for (let i = 0; i < max && this.queue.buffer.length; i++) {
      const job = this.queue.buffer.shift()!;
      try {
        await this.run(job, true);
      } catch (e) {
        if (!(e instanceof RetryLater)) throw e;
      }
    }
  }

  // ───────────────────────────── inbound ─────────────────────────────

  async handleEvent(eventId: string, lastAttempt: boolean) {
    const events = this.ds.getRepository(WhatsAppWebhookEvent);
    const event = await events.findOne({ where: { id: eventId } });
    if (!event || event.processedAt) return;
    await events.increment({ id: eventId }, 'attempts', 1);
    try {
      if (event.eventType === 'message') await this.applyMessage(event);
      else if (event.eventType === 'status') await this.applyStatus(event, lastAttempt);
      // processed: the payload (customer text) is no longer needed in the ledger — keep only the idempotency key
      await events.update(eventId, { processedAt: new Date(), processingError: null, payload: { redacted: true } });
    } catch (e) {
      await events.update(eventId, { processingError: (e as Error).message.slice(0, 300) });
      throw e;
    }
  }

  private async applyMessage(event: WhatsAppWebhookEvent) {
    const m = parseInbound(event.payload);
    if (!m) return;
    const settings = await this.settings.get();
    const result = await this.ds.transaction(async (tx) => {
      await lock(tx, m.from);
      const convs = tx.getRepository(WaConversation);
      let conv = await convs.findOne({ where: { waId: m.from } });
      if (!conv) conv = await convs.save(convs.create({ waId: m.from, phone: phoneFromWaId(m.from), profileName: m.profileName, mode: settings.defaultMode }));
      const inserted = await tx
        .createQueryBuilder()
        .insert()
        .into(WaMessage)
        .values({
          conversationId: conv.id,
          direction: MessageDirection.IN,
          author: MessageAuthor.CUSTOMER,
          wamid: m.wamid,
          type: m.type,
          body: m.body,
          media: m.media as never,
          status: MessageStatus.RECEIVED,
          sentAt: m.timestamp,
        })
        .orIgnore()
        .returning(['id'])
        .execute();
      const messageId: string | undefined = inserted.raw[0]?.id;
      if (!messageId) return null; // duplicate delivery of a message we already have
      // Meta timestamps have one-second precision: a message in the same second as the previous one is still the newest
      const newer = !conv.lastInboundAt || m.timestamp >= conv.lastInboundAt;
      await convs.update(conv.id, {
        profileName: m.profileName ?? conv.profileName,
        lastInboundAt: newer ? m.timestamp : conv.lastInboundAt,
        lastMessageAt: !conv.lastMessageAt || m.timestamp >= conv.lastMessageAt ? m.timestamp : conv.lastMessageAt,
        lastMessagePreview: newer ? (m.body ?? `[${m.type}]`).slice(0, 200) : conv.lastMessagePreview,
        unreadCount: () => 'unread_count + 1',
        archived: false,
      } as never);
      return { conv, messageId, newer };
    });
    if (!result) return;
    const { conv, messageId, newer } = result;
    // a switched-off integration cannot answer anyway: do not spend model calls (messages are still stored)
    if (!(await this.integration.runtime())?.enabled) return;
    // the AI answers only the newest text of a conversation that is not MANUAL, and only when globally on
    if (newer && TEXTUAL.has(m.type) && m.body && settings.aiEnabled && conv.mode !== ConversationMode.MANUAL) {
      // a short delay lets several quick messages arrive; the job answers the newest one only
      await this.queue.add({ kind: 'ai-reply', conversationId: conv.id, messageId }, `ai:${messageId}`, 3_000);
    } else if (newer && !TEXTUAL.has(m.type) && settings.aiEnabled && conv.mode !== ConversationMode.MANUAL) {
      await this.ds.getRepository(WaConversation).update(conv.id, { needsHuman: true, handoffReason: `Клиент прислал ${m.type}: ИИ не разбирает вложения` });
    }
  }

  private async applyStatus(event: WhatsAppWebhookEvent, lastAttempt: boolean) {
    const s = parseStatus(event.payload);
    if (!s) return;
    const msgs = this.ds.getRepository(WaMessage);
    const msg = await msgs.findOne({ where: { wamid: s.wamid } });
    if (!msg) {
      // the status can overtake our own write of the wamid; after the retries it is not ours (e.g. sent from the Meta app)
      if (!lastAttempt) throw new RetryLater(`status for unknown message`);
      return;
    }
    await this.ds.transaction(async (tx) => {
      await lock(tx, msg.conversationId);
      const cur = await tx.getRepository(WaMessage).findOneOrFail({ where: { id: msg.id } });
      if (s.status === 'failed') {
        if (cur.status === MessageStatus.DELIVERED || cur.status === MessageStatus.READ) return;
        await tx.getRepository(WaMessage).update(cur.id, {
          status: MessageStatus.FAILED,
          errorCode: s.errorCode ?? 'failed',
          errorMessage: explainMetaError(s.errorCode) ?? s.errorMessage ?? 'Meta: сообщение не доставлено',
        });
        return;
      }
      const next = s.status === 'sent' ? MessageStatus.SENT : s.status === 'delivered' ? MessageStatus.DELIVERED : MessageStatus.READ;
      // statuses arrive out of order: keep the furthest one, never step back
      if (cur.status === MessageStatus.FAILED || (STATUS_RANK[cur.status] ?? 0) >= (STATUS_RANK[next] ?? 0)) return;
      await tx.getRepository(WaMessage).update(cur.id, {
        status: next,
        ...(next === MessageStatus.DELIVERED || next === MessageStatus.READ ? { deliveredAt: cur.deliveredAt ?? s.timestamp } : {}),
        ...(next === MessageStatus.READ ? { readAt: s.timestamp } : {}),
      });
    });
  }

  // ───────────────────────────── AI reply ─────────────────────────────

  async aiReply(conversationId: string, triggerId: string, lastAttempt: boolean) {
    const settings = await this.settings.get();
    const convs = this.ds.getRepository(WaConversation);
    const msgs = this.ds.getRepository(WaMessage);
    const conv = await convs.findOne({ where: { id: conversationId } });
    // after a handoff the AI stays silent until an administrator marks the dialogue as resolved
    if (!conv || !settings.aiEnabled || conv.mode === ConversationMode.MANUAL || conv.needsHuman) return;
    if (!(await this.isLatestAndUnanswered(this.ds.manager, conv.id, triggerId))) return;

    const handoff = (reason: string) => convs.update(conv.id, { needsHuman: true, handoffReason: reason.slice(0, 200) });
    // the limit counts model calls (handoffs and blocked answers cost money too), marked on the customer message
    const [{ calls }] = await this.ds.query(
      `SELECT count(*)::int AS calls FROM wa_messages WHERE conversation_id = $1 AND (ai_meta->>'aiCalledAt')::timestamptz > now() - interval '1 hour'`,
      [conv.id],
    );
    if (calls >= settings.maxRepliesPerHour) return handoff('Лимит обращений к ИИ в час для этого диалога');
    if ((await this.assistant.spentToday()) >= Number(settings.dailyBudgetUsd)) return handoff('Дневной бюджет ИИ исчерпан');

    const history = await msgs.find({
      where: { conversationId: conv.id, status: Not(In([MessageStatus.DRAFT, MessageStatus.CANCELLED, MessageStatus.FAILED])) },
      order: { createdAt: 'DESC' },
      take: 12,
    });
    const turns: Turn[] = history
      .reverse()
      .filter((x) => x.body)
      .map((x) => ({ role: x.direction === MessageDirection.IN ? 'customer' : 'center', text: x.body! }));
    await msgs.update(triggerId, { aiMeta: { aiCalledAt: new Date().toISOString() } });
    let decision;
    try {
      decision = await this.assistant.decide(turns, await this.knowledge.publicFacts(settings.publishCatalog), {
        persona: settings.persona,
        model: settings.model,
        operation: 'whatsapp_reply',
      });
    } catch (e) {
      if (e instanceof AssistantUnavailable && e.retryable && !lastAttempt) throw new RetryLater(e.message);
      return handoff(e instanceof AssistantUnavailable ? `ИИ недоступен: ${e.message}` : 'ИИ недоступен');
    }

    const queued = await this.ds.transaction(async (tx) => {
      await lock(tx, conv.id);
      // re-read everything: the mode or the switches may have changed while DeepSeek was thinking
      const fresh = await tx.getRepository(WaConversation).findOneOrFail({ where: { id: conv.id } });
      const s = await this.settings.get();
      if (!s.aiEnabled || fresh.mode === ConversationMode.MANUAL) return null;
      if (!(await this.isLatestAndUnanswered(tx, conv.id, triggerId))) return null;
      // the lead is written only after the re-checks, and never from an answer the guard blocked
      let leadId: string | null = fresh.leadId;
      if (decision.intent === 'enroll' && s.createLeads && !decision.blocked.length) leadId = await this.upsertLead(tx, fresh, decision.lead);
      await tx.getRepository(WaConversation).update(conv.id, {
        language: decision.language,
        leadId,
        needsHuman: decision.handoff || fresh.needsHuman,
        handoffReason: decision.handoff ? decision.handoffReason : fresh.handoffReason,
      });
      if (!decision.reply) return null;
      const auto = AiAdminSettingsService.canAutoSend(s, fresh) && !decision.handoff;
      const draft = await tx.getRepository(WaMessage).save(
        tx.getRepository(WaMessage).create({
          conversationId: conv.id,
          direction: MessageDirection.OUT,
          author: MessageAuthor.AI,
          type: 'text',
          body: decision.reply,
          status: auto ? MessageStatus.QUEUED : MessageStatus.DRAFT,
          modeRevision: fresh.modeRevision,
          aiMeta: {
            usedFacts: decision.usedFacts,
            intent: decision.intent,
            handoff: decision.handoff,
            handoffReason: decision.handoffReason,
            blocked: decision.blocked,
            costUsd: decision.costUsd,
            replyTo: triggerId,
          },
        }),
      );
      return auto ? draft.id : null;
    });
    if (queued) await this.queue.add({ kind: 'send', messageId: queued }, `send:${queued}`);
  }

  /** true when `triggerId` is still the newest customer message and nobody (human or AI) answered after it. */
  private async isLatestAndUnanswered(m: EntityManager, conversationId: string, triggerId: string) {
    const [row] = await m.query(
      `SELECT (SELECT id FROM wa_messages WHERE conversation_id = $1 AND direction = 'in' AND deleted_at IS NULL ORDER BY sent_at DESC NULLS LAST, created_at DESC LIMIT 1) AS latest,
              (SELECT count(*) FROM wa_messages o WHERE o.conversation_id = $1 AND o.direction = 'out' AND o.deleted_at IS NULL AND o.status <> 'cancelled'
                  AND o.created_at > (SELECT created_at FROM wa_messages WHERE id = $2))::int AS answered`,
      [conversationId, triggerId],
    );
    return row?.latest === triggerId && Number(row.answered) === 0;
  }

  /** Lead in the existing CRM funnel; one open lead per phone (normalised from WhatsApp, never from the model). */
  private async upsertLead(
    m: EntityManager,
    conv: WaConversation,
    draft: { parentName: string | null; childName: string | null; childAge: number | null; interest: string | null } | null,
  ) {
    const repo = m.getRepository(Lead);
    // model output derived from customer text: plain single-line text only, short, marked as unverified
    const clean = (v: string | null | undefined, n: number) =>
      v
        ? v
            .replace(/[\p{C}<>]/gu, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, n) || null
        : null;
    const open = conv.leadId
      ? await repo.findOne({ where: { id: conv.leadId } })
      : await repo.findOne({
          where: { phone: conv.phone, status: Not(In([LeadStatus.REJECTED, LeadStatus.CONTRACT])), deletedAt: IsNull() },
          order: { createdAt: 'DESC' },
        });
    if (open) {
      const patch: Partial<Lead> = {};
      if (!open.childName && draft?.childName) patch.childName = clean(draft.childName, 160);
      if (!open.childAge && draft?.childAge) patch.childAge = draft.childAge;
      if (Object.keys(patch).length) await repo.update(open.id, patch);
      return open.id;
    }
    const lead = await repo.save(
      repo.create({
        name: clean(draft?.parentName, 160) || clean(conv.profileName, 160) || 'Клиент WhatsApp',
        phone: conv.phone.slice(0, 20),
        childName: clean(draft?.childName, 160),
        childAge: draft?.childAge ?? null,
        source: 'WhatsApp',
        status: LeadStatus.NEW,
        statusChangedAt: new Date(),
        responsibleId: null,
        comment: `Создано ИИ-администратором из WhatsApp (со слов клиента, не проверено)${draft?.interest ? `: ${clean(draft.interest, 300)}` : ''}`,
      }),
    );
    await this.audit.log(null, 'lead.create', 'lead', lead.id, { source: 'WhatsApp', by: 'ai-admin' }, m);
    return lead.id;
  }

  // ───────────────────────────── send ─────────────────────────────

  async send(messageId: string, lastAttempt: boolean) {
    // 1. claim under the conversation lock, re-checking every rule right before the call
    const claim = await this.ds.transaction(async (tx) => {
      const msg = await tx.getRepository(WaMessage).findOne({ where: { id: messageId } });
      if (!msg) return null;
      await lock(tx, msg.conversationId);
      const cur = await tx.getRepository(WaMessage).findOneOrFail({ where: { id: messageId } });
      if (cur.status !== MessageStatus.QUEUED) return null; // sent, cancelled, back to draft… — nothing to do
      const conv = await tx.getRepository(WaConversation).findOneOrFail({ where: { id: cur.conversationId } });
      const s = await this.settings.get();
      const fail = async (code: string, text?: string) => {
        await tx.getRepository(WaMessage).update(cur.id, { status: MessageStatus.FAILED, errorCode: code, errorMessage: text ?? explainMetaError(code) });
        return null;
      };
      if (cur.author === MessageAuthor.AI) {
        if (!s.aiEnabled || conv.mode === ConversationMode.MANUAL) {
          await tx
            .getRepository(WaMessage)
            .update(cur.id, { status: MessageStatus.CANCELLED, errorCode: 'cancelled', errorMessage: 'Отменено: ИИ выключен или диалог в ручном режиме' });
          return null;
        }
        // an unapproved AI message needs AUTO mode with both switches on, and the same mode revision it was written under
        if (!cur.approvedAt && (!AiAdminSettingsService.canAutoSend(s, conv) || cur.modeRevision !== conv.modeRevision)) {
          await tx.getRepository(WaMessage).update(cur.id, { status: MessageStatus.DRAFT });
          return null;
        }
      }
      const rt = await this.integration.runtime();
      if (!rt || !rt.enabled) return fail('integration_disabled');
      if (cur.type !== 'template' && (!conv.lastInboundAt || Date.now() - conv.lastInboundAt.getTime() > WINDOW_MS)) return fail('window_closed');
      // conditional claim: an administrator's reject/cancel that slipped in after our read wins
      const claimed = await tx
        .getRepository(WaMessage)
        .update({ id: cur.id, status: MessageStatus.QUEUED }, { status: MessageStatus.SENDING, attempts: cur.attempts + 1 });
      if (claimed.affected !== 1) return null;
      return { msg: cur, conv, rt };
    });
    if (!claim) return;
    const { msg, conv, rt } = claim;

    // 2. the call itself, outside any transaction
    try {
      const to = conv.phone;
      const r =
        msg.type === 'template' && msg.template
          ? await this.cloud.sendTemplate(rt.accessToken, rt.graphVersion, rt.phoneNumberId, to, msg.template)
          : await this.cloud.sendText(rt.accessToken, rt.graphVersion, rt.phoneNumberId, to, msg.body ?? '');
      await this.ds.transaction(async (tx) => {
        await lock(tx, conv.id);
        await tx
          .getRepository(WaMessage)
          .update(msg.id, { status: MessageStatus.ACCEPTED, wamid: r.wamid, sentAt: new Date(), errorCode: null, errorMessage: null });
        await tx
          .getRepository(WaConversation)
          .update(conv.id, { lastMessageAt: new Date(), lastMessagePreview: (msg.body ?? `[шаблон ${msg.template?.name}]`).slice(0, 200) });
      });
    } catch (e) {
      const err = e instanceof MetaApiError ? e : new MetaApiError('unknown', (e as Error).message, false);
      if (err.authProblem) await this.integration.recordError(`${err.code}: ${explainMetaError(err.code) ?? err.message}`);
      const retry = err.retryable && !lastAttempt;
      await this.ds.getRepository(WaMessage).update(msg.id, {
        status: retry ? MessageStatus.QUEUED : MessageStatus.FAILED,
        errorCode: err.code,
        errorMessage: (explainMetaError(err.code) ?? err.message).slice(0, 300),
      });
      if (retry) throw new RetryLater(`Meta ${err.code}`);
      this.log.warn(`message ${msg.id} failed: Meta ${err.code}`);
    }
  }

  // ───────────────────────────── recovery & retention ─────────────────────────────

  /** Outbox recovery: whatever PostgreSQL says is pending but Redis may have lost goes back to the queue. */
  @Cron(CronExpression.EVERY_MINUTE)
  async recover() {
    const old = new Date(Date.now() - 60_000);
    const events = await this.ds
      .getRepository(WhatsAppWebhookEvent)
      .find({ where: { processedAt: IsNull(), createdAt: LessThan(old) }, order: { createdAt: 'ASC' }, take: 200 });
    for (const e of events) {
      if (e.attempts >= 20) {
        // give up loudly: stays visible in diagnostics, payload removed
        await this.ds
          .getRepository(WhatsAppWebhookEvent)
          .update(e.id, { processedAt: new Date(), payload: { redacted: true }, processingError: (e.processingError ?? 'gave up').slice(0, 300) });
        continue;
      }
      await this.queue.add({ kind: 'event', eventId: e.id }, `evt:${e.id}:r${e.attempts}`);
    }
    const queued = await this.ds
      .getRepository(WaMessage)
      .find({ where: { status: MessageStatus.QUEUED, updatedAt: LessThan(new Date(Date.now() - 120_000)) }, take: 200 });
    for (const m of queued) await this.queue.add({ kind: 'send', messageId: m.id }, `send:${m.id}:r${m.attempts}`);
    // a crash between "sending" and Meta's answer: we cannot know whether it went out — never resend automatically
    await this.ds
      .getRepository(WaMessage)
      .update(
        { status: MessageStatus.SENDING, updatedAt: LessThan(new Date(Date.now() - 10 * 60_000)) },
        { status: MessageStatus.FAILED, errorCode: 'unknown_delivery', errorMessage: explainMetaError('unknown_delivery') },
      );
  }

  /** Retention: conversations older than the configured period are deleted with their messages. */
  @Cron('30 3 * * *', { timeZone: 'Asia/Almaty' })
  async retention() {
    const s = await this.settings.get();
    const cutoff = new Date(Date.now() - s.retentionDays * 86_400_000);
    const r = await this.ds.query(`DELETE FROM wa_conversations WHERE COALESCE(last_message_at, created_at) < $1`, [cutoff]);
    await this.ds.query(`DELETE FROM whatsapp_webhook_events WHERE processed_at IS NOT NULL AND processed_at < now() - interval '30 days'`);
    const n = Array.isArray(r) ? (r[1] ?? 0) : 0;
    if (n) await this.audit.log(null, 'ai_admin.retention', 'wa_conversation', null, { deleted: n, retentionDays: s.retentionDays });
  }
}
