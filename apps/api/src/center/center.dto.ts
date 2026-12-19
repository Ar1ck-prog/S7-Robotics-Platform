import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { IsDay } from '../common/validators';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsHexColor,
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
import { PageQuery } from '../common/pagination';
import { GroupStatus, Relation, StudentStatus } from './center.entities';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class BranchDto {
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(120) name: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) address?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20) phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class CourseDto {
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(120) name: string;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(60) direction: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) level?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(3) @Max(18) ageFrom?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(3) @Max(18) ageTo?: number;
  @ApiPropertyOptional() @IsOptional() @IsHexColor() color?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() defaultProgramId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ScheduleSlotDto {
  @ApiProperty({ minimum: 1, maximum: 7, description: '1 = понедельник' }) @IsInt() @Min(1) @Max(7) weekday: number;
  @ApiProperty({ example: '16:00' }) @Matches(TIME, { message: 'Время в формате ЧЧ:ММ' }) startTime: string;
  @ApiProperty({ example: 90 }) @IsInt() @Min(15) @Max(360) durationMin: number;
}

export class CreateGroupDto {
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(120) name: string;
  @ApiProperty() @IsUUID() courseId: string;
  @ApiProperty() @IsUUID() branchId: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() mentorId?: string | null;
  @ApiPropertyOptional({ description: 'Программа методики для группы' }) @IsOptional() @IsUUID() programId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) programStartNumber?: number;
  @ApiProperty({ type: [ScheduleSlotDto] })
  @IsArray()
  @ArrayMaxSize(14)
  @ValidateNested({ each: true })
  @Type(() => ScheduleSlotDto)
  schedule: ScheduleSlotDto[];
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) room?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(100) capacity?: number;
  @ApiPropertyOptional({ enum: GroupStatus }) @IsOptional() @IsEnum(GroupStatus) status?: GroupStatus;
  @ApiPropertyOptional() @IsOptional() @IsDateString() startDate?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsDateString() endDate?: string | null;
  @ApiPropertyOptional({ description: 'Создать, даже если в группах этого курса и филиала ещё есть места' })
  @IsOptional()
  @IsBoolean()
  allowWithFreePlaces?: boolean;
}

export class UpdateGroupDto extends PartialType(OmitType(CreateGroupDto, ['allowWithFreePlaces'] as const)) {}

export class GroupQuery extends PageQuery {
  @IsOptional() @IsEnum(GroupStatus) status?: GroupStatus;
  @IsOptional() @IsUUID() courseId?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsUUID() mentorId?: string;
}

export class EnrollDto {
  @ApiProperty() @IsUUID() studentId: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() startDate?: string;
}

export class UnenrollDto {
  @ApiPropertyOptional() @IsOptional() @IsDateString() endDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) reason?: string;
}

export class TransferDto {
  @ApiProperty() @IsUUID() studentId: string;
  @ApiProperty() @IsUUID() toGroupId: string;
  @ApiPropertyOptional() @IsOptional() @IsDay() date?: string;
}

export class GenerateLessonsDto {
  @ApiProperty({ example: '2026-12-01' }) @IsDay() from: string;
  @ApiProperty({ example: '2027-05-31' }) @IsDay() to: string;
  @ApiPropertyOptional({ description: 'Удалить будущие запланированные занятия без отметок и пересоздать по новому расписанию' })
  @IsOptional()
  @IsBoolean()
  replaceFuturePlanned?: boolean;
}

export class NewParentDto {
  @ApiPropertyOptional({ description: 'Существующий родитель' }) @IsOptional() @IsUUID() parentId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(2) @MaxLength(160) fullName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsEmail() email?: string;
  @ApiPropertyOptional({ enum: Relation }) @IsOptional() @IsEnum(Relation) relation?: Relation;
}

class TrialBookingDto {
  @IsOptional() @IsDateString() trialAt?: string | null;
  @IsOptional() @IsUUID() trialMentorId?: string | null;
  @IsOptional() @IsUUID() trialLessonId?: string | null;
}
export class CreateStudentDto extends TrialBookingDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(32) phone?: string | null;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(160) fullName: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() birthDate?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) school?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;
  @ApiPropertyOptional({ enum: StudentStatus }) @IsOptional() @IsEnum(StudentStatus) status?: StudentStatus;
  @ApiPropertyOptional({ type: [NewParentDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(4)
  @ValidateNested({ each: true })
  @Type(() => NewParentDto)
  parents?: NewParentDto[];
  @ApiPropertyOptional() @IsOptional() @IsUUID() groupId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() branchId?: string;
}

export class UpdateStudentDto extends TrialBookingDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(32) phone?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(2) @MaxLength(160) fullName?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() birthDate?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160) school?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string | null;
  @ApiPropertyOptional({ enum: StudentStatus }) @IsOptional() @IsEnum(StudentStatus) status?: StudentStatus;
  @ApiPropertyOptional() @IsOptional() @IsUUID() branchId?: string | null;
}

export class StudentQuery extends PageQuery {
  @IsOptional() @IsEnum(StudentStatus) status?: StudentStatus;
  @IsOptional() @IsUUID() groupId?: string;
  @IsOptional() @IsUUID() courseId?: string;
  @IsOptional() @IsUUID() parentId?: string;
  /** children currently in a group of this branch */
  @IsOptional() @IsUUID() branchId?: string;
}

export class LessonQuery {
  @ApiProperty() @IsDay() from: string;
  @ApiProperty() @IsDay() to: string;
  @IsOptional() @IsUUID() groupId?: string;
  @IsOptional() @IsUUID() mentorId?: string;
  @IsOptional() @IsUUID() studentId?: string;
  @IsOptional() @IsUUID() branchId?: string;
}

export class CancelLessonDto {
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(255) reason: string;
  @ApiProperty({ description: 'Отмена по инициативе центра (всегда компенсируется родителям)' }) @IsBoolean() byCenter: boolean;
}

export class UpdateLessonDto {
  @ApiPropertyOptional({ description: 'Новая дата (перенос)' }) @IsOptional() @IsDay() date?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(TIME, { message: 'Время в формате ЧЧ:ММ' }) startTime?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(15) @Max(360) durationMin?: number;
  @ApiPropertyOptional({ description: 'Замена ментора' }) @IsOptional() @IsUUID() mentorId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) room?: string | null;
}

export class CreateLessonDto {
  @ApiProperty() @IsUUID() groupId: string;
  @ApiProperty() @IsDay() date: string;
  @ApiProperty() @Matches(TIME) startTime: string;
  @ApiProperty() @IsInt() @Min(15) @Max(360) durationMin: number;
}
