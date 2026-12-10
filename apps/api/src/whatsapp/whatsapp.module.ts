import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiAdminController } from '../ai-admin/ai-admin.controller';
import { AiAdminSettingsService } from '../ai-admin/ai-admin-settings.service';
import { DeepSeekClient } from '../ai-admin/deepseek.client';
import { ExternalAssistantService } from '../ai-admin/external-assistant.service';
import { KnowledgeService } from '../ai-admin/knowledge.service';
import { AiModule } from '../ai/ai.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { loadEnv } from '../config/env';
import { CloudApiClient } from './cloud-api.client';
import { ConversationsService } from './conversations.service';
import { WhatsAppIntegrationService } from './whatsapp-integration.service';
import { WhatsAppJobsService } from './whatsapp-jobs.service';
import { WhatsAppQueueService } from './whatsapp-queue.service';
import { WhatsAppController, WhatsAppWebhookController } from './whatsapp.controller';
import { WhatsAppIntegration, WhatsAppWebhookEvent } from './whatsapp.entity';
import { WhatsAppProcessor } from './whatsapp.processor';

/**
 * External WhatsApp channel + «ИИ-администратор». Separate from the internal staff chat.
 * The queue consumer runs in the API process when QUEUES_ENABLED (WHATSAPP_WORKER=false turns it off for an
 * API replica that should only accept webhooks).
 */
const worker = () => loadEnv().QUEUES_ENABLED && process.env.WHATSAPP_WORKER !== 'false';

@Module({
  imports: [TypeOrmModule.forFeature([WhatsAppIntegration, WhatsAppWebhookEvent]), AiModule, AnalyticsModule],
  controllers: [WhatsAppController, WhatsAppWebhookController, AiAdminController],
  providers: [
    WhatsAppIntegrationService,
    CloudApiClient,
    WhatsAppQueueService,
    WhatsAppJobsService,
    ConversationsService,
    AiAdminSettingsService,
    KnowledgeService,
    DeepSeekClient,
    ExternalAssistantService,
    ...(worker() ? [WhatsAppProcessor] : []),
  ],
  exports: [WhatsAppIntegrationService],
})
export class WhatsAppModule {}
