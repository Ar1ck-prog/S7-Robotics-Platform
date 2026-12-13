import { Body, Controller, Delete, Get, Module, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { Actor } from '../common/actor';
import { CurrentUser, Roles } from '../common/decorators';
import { todayLocal } from '../common/time';
import { Role } from '../users/user.entity';
import { POLICIES } from './gym/env';
import { runGym, type GymReport } from './gym/report';
import { MoneyWatchService } from './money-watch.service';

const PERIOD = /^\d{4}-\d{2}-01$/;
const PERIOD_MSG = { message: 'Месяц в формате ГГГГ-ММ-01' };

export class PeriodQuery {
  @IsOptional() @Matches(PERIOD, PERIOD_MSG) period?: string;
}

class DismissDto {
  @Matches(PERIOD, PERIOD_MSG) period: string;
  @IsString() @MinLength(3) @MaxLength(500) key: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

class RestoreQuery {
  @Matches(PERIOD, PERIOD_MSG) period: string;
  @IsString() @MinLength(3) @MaxLength(500) key: string;
}

export const periodOrCurrent = (p?: string) => p ?? `${todayLocal().slice(0, 8)}01`;

@ApiTags('money-watch')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('money-watch')
export class MoneyWatchController {
  private gym: GymReport | null = null;

  constructor(private readonly watch: MoneyWatchService) {}

  /** Where the money went this month and what to check. */
  @Get() overview(@Query() q: PeriodQuery) {
    return this.watch.overview(periodOrCurrent(q.period));
  }

  /** «Всё в порядке»: hide a finding of this month. */
  @Post('dismissals') dismiss(@Body() dto: DismissDto, @CurrentUser() a: Actor) {
    return this.watch.dismiss(a, dto.period, dto.key, dto.note);
  }

  @Delete('dismissals') restore(@Query() q: RestoreQuery, @CurrentUser() a: Actor) {
    return this.watch.restore(a, q.period, q.key);
  }

  /** How well the checks do on the training gym (synthetic books with known errors); computed once per process. */
  @Get('gym') async gymReport() {
    this.gym ??= await runGym(POLICIES, 'dev', 200);
    return this.gym;
  }
}

@Module({
  controllers: [MoneyWatchController],
  providers: [MoneyWatchService],
  exports: [MoneyWatchService],
})
export class MoneyWatchModule {}
