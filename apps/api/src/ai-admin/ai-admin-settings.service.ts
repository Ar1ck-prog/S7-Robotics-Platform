import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { ConversationMode, MessageAuthor, MessageStatus, WaAiSettings, WaConversation, WaMessage } from '../whatsapp/conversation.entities';

export type SettingsPatch = Partial<
  Pick<
    WaAiSettings,
    'aiEnabled' | 'autoSendEnabled' | 'defaultMode' | 'model' | 'persona' | 'publishCatalog' | 'createLeads' | 'maxRepliesPerHour' | 'retentionDays'
  >
> & { dailyBudgetUsd?: number };

/** Behaviour of the external AI administrator: one row, created with safe defaults (AI off, auto-send off, APPROVAL). */
@Injectable()
export class AiAdminSettingsService {
  constructor(
    private readonly ds: DataSource,
    private readonly audit: AuditService,
  ) {}

  async get(): Promise<WaAiSettings> {
    const repo = this.ds.getRepository(WaAiSettings);
    const found = await repo.find({ order: { createdAt: 'ASC' }, take: 1 });
    if (found[0]) return found[0];
    // two concurrent first reads may both insert; the older row always wins in find() above
    return repo.save(repo.create({}));
  }

  view(s: WaAiSettings) {
    return {
      aiEnabled: s.aiEnabled,
      autoSendEnabled: s.autoSendEnabled,
      defaultMode: s.defaultMode,
      model: s.model,
      persona: s.persona,
      publishCatalog: s.publishCatalog,
      createLeads: s.createLeads,
      dailyBudgetUsd: Number(s.dailyBudgetUsd),
      maxRepliesPerHour: s.maxRepliesPerHour,
      retentionDays: s.retentionDays,
      updatedAt: s.updatedAt,
    };
  }

  async update(actor: Actor, patch: SettingsPatch) {
    patch = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as SettingsPatch;
    const s = await this.get();
    if (patch.model !== undefined && !/^[a-z0-9._-]{2,80}$/i.test(patch.model)) throw new BadRequestException('Некорректное имя модели');
    if (patch.persona !== undefined && patch.persona && patch.persona.length > 2000) throw new BadRequestException('Инструкции не длиннее 2000 символов');
    const before = this.view(s);
    Object.assign(s, { ...patch, dailyBudgetUsd: patch.dailyBudgetUsd !== undefined ? patch.dailyBudgetUsd.toFixed(2) : s.dailyBudgetUsd });
    await this.ds.getRepository(WaAiSettings).save(s);
    // switching the AI off cancels drafts it wrote that nobody sent yet
    if (before.aiEnabled && !s.aiEnabled) await this.cancelAiDrafts(null);
    // persona text may be long; audit records which fields changed, not their content
    await this.audit.log(actor, 'ai_admin.settings', 'wa_ai_settings', s.id, {
      changed: Object.keys(patch),
      aiEnabled: s.aiEnabled,
      autoSendEnabled: s.autoSendEnabled,
      defaultMode: s.defaultMode,
    });
    return this.view(s);
  }

  /** Cancels unsent AI messages (drafts and queued) of one conversation or of all; returns how many. */
  async cancelAiDrafts(conversationId: string | null, manager = this.ds.manager) {
    const where = { author: MessageAuthor.AI, status: In([MessageStatus.DRAFT, MessageStatus.QUEUED]), ...(conversationId ? { conversationId } : {}) };
    const r = await manager
      .getRepository(WaMessage)
      .update(where, { status: MessageStatus.CANCELLED, errorCode: 'cancelled', errorMessage: 'Отменено: ИИ выключен или диалог переведён в ручной режим' });
    return r.affected ?? 0;
  }

  /** Effective decision for an AI message right now (re-read immediately before every send). */
  static canAutoSend(s: WaAiSettings, c: WaConversation) {
    return s.aiEnabled && s.autoSendEnabled && c.mode === ConversationMode.AUTO;
  }
}
