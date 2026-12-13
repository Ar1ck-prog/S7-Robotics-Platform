import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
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
import { AnalyticsModule } from '../analytics/analytics.module';
import { Actor } from '../common/actor';
import { CurrentUser, Roles } from '../common/decorators';
import { loadEnv } from '../config/env';
import { InventoryModule } from '../inventory/inventory.module';
import { MethodologyModule } from '../methodology/methodology.module';
import { MoneyWatchModule } from '../money-watch/money-watch.module';
import { Role } from '../users/user.entity';
import { AiAssistantService } from './ai-assistant.service';
import { AiMoneyService } from './ai-money.service';
import { AiStudioService } from './ai-studio.service';
import { AiEngine, AnthropicAiEngine, DemoAiEngine, DisabledAiEngine } from './ai.engine';
import { AiService, type BriefingLang, type LeadGoal } from './ai.service';

const uuid = new ParseUUIDPipe();
/** Every model call costs money: 20 a minute is plenty for people, not for a script. The status check stays unlimited. */
const Paid = () => Throttle({ default: { limit: 20, ttl: 60_000 } });
const LANGS = ['ru', 'kk', 'en'];

class FeedbackDraftDto {
  @IsString() @MinLength(3, { message: 'Напишите хотя бы пару слов об уроке' }) @MaxLength(3000) notes: string;
  @IsOptional() @IsUUID() studentId?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(40) @IsUUID('all', { each: true }) skillIds?: string[];
}

class LeadReplyDto {
  @IsOptional() @IsIn(['auto', 'first_contact', 'trial_invite', 'trial_reminder', 'after_trial', 'follow_up']) goal?: LeadGoal;
}

class BriefingQuery {
  @IsOptional() @Transform(({ value }) => value === true || value === 'true' || value === '1') @IsBoolean() refresh?: boolean;
  /** interface language of the admin */
  @IsOptional() @IsIn(LANGS) lang?: BriefingLang;
}

class InstructionsDto {
  @IsOptional() @IsString() @MaxLength(2000) instructions?: string;
}

class OutlineDto {
  @IsInt() @Min(1) @Max(120) count: number;
  @IsOptional() @IsInt() @Min(1) @Max(500) startNumber?: number;
  @IsOptional() @IsString() @MaxLength(2000) instructions?: string;
}

class OutlineLessonDto {
  @IsInt() @Min(1) @Max(1000) number: number;
  @IsString() @MinLength(1) @MaxLength(200) topic: string;
  @IsString() @MaxLength(1000) goal: string;
}

class ApplyOutlineDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => OutlineLessonDto) lessons: OutlineLessonDto[];
  @IsOptional() @IsBoolean() overwrite?: boolean;
}

class ContractTemplateDto {
  @IsString() @MinLength(5, { message: 'Опишите, какой договор нужен' }) @MaxLength(3000) instructions: string;
  @IsOptional() @IsString() @MaxLength(20000) baseBody?: string;
}

class ContractReviewDto {
  @IsString() @MinLength(50, { message: 'Текст договора слишком короткий' }) @MaxLength(20000) body: string;
}

class ChatTurnDto {
  @IsIn(['user', 'assistant']) role: 'user' | 'assistant';
  @IsString() @MinLength(1) @MaxLength(8000) content: string;
}

class ChatDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => ChatTurnDto) messages: ChatTurnDto[];
  @IsOptional() @IsIn(LANGS) lang?: BriefingLang;
}

class MoneySummaryQuery {
  @Matches(/^\d{4}-\d{2}-01$/, { message: 'Месяц в формате ГГГГ-ММ-01' }) period: string;
  @IsOptional() @IsIn(LANGS) lang?: BriefingLang;
  @IsOptional() @Transform(({ value }) => value === true || value === 'true' || value === '1') @IsBoolean() refresh?: boolean;
}

class DigestQuery {
  @Matches(/^\d{4}-\d{2}$/, { message: 'Месяц в формате ГГГГ-ММ' }) month: string;
  @IsOptional() @IsIn(LANGS) lang?: BriefingLang;
}

@ApiTags('ai')
@ApiBearerAuth()
@Controller('ai')
export class AiController {
  constructor(
    private readonly ai: AiService,
    private readonly studio: AiStudioService,
    private readonly assistant: AiAssistantService,
    private readonly money: AiMoneyService,
  ) {}

