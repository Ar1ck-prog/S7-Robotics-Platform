import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsDateString, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { Type } from 'class-transformer';
import { Response } from 'express';
import { CenterModule } from '../center/center.module';
import { Relation } from '../center/center.entities';
import { Actor } from '../common/actor';
import { CurrentUser, Roles } from '../common/decorators';
import { FinanceModule } from '../finance/finance.module';
import { LeadStatus } from '../leads/lead.entity';
import { LeadsService } from '../leads/leads.service';
import { Role } from '../users/user.entity';
import { AnalyticsService } from './analytics.service';
import { EXPORT_TYPES, type ExportType, ExportService } from './export.service';

const PERIOD = /^\d{4}-\d{2}-01$/;
const uuid = new ParseUUIDPipe();
const nullable = (_: unknown, v: unknown) => v !== null;

class SliceQuery {
  @Matches(PERIOD, { message: 'Период: ГГГГ-ММ-01' }) period: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsString() @MaxLength(60) direction?: string;
  @IsOptional() @IsUUID() groupId?: string;
  @IsOptional() @IsUUID() mentorId?: string;
}

class ExportQuery {
  @IsIn(EXPORT_TYPES as unknown as string[]) type: ExportType;
  @Matches(PERIOD) period: string;
  @IsOptional() @IsIn(['xlsx', 'csv']) format?: 'xlsx' | 'csv';
}

class LeadQuery {
  @IsOptional() @IsEnum(LeadStatus) status?: LeadStatus;
  @IsOptional() @IsString() q?: string;
}

class LeadDto {
  @IsString() @MinLength(2) @MaxLength(160) name: string;
  @IsString() @MinLength(5) @MaxLength(30) phone: string;
  @IsOptional() @ValidateIf(nullable) @IsString() @MaxLength(160) childName?: string | null;
  @IsOptional() @ValidateIf(nullable) @Type(() => Number) @IsInt() @Min(3) @Max(18) childAge?: number | null;
  @IsOptional() @IsString() @MaxLength(60) source?: string;
  @IsOptional() @ValidateIf(nullable) @IsString() @MaxLength(2000) comment?: string | null;
  @IsOptional() @ValidateIf(nullable) @IsUUID() courseId?: string | null;
  @IsOptional() @ValidateIf(nullable) @IsUUID() responsibleId?: string | null;
}

class LeadUpdateDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(160) name?: string;
  @IsOptional() @IsString() @MinLength(5) @MaxLength(30) phone?: string;
  @IsOptional() @ValidateIf(nullable) @IsString() @MaxLength(160) childName?: string | null;
  @IsOptional() @ValidateIf(nullable) @Type(() => Number) @IsInt() @Min(3) @Max(18) childAge?: number | null;
  @IsOptional() @IsString() @MaxLength(60) source?: string;
  @IsOptional() @ValidateIf(nullable) @IsString() @MaxLength(2000) comment?: string | null;
  @IsOptional() @ValidateIf(nullable) @IsUUID() courseId?: string | null;
  @IsOptional() @ValidateIf(nullable) @IsUUID() responsibleId?: string | null;
  @IsOptional() @IsEnum(LeadStatus) status?: LeadStatus;
  @IsOptional() @ValidateIf(nullable) @IsString() @MaxLength(300) rejectReason?: string | null;
}

class TrialDto {
  @IsUUID() lessonId: string;
}

class ConvertDto {
  @IsString() @MinLength(2) @MaxLength(160) childName: string;
  @IsOptional() @ValidateIf(nullable) @IsDateString() birthDate?: string | null;
  @IsUUID() groupId: string;
  @IsOptional() @IsEnum(Relation) relation?: Relation;
  @IsOptional() @ValidateIf(nullable) @IsUUID() tariffId?: string | null;
  @IsOptional() @ValidateIf(nullable) @IsUUID() discountId?: string | null;
  @IsOptional() @ValidateIf(nullable) @IsDateString() startDate?: string | null;
}

@ApiTags('analytics')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller()
export class AnalyticsController {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly exports: ExportService,
  ) {}

  @Get('dashboard') dashboard(@Query() q: SliceQuery) {
    return this.analytics.dashboard(q);
  }
  @Get('dashboard/filters') filters() {
    return this.analytics.filters();
  }
  @Get('reports/export')
  async export(@Query() q: ExportQuery, @Res({ passthrough: true }) res: Response) {
    const f = await this.exports.build(q.type, q.period, q.format ?? 'xlsx');
    res.set({
      'Content-Type': f.contentType,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.filename)}`,
      'Cache-Control': 'no-store',
    });
    return new StreamableFile(f.buffer);
  }
}

@ApiTags('leads')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('leads')
export class LeadsController {
  constructor(private readonly leads: LeadsService) {}

  @Get() list(@Query() q: LeadQuery) {
    return this.leads.list(q);
  }
  @Post() create(@Body() dto: LeadDto, @CurrentUser() a: Actor) {
    return this.leads.create(a, dto);
  }
  @Patch(':id') update(@Param('id', uuid) id: string, @Body() dto: LeadUpdateDto, @CurrentUser() a: Actor) {
    return this.leads.update(a, id, dto);
  }
  @Post(':id/trial') trial(@Param('id', uuid) id: string, @Body() dto: TrialDto, @CurrentUser() a: Actor) {
    return this.leads.bookTrial(a, id, dto.lessonId);
  }
  @Post(':id/convert') convert(@Param('id', uuid) id: string, @Body() dto: ConvertDto, @CurrentUser() a: Actor) {
    return this.leads.convert(a, id, dto);
  }
  @Delete(':id') remove(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.leads.remove(a, id);
  }
}

@Module({
  imports: [CenterModule, FinanceModule],
  controllers: [AnalyticsController, LeadsController],
  providers: [AnalyticsService, ExportService, LeadsService],
  exports: [AnalyticsService, LeadsService],
})
export class AnalyticsModule {}
