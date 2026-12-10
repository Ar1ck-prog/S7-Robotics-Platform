import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Post, Put, Req, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";
import { Request, Response } from "express";
import { createHmac, timingSafeEqual } from "crypto";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { Public, Roles } from "../common/decorators";
import { Role } from "../users/user.entity";
import { WhatsAppIntegrationService } from "./whatsapp-integration.service";
import { WhatsAppWebhookEvent } from "./whatsapp.entity";

class IntegrationDto {
  @IsOptional() @IsString() @MinLength(8) @MaxLength(4096) accessToken?: string;
  @IsOptional() @IsString() @Matches(/^\\d+$/) @MaxLength(120) phoneNumberId?: string;
  @IsOptional() @IsString() @Matches(/^\\d+$/) @MaxLength(120) businessAccountId?: string;
  @IsOptional() @IsString() @MinLength(8) @MaxLength(4096) appSecret?: string;
  @IsOptional() @IsString() @MinLength(8) @MaxLength(4096) verifyToken?: string;
  @IsOptional() @IsBoolean() enabled?: boolean;
}

@ApiTags("ai-admin")
@Controller("ai-admin/integrations/whatsapp")
export class WhatsAppController {
  constructor(private readonly integration: WhatsAppIntegrationService, @InjectRepository(WhatsAppWebhookEvent) private readonly events: Repository<WhatsAppWebhookEvent>) {}

  @Get() @ApiBearerAuth() @Roles(Role.ADMIN)
  config() { return this.integration.viewCurrent(); }
  @Put() @ApiBearerAuth() @Roles(Role.ADMIN)
  update(@Body() dto: IntegrationDto) { return this.integration.update(dto); }
  @Delete() @ApiBearerAuth() @Roles(Role.ADMIN)
  disable() { return this.integration.disable(); }
  @Post("test") @ApiBearerAuth() @Roles(Role.ADMIN)
  test() { return this.integration.testConnection(); }
  @Post("verify-token") @ApiBearerAuth() @Roles(Role.ADMIN)
  verifyToken() { return this.integration.generateVerifyToken(); }

  private eventKeys(body: Record<string, any>) {
    const result: Array<{ key: string; type: string; payload: Record<string, unknown> }> = [];
    for (const entry of Array.isArray(body.entry) ? body.entry : []) for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      const value = change?.value ?? {}; const metadata = value.metadata?.phone_number_id ?? entry.id ?? "unknown";
      for (const m of Array.isArray(value.messages) ? value.messages : []) if (m?.id) result.push({ key: `message:${metadata}:${m.id}`, type: "message", payload: { metadata, message: m, contacts: value.contacts ?? [] } });
      for (const s of Array.isArray(value.statuses) ? value.statuses : []) if (s?.id) result.push({ key: `status:${metadata}:${s.id}:${s.status ?? "unknown"}`, type: "status", payload: { metadata, status: s } });
    }
    return result;
  }
}


/** Public Meta callback, intentionally separate from administrator routes. */
@Controller("whatsapp")
export class WhatsAppWebhookController {
  constructor(private readonly integration: WhatsAppIntegrationService, @InjectRepository(WhatsAppWebhookEvent) private readonly events: Repository<WhatsAppWebhookEvent>) {}

  @Public() @Get("webhook")
  async verify(@Req() req: Request, @Res() res: Response) {
    const q = req.query as Record<string, string | undefined>;
    if (q["hub.mode"] !== "subscribe" || !q["hub.verify_token"] || !(await this.integration.verifyToken(q["hub.verify_token"]))) return res.sendStatus(403);
    return res.status(200).type("text/plain").send(q["hub.challenge"] ?? "");
  }

  @Public() @Post("webhook") @HttpCode(200)
  async webhook(@Headers("x-hub-signature-256") signature: string | undefined, @Req() req: Request, @Body() body: Record<string, unknown>) {
    const secret = await this.integration.appSecret();
    const raw = (req as Request & { rawBody?: Buffer }).rawBody;
    if (!secret || !raw || !signature?.startsWith("sha256=")) return { accepted: false };
    const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`);
    const received = Buffer.from(signature);
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) return { accepted: false };
    for (const item of this.eventKeys(body)) {
      try { await this.events.insert({ eventKey: item.key, eventType: item.type, payload: item.payload as any, processedAt: null, processingError: null }); }
      catch (e: any) { if (e?.code !== "23505") throw e; }
    }
    return { accepted: true };
  }

  private eventKeys(body: Record<string, any>) {
    const result: Array<{ key: string; type: string; payload: Record<string, unknown> }> = [];
    for (const entry of Array.isArray(body.entry) ? body.entry : []) for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      const value = change?.value ?? {}; const metadata = value.metadata?.phone_number_id ?? entry.id ?? "unknown";
      for (const m of Array.isArray(value.messages) ? value.messages : []) if (m?.id) result.push({ key: `message:${metadata}:${m.id}`, type: "message", payload: { metadata, message: m, contacts: value.contacts ?? [] } });
      for (const s of Array.isArray(value.statuses) ? value.statuses : []) if (s?.id) result.push({ key: `status:${metadata}:${s.id}:${s.status ?? "unknown"}`, type: "status", payload: { metadata, status: s } });
    }
    return result;
  }
}