  @Roles(Role.ADMIN, Role.MENTOR)
  @Get('status')
  status() {
    return this.ai.status();
  }

  @Roles(Role.ADMIN, Role.MENTOR)
  @Paid()
  @Post('lessons/:id/feedback-draft')
  feedback(@Param('id', uuid) id: string, @Body() dto: FeedbackDraftDto, @CurrentUser() a: Actor) {
    return this.ai.feedbackDraft(a, id, dto);
  }

  @Roles(Role.ADMIN)
  @Paid()
  @Post('leads/:id/reply')
  lead(@Param('id', uuid) id: string, @Body() dto: LeadReplyDto) {
    return this.ai.leadReply(id, dto.goal);
  }

  @Roles(Role.ADMIN)
  @Paid()
  @Get('briefing')
  briefing(@Query() q: BriefingQuery) {
    return this.ai.briefing(!!q.refresh, q.lang ?? 'ru');
  }

  // ---------- assistant ----------

  @Roles(Role.ADMIN)
  @Paid()
  @Post('assistant')
  chat(@Body() dto: ChatDto, @CurrentUser() a: Actor) {
    return this.assistant.chat(a, dto.messages, dto.lang ?? 'ru');
  }

  // ---------- money watch ----------

  @Roles(Role.ADMIN)
  @Paid()
  @Get('money-watch/summary')
  moneySummary(@Query() q: MoneySummaryQuery) {
    return this.money.summary(q.period, q.lang ?? 'ru', !!q.refresh);
  }

  // ---------- methodology ----------

  @Roles(Role.ADMIN)
  @Paid()
  @Post('methodology/lessons/:id/draft')
  lessonDraft(@Param('id', uuid) id: string, @Body() dto: InstructionsDto, @CurrentUser() a: Actor) {
    return this.studio.lessonDraft(a, id, dto.instructions);
  }

  @Roles(Role.ADMIN)
  @Paid()
  @Post('methodology/lessons/:id/slides')
  lessonSlides(@Param('id', uuid) id: string, @Body() dto: InstructionsDto, @CurrentUser() a: Actor) {
    return this.studio.lessonSlides(a, id, dto.instructions);
  }

  @Roles(Role.ADMIN)
  @Paid()
  @Post('methodology/programs/:id/outline')
  outline(@Param('id', uuid) id: string, @Body() dto: OutlineDto, @CurrentUser() a: Actor) {
    return this.studio.programOutline(a, id, dto);
  }

  @Roles(Role.ADMIN)
  @Post('methodology/programs/:id/outline/apply')
  applyOutline(@Param('id', uuid) id: string, @Body() dto: ApplyOutlineDto, @CurrentUser() a: Actor) {
    return this.studio.applyOutline(a, id, dto);
  }

  // ---------- contracts ----------

  @Roles(Role.ADMIN)
  @Paid()
  @Post('contracts/template')
  contractTemplate(@Body() dto: ContractTemplateDto, @CurrentUser() a: Actor) {
    return this.studio.contractTemplate(a, dto);
  }

  @Roles(Role.ADMIN)
  @Paid()
  @Post('contracts/review')
  contractReview(@Body() dto: ContractReviewDto, @CurrentUser() a: Actor) {
    return this.studio.contractReview(a, dto.body);
  }

  // ---------- parents ----------

  @Roles(Role.PARENT)
  @Get('parent/status')
  async parentStatus() {
    return { enabled: (await this.ai.status()).enabled };
  }

  @Roles(Role.PARENT)
  @Paid()
  @Get('parent/children/:id/digest')
  digest(@Param('id', uuid) id: string, @Query() q: DigestQuery, @CurrentUser() a: Actor) {
    return this.studio.parentDigest(a, id, q.month, q.lang ?? 'ru');
  }
}

@Module({
  imports: [AnalyticsModule, InventoryModule, MethodologyModule, MoneyWatchModule],
  controllers: [AiController],
  providers: [
    AiService,
    AiStudioService,
    AiAssistantService,
    AiMoneyService,
    {
      provide: AiEngine,
      useFactory: () => {
        const env = loadEnv();
        if (env.ANTHROPIC_API_KEY) return new AnthropicAiEngine(env.ANTHROPIC_API_KEY, env.AI_MODEL);
        return env.AI_DEMO && env.NODE_ENV !== 'production' ? new DemoAiEngine() : new DisabledAiEngine();
      },
    },
  ],
})
export class AiModule {}
