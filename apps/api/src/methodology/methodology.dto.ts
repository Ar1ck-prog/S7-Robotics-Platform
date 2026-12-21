import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

export class ProgramDto {
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(160) name: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() courseId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string | null;
  @ApiPropertyOptional({ description: 'Сразу создать уроки 1..N с пустыми темами' }) @IsOptional() @IsInt() @Min(0) @Max(400) lessonsCount?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional({ description: 'Один урок в неделю: следующий открывается в субботу утром' }) @IsOptional() @IsBoolean() weeklyRelease?: boolean;
}
export class UpdateProgramDto extends PartialType(ProgramDto) {}

export class PlanStageDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(160) title: string;
  @ApiProperty() @IsInt() @Min(0) @Max(360) minutes: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20000) description?: string;
}

export class BilingualDto {
  @ApiProperty() @IsString() @MaxLength(400) kk: string;
  @ApiProperty() @IsString() @MaxLength(400) ru: string;
}

export class QuizQuestionDto {
  @ApiProperty({ type: BilingualDto }) @ValidateNested() @Type(() => BilingualDto) question: BilingualDto;
  @ApiProperty({ type: [BilingualDto] })
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(4)
  @ValidateNested({ each: true })
  @Type(() => BilingualDto)
  options: BilingualDto[];
  @ApiProperty() @IsInt() @Min(0) @Max(3) correct: number;
  @ApiPropertyOptional({ type: BilingualDto }) @IsOptional() @ValidateNested() @Type(() => BilingualDto) fact?: BilingualDto;
}

export class DeleteProgramQuery {
  @ApiPropertyOptional({ description: 'Перевести группы программы в эту программу' }) @IsOptional() @IsUUID() moveGroupsTo?: string;
  @ApiPropertyOptional({ description: '«true» — оставить группы без программы' }) @IsOptional() @IsIn(['true', 'false']) detachGroups?: string;
}

export class PickProgramLessonDto {
  @ApiPropertyOptional({ description: 'Номер урока программы; null — вернуть урок по расписанию', nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(400)
  number?: number | null;
}

export class PickStudentLessonDto {
  @ApiProperty() @IsUUID() studentId: string;
  @ApiPropertyOptional({ description: 'Номер урока для ребёнка; null — вместе с группой', nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(400)
  number?: number | null;
}

export class ImportQuizzesDto {
  @ApiPropertyOptional({ description: 'Перезаписать уже заполненные квизы' }) @IsOptional() @IsBoolean() overwrite?: boolean;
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
  @ApiPropertyOptional({ type: [QuizQuestionDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => QuizQuestionDto)
  quiz?: QuizQuestionDto[];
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

export class DetachGroupsDto {
  @ApiProperty({ type: [String], description: 'Группы, которые больше не идут по программе' }) @IsArray() @ArrayMaxSize(500) @IsUUID('all', { each: true }) groupIds: string[];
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
