import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

export class ProgramDto {
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(160) name: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() courseId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string | null;
  @ApiPropertyOptional({ description: 'Сразу создать уроки 1..N с пустыми темами' }) @IsOptional() @IsInt() @Min(0) @Max(400) lessonsCount?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}
export class UpdateProgramDto extends PartialType(ProgramDto) {}

export class PlanStageDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(160) title: string;
  @ApiProperty() @IsInt() @Min(0) @Max(360) minutes: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) description?: string;
}

export class MethodologyLessonDto {
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(400) number?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(1) @MaxLength(200) topic?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() goals?: string | null;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(30) @IsUUID('all', { each: true }) skillIds?: string[];
  @ApiPropertyOptional({ type: [PlanStageDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => PlanStageDto)
  plan?: PlanStageDto[];
  @ApiPropertyOptional() @IsOptional() @IsString() equipment?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() parentSummary?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() homework?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isHidden?: boolean;
}

export class SkillDto {
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(120) name: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) direction?: string | null;
}

export class MaterialUpdateDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(1) @MaxLength(255) title?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() sortOrder?: number;
}

export class AssignProgramDto {
  @ApiProperty({ type: [String] }) @IsArray() @IsUUID('all', { each: true }) groupIds: string[];
  @ApiPropertyOptional({ description: 'С какого урока программы начинает группа' }) @IsOptional() @IsInt() @Min(1) startNumber?: number;
}

export class MediaSessionDto {
  @ApiProperty() @IsUUID() materialId: string;
  @ApiPropertyOptional({ description: 'Занятие группы, в контексте которого открыта методика (для ментора обязательно)' })
  @IsOptional()
  @IsUUID()
  groupLessonId?: string;
}

export class ViewsQuery {
  @IsOptional() @IsUUID() materialId?: string;
  @IsOptional() @IsUUID() userId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
}
