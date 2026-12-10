import { BadRequestException, Body, Controller, Get, Param, ParseEnumPipe, Post, Put, Query } from '@nestjs/common';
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
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { CurrentUser, Roles } from '../common/decorators';
import { Role } from '../users/user.entity';
import { AccessLevel, AiProfile, CATEGORY_LABELS, DataCategory, PROFILE_LABELS } from './ai-access.model';
import { AiDataAccessService, profileForRole } from './ai-data-access.service';
import { AiDataChatService } from './ai-data-chat.service';

class TurnDto {
  @IsIn(['user', 'assistant']) role: 'user' | 'assistant';
  @IsString() @MinLength(1) @MaxLength(4000) content: string;
}
class ChatDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => TurnDto) messages: TurnDto[];
  /** kept for the existing assistant screen; the profile language setting wins when set */
  @IsOptional() @IsIn(['ru', 'kk', 'en']) lang?: 'ru' | 'kk' | 'en';
}
class TestDto extends ChatDto {
  @IsEnum(AiProfile) profile: AiProfile;
  /** mentor or parent whose data boundaries the test applies */
  @IsOptional() @IsUUID() subjectUserId?: string;
}
class PermissionsDto {
  @IsObject() levels: Partial<Record<DataCategory, AccessLevel>>;
}
class SettingsDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsBoolean() dataAccessEnabled?: boolean;
  @IsOptional() @IsIn(['deepseek', 'anthropic']) provider?: string;
  @IsOptional() @IsString() @Matches(/^[a-z0-9._-]{2,80}$/i) model?: string | null;
  @IsOptional() @IsString() @MaxLength(4000) systemPrompt?: string | null;
  @IsOptional() @IsIn(['auto', 'ru', 'kk', 'en']) language?: string;
  @IsOptional() @IsIn(['friendly', 'formal', 'brief']) style?: string;
  @IsOptional() @IsInt() @Min(100) @Max(4000) maxAnswerTokens?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100) maxRecords?: number;
  @IsOptional() @IsInt() @Min(0) @Max(12) maxToolCalls?: number;
  @IsOptional() @IsInt() @Min(1) @Max(5000) dailyRequestLimit?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(500) dailyBudgetUsd?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) allowedTools?: string[] | null;
}
class GlobalDto {
  @IsOptional() @IsBoolean() aiEnabled?: boolean;
  @IsOptional() @IsBoolean() dataAccessEnabled?: boolean;
}
class LogQuery {
  @IsOptional() @IsEnum(AiProfile) profile?: AiProfile;
  @IsOptional() @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value)) @IsBoolean() allowed?: boolean;
  @IsOptional() @IsString() @MaxLength(64) tool?: string;
  @IsOptional() @IsEnum(DataCategory) category?: DataCategory;
  @IsOptional() @IsIn(['chat', 'test', 'whatsapp']) source?: string;
  @IsOptional() @Transform(({ value }) => Number(value)) @IsInt() @Min(1) @Max(500) limit?: number;
  @IsOptional() @IsString() @MaxLength(40) before?: string;
}
class SubjectsQuery {
  @IsIn(['mentor', 'parent']) profile: 'mentor' | 'parent';
  @IsOptional() @IsString() @MaxLength(60) q?: string;
}

const profilePipe = new ParseEnumPipe(AiProfile);

/** «ИИ-администратор → Доступ к данным»: administrators only. */
@ApiTags('ai-access')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('ai-admin/data-access')
export class AiAccessAdminController {
  constructor(
    private readonly gate: AiDataAccessService,
    private readonly chat: AiDataChatService,
    private readonly ds: DataSource,
  ) {}

  @Get() async overview() {
    return { ...(await this.gate.overview()), labels: { categories: CATEGORY_LABELS, profiles: PROFILE_LABELS }, levels: Object.values(AccessLevel) };
  }
  @Put('global') global(@Body() dto: GlobalDto, @CurrentUser() a: Actor) {
    return this.gate.updateGlobal(a, dto);
  }
  @Put(':profile/permissions') permissions(@Param('profile', profilePipe) profile: AiProfile, @Body() dto: PermissionsDto, @CurrentUser() a: Actor) {
    return this.gate.setPermissions(a, profile, dto.levels);
  }
  @Put(':profile/settings') settings(@Param('profile', profilePipe) profile: AiProfile, @Body() dto: SettingsDto, @CurrentUser() a: Actor) {
    return this.gate.updateSettings(a, profile, dto as never);
  }
  @Get('log') log(@Query() q: LogQuery) {
    return this.gate.logList(q);
  }
  /** Mentors/parents to impersonate in the test chat (names only). */
  @Get('subjects') subjects(@Query() q: SubjectsQuery) {
    const params: unknown[] = [q.profile === 'mentor' ? Role.MENTOR : Role.PARENT];
    const search = q.q?.trim() ? `AND full_name ILIKE $${params.push(`%${q.q.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%`)}` : '';
    return this.ds.query(`SELECT id, full_name AS "fullName" FROM users WHERE role = $1 AND deleted_at IS NULL ${search} ORDER BY full_name LIMIT 50`, params);
  }

  /** Same limits and gate as the real chats; the source is marked «test» in the log. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('test')
  async test(@Body() dto: TestDto, @CurrentUser() a: Actor) {
    let userId: string | null = a.id;
    let role: Role | null = Role.ADMIN;
    if (dto.profile === AiProfile.MENTOR || dto.profile === AiProfile.PARENT) {
      const want = dto.profile === AiProfile.MENTOR ? Role.MENTOR : Role.PARENT;
      if (!dto.subjectUserId) throw new BadRequestException('Выберите преподавателя или родителя, от имени которого проверить доступ');
      const [u] = await this.ds.query(`SELECT id, role FROM users WHERE id = $1 AND deleted_at IS NULL`, [dto.subjectUserId]);
      if (!u || u.role !== want) throw new BadRequestException('Пользователь не подходит для этого профиля');
      userId = u.id;
      role = want;
    }
    if (dto.profile === AiProfile.WHATSAPP) {
      userId = null;
      role = null;
    }
    return this.chat.chat({ profile: dto.profile, userId, role, source: 'test' }, dto.messages);
  }
}

/** Chats of signed-in people. The profile always follows the role: nobody can ask for another profile. */
@ApiTags('ai-access')
@ApiBearerAuth()
@Controller('ai')
export class AiChatController {
  constructor(
    private readonly chat: AiDataChatService,
    private readonly audit: AuditService,
  ) {}

  /** The existing «ИИ-помощник» screen of administrators, now behind the data-access gate. */
  @Roles(Role.ADMIN)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('assistant')
  async assistant(@Body() dto: ChatDto, @CurrentUser() a: Actor) {
    const r = await this.chat.chat({ profile: AiProfile.INTERNAL_ADMIN, userId: a.id, role: a.role, source: 'chat' }, dto.messages);
    await this.audit.log(a, 'ai.assistant', 'ai', null, {
      tools: r.toolsUsed,
      blocked: r.blocked.length,
      question: dto.messages.at(-1)?.content.slice(0, 200),
    });
    return r;
  }

  @Roles(Role.ADMIN, Role.MENTOR, Role.PARENT)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('data-chat')
  dataChat(@Body() dto: ChatDto, @CurrentUser() a: Actor) {
    return this.chat.chat({ profile: profileForRole(a.role), userId: a.id, role: a.role, source: 'chat' }, dto.messages);
  }
}
