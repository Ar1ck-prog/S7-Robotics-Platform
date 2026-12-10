import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { AiModule } from "../ai/ai.module";
import { WhatsAppController, WhatsAppWebhookController } from "./whatsapp.controller";
import { WhatsAppIntegration, WhatsAppWebhookEvent } from "./whatsapp.entity";
import { WhatsAppIntegrationService } from "./whatsapp-integration.service";

@Module({
  imports: [TypeOrmModule.forFeature([WhatsAppIntegration, WhatsAppWebhookEvent]), AiModule],
  controllers: [WhatsAppController, WhatsAppWebhookController],
  providers: [WhatsAppIntegrationService],
  exports: [WhatsAppIntegrationService],
})
export class WhatsAppModule {}
