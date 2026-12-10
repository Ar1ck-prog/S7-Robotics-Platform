import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { DeepSeekClient } from '../ai-admin/deepseek.client';
import { AiModule } from '../ai/ai.module';
import { AiAccessAdminController, AiChatController } from './ai-access.controller';
import { AiDataAccessService } from './ai-data-access.service';
import { AiDataChatService } from './ai-data-chat.service';

/** AI Data Access: profiles, permissions, the read-only tool gate and the chats built on it. */
@Module({
  imports: [AiModule, AccessModule],
  controllers: [AiAccessAdminController, AiChatController],
  providers: [AiDataAccessService, AiDataChatService, DeepSeekClient],
  exports: [AiDataAccessService, AiDataChatService, DeepSeekClient],
})
export class AiAccessModule {}
