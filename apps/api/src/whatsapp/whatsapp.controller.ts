import { Body, Controller, Delete, Get, Headers, HttpCode, Logger, Post, Put, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { InjectRepository } from '@nestjs/typeorm';
import { IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { Request, Response } from 'express';
import { Repository } from 'typeorm';
import { Public, Roles } from '../common/decorators';
import { Role } from '../users/user.entity';
import { parseWebhook, validSignature } from './webhook-parser';
import { WhatsAppIntegrationService } from './whatsapp-integration.service';
import { WhatsAppQueueService } from './whatsapp-queue.service';
import { WhatsAppWebhookEvent } from './whatsapp.entity';

class IntegrationDto {
  @IsOptional() @IsString() @MinLength(8) @MaxLength(4096) accessToken?: string;
  @IsOptional() @IsString() @Matches(/^\d{5,30}$/, { message: 'Phone Number ID — только цифры' }) phoneNumberId?: string;
  @IsOptional() @IsString() @Matches(/^\d{5,30}$/, { message: 'WhatsApp Business Account ID — только цифры' }) businessAccountId?: string;
  @IsOptional() @IsString() @MinLength(8) @MaxLength(4096) appSecret?: string;
  @IsOptional() @IsString() @MinLength(8) @MaxLength(4096) verifyToken?: string;
  @IsOptional() @IsBoolean() enabled?: boolean;
}

@ApiTags('ai-admin')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('ai-admin/integrations/whatsapp')
export class WhatsAppController {
  constructor(private readonly integration: WhatsAppIntegrationService) {}

  @Get() config() {
    return this.integration.viewCurrent();
  }
  @Put() update(@Body() dto: IntegrationDto) {
    return this.integration.update(dto);
  }
  @Delete() disable() {
    return this.integration.disable();
  }
  /** Real GET to Meta, only when an administrator presses «Проверить». */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('test')
  test() {
    return this.integration.testConnection();
  }
  @Post('verify-token') verifyToken() {
    return this.integration.generateVerifyToken();
  }
}

/**
 * Public Meta callback. Order is fixed: verify signature → persist idempotently → enqueue → 200.
 * It never calls DeepSeek or the Meta sender; a slow model can never make Meta retry or time out.
 */
@ApiTags('whatsapp')
@Controller('whatsapp')
export class WhatsAppWebhookController {
  private readonly log = new Logger('WhatsAppWebhook');

  constructor(
    private readonly integration: WhatsAppIntegrationService,
    private readonly queue: WhatsAppQueueService,
    @InjectRepository(WhatsAppWebhookEvent) private readonly events: Repository<WhatsAppWebhookEvent>,
  ) {}

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('webhook')
  async verify(@Req() req: Request, @Res() res: Response) {
    const q = req.query as Record<string, string | undefined>;
    if (q['hub.mode'] !== 'subscribe' || !q['hub.verify_token'] || !(await this.integration.verifyToken(q['hub.verify_token']))) return res.sendStatus(403);
    const challenge = String(q['hub.challenge'] ?? '');
    // echo only Meta's numeric challenge: the endpoint is public and must not reflect arbitrary text
    if (!/^[0-9A-Za-z_-]{1,200}$/.test(challenge)) return res.sendStatus(400);
    return res.status(200).type('text/plain').send(challenge);
  }

  @Public()
  @Throttle({ default: { limit: 1200, ttl: 60_000 } })
  @Post('webhook')
  @HttpCode(200)
  async webhook(@Headers('x-hub-signature-256') signature: string | undefined, @Req() req: Request & { rawBody?: Buffer }, @Body() body: unknown) {
    // 401 makes Meta retry for up to 7 days: events are not lost while the App Secret is being fixed
    if (!validSignature(req.rawBody, signature, await this.integration.appSecret())) throw new UnauthorizedException('Invalid signature');
    const ourNumber = await this.integration.phoneNumberId();
    let stored = 0;
    let ignored = 0;
    for (const item of parseWebhook(body)) {
      if (ourNumber && item.phoneNumberId !== ourNumber) {
        ignored++;
        continue;
      }
      const r = await this.events
        .createQueryBuilder()
        .insert()
        .values({ eventKey: item.key, eventType: item.type, payload: item.payload as never, processedAt: null, processingError: null })
        .orIgnore()
        .returning(['id'])
        .execute();
      const id: string | undefined = r.raw[0]?.id;
      if (!id) continue; // replay of an event we already have
      stored++;
      await this.queue.add({ kind: 'event', eventId: id }, `evt:${id}`);
    }
    if (ignored) this.log.warn(`ignored ${ignored} webhook item(s) for another phone number id`);
    return { accepted: true, stored };
  }
}
