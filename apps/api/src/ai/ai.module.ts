import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { AnalyticsModule } from '../analytics/analytics.module';
import { Actor } from '../common/actor';
import { CurrentUser, Roles } from '../common/decorators';
import { loadEnv } from '../config/env';
import { Role } from '../users/user.entity';
import { AiEngine, AnthropicAiEngine, DemoAiEngine, DisabledAiEngine } from './ai.engine';
import { AiService, type BriefingLang, type LeadGoal } from './ai.service';

const uuid = new ParseUUIDPipe();
/** Every model call costs money: 20 a minute is plenty for people, not for a script. The status check stays unlimited. */
const Paid = () => Throttle({ default: { limit: 20, ttl: 60_000 } });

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
  @IsOptional() @IsIn(['ru', 'kk', 'en']) lang?: BriefingLang;
}

@ApiTags('ai')
@ApiBearerAuth()
@Controller('ai')
export class AiController {
  constructor(private readonly ai: AiService) {}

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
}

@Module({
  imports: [AnalyticsModule],
  controllers: [AiController],
  providers: [
    AiService,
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
