import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Actor } from '../common/actor';
import { CurrentUser, Roles } from '../common/decorators';
import { Role } from '../users/user.entity';
import { ConversationMode, KnowledgeKind } from '../whatsapp/conversation.entities';
import { ConversationsService, InboxFilter } from '../whatsapp/conversations.service';
import { AiAdminSettingsService } from './ai-admin-settings.service';
import { KnowledgeService } from './knowledge.service';

const uuid = new ParseUUIDPipe();

class ListQuery {
  @IsOptional() @IsIn(['all', 'unread', 'needs_human', 'drafts', 'archived']) filter?: InboxFilter;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
}
class ModeDto {
  @IsEnum(ConversationMode) mode: ConversationMode;
}
class ConversationPatchDto {
  @IsOptional() @IsBoolean() archived?: boolean;
  @IsOptional() @IsBoolean() needsHuman?: boolean;
}
class SendDto {
  @IsString() @MinLength(1) @MaxLength(4096) body: string;
}
class ApproveDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(4096) body?: string;
}
class TemplateDto {
  @IsString() @Matches(/^[a-z0-9_]{1,512}$/) name: string;
  @IsString() @Matches(/^[a-z]{2}(_[A-Z]{2})?$/) language: string;
  @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(1024, { each: true }) params: string[];
}
class LeadDto {
  @IsString() @MinLength(1) @MaxLength(160) name: string;
  @IsOptional() @IsString() @MaxLength(160) childName?: string | null;
  @IsOptional() @IsInt() @Min(2) @Max(18) childAge?: number | null;
  @IsOptional() @IsString() @MaxLength(1000) comment?: string | null;
}
class SettingsDto {
  @IsOptional() @IsBoolean() aiEnabled?: boolean;
  @IsOptional() @IsBoolean() autoSendEnabled?: boolean;
  @IsOptional() @IsEnum(ConversationMode) defaultMode?: ConversationMode;
  @IsOptional() @IsString() @Matches(/^[a-z0-9._-]{2,80}$/i) model?: string;
  @IsOptional() @IsString() @MaxLength(2000) persona?: string | null;
  @IsOptional() @IsBoolean() publishCatalog?: boolean;
  @IsOptional() @IsBoolean() createLeads?: boolean;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) dailyBudgetUsd?: number;
  @IsOptional() @IsInt() @Min(1) @Max(60) maxRepliesPerHour?: number;
  @IsOptional() @IsInt() @Min(7) @Max(1095) retentionDays?: number;
}
class KnowledgeDto {
  @IsEnum(KnowledgeKind) kind: KnowledgeKind;
  @IsString() @MinLength(1) @MaxLength(160) title: string;
  @IsString() @MinLength(1) @MaxLength(4000) content: string;
  @IsOptional() @IsIn(['ru', 'kk', 'en', 'any']) lang?: string;
  @IsOptional() @IsBoolean() published?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(10000) sort?: number;
}
class KnowledgePatchDto {
  @IsOptional() @IsEnum(KnowledgeKind) kind?: KnowledgeKind;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(160) title?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(4000) content?: string;
  @IsOptional() @IsIn(['ru', 'kk', 'en', 'any']) lang?: string;
  @IsOptional() @IsBoolean() published?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(10000) sort?: number;
}
class TestTurnDto {
  @IsIn(['customer', 'center']) role: 'customer' | 'center';
  @IsString() @MinLength(1) @MaxLength(2000) text: string;
}
class TestChatDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => TestTurnDto) messages: TestTurnDto[];
  @IsOptional() @IsEnum(ConversationMode) mode?: ConversationMode;
}
class AnalyticsQuery {
  @IsOptional() @Transform(({ value }) => Number(value)) @IsInt() @Min(1) @Max(365) days?: number;
}
class TemplatesQuery {
  @IsOptional() @Transform(({ value }) => value === 'true' || value === '1') @IsBoolean() refresh?: boolean;
}

/** «ИИ-администратор»: external WhatsApp inbox, AI behaviour, knowledge base, sandbox and analytics. Administrators only. */
@ApiTags('ai-admin')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('ai-admin')
export class AiAdminController {
  constructor(
    private readonly conversations: ConversationsService,
    private readonly settings: AiAdminSettingsService,
    private readonly knowledge: KnowledgeService,
  ) {}

  @Get('overview') overview() {
    return this.conversations.overview();
  }
  @Get('analytics') analytics(@Query() q: AnalyticsQuery) {
    return this.conversations.analytics(q.days ?? 30);
  }

  // conversations
  @Get('conversations') list(@Query() q: ListQuery) {
    return this.conversations.list(q);
  }
  @Get('conversations/:id') get(@Param('id', uuid) id: string) {
    return this.conversations.get(id);
  }
  @Put('conversations/:id/mode') mode(@Param('id', uuid) id: string, @Body() dto: ModeDto, @CurrentUser() a: Actor) {
    return this.conversations.setMode(a, id, dto.mode);
  }
  @Patch('conversations/:id') patch(@Param('id', uuid) id: string, @Body() dto: ConversationPatchDto, @CurrentUser() a: Actor) {
    return this.conversations.update(a, id, dto);
  }
  @Post('conversations/:id/read') read(@Param('id', uuid) id: string) {
    return this.conversations.markRead(id);
  }
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('conversations/:id/messages')
  send(@Param('id', uuid) id: string, @Body() dto: SendDto, @CurrentUser() a: Actor) {
    return this.conversations.sendManual(a, id, dto.body);
  }
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('conversations/:id/template')
  template(@Param('id', uuid) id: string, @Body() dto: TemplateDto, @CurrentUser() a: Actor) {
    return this.conversations.sendTemplate(a, id, dto);
  }
  @Post('conversations/:id/lead') lead(@Param('id', uuid) id: string, @Body() dto: LeadDto, @CurrentUser() a: Actor) {
    return this.conversations.createLead(a, id, dto);
  }
  @Delete('conversations/:id') erase(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.conversations.erase(a, id);
  }

  // messages
  @Post('messages/:id/approve') approve(@Param('id', uuid) id: string, @Body() dto: ApproveDto, @CurrentUser() a: Actor) {
    return this.conversations.approve(a, id, dto.body);
  }
  @Post('messages/:id/reject') reject(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.conversations.reject(a, id);
  }
  @Post('messages/:id/retry') retry(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.conversations.retry(a, id);
  }

  @Get('templates') templates(@Query() q: TemplatesQuery) {
    return this.conversations.templates(!!q.refresh);
  }

  // behaviour
  @Get('settings') async getSettings() {
    return this.settings.view(await this.settings.get());
  }
  @Put('settings') updateSettings(@Body() dto: SettingsDto, @CurrentUser() a: Actor) {
    return this.settings.update(a, dto);
  }

  // knowledge base
  @Get('knowledge') listKnowledge() {
    return this.knowledge.list();
  }
  /** Exactly what the model would see now (for checking that nothing private is there). */
  @Get('knowledge/preview') async preview() {
    return this.knowledge.publicFacts((await this.settings.get()).publishCatalog);
  }
  @Post('knowledge') createKnowledge(@Body() dto: KnowledgeDto, @CurrentUser() a: Actor) {
    return this.knowledge.create(a, dto);
  }
  @Put('knowledge/:id') updateKnowledge(@Param('id', uuid) id: string, @Body() dto: KnowledgePatchDto, @CurrentUser() a: Actor) {
    return this.knowledge.update(a, id, dto);
  }
  @Delete('knowledge/:id') removeKnowledge(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.knowledge.remove(a, id);
  }

  /** Sandbox: nothing is stored or sent, no lead is created; DeepSeek tokens are spent, so it is rate-limited. */
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Post('test-chat')
  testChat(@Body() dto: TestChatDto) {
    return this.conversations.testChat(dto.messages, dto.mode ?? ConversationMode.APPROVAL);
  }
}
