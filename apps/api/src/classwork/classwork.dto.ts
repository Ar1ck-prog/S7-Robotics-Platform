import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { AttendanceStatus } from './classwork.entities';

export class AttendanceItemDto {
  @ApiProperty() @IsUUID() studentId: string;

  @ApiProperty({ enum: AttendanceStatus }) @IsEnum(AttendanceStatus) status: AttendanceStatus;

  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsString() @MaxLength(255) comment?: string | null;

  /** When the mark was made on the device (offline queue). */
  @ApiPropertyOptional() @IsOptional() @IsDateString() clientTs?: string;
}

export class AttendanceDto {
  @ApiProperty({ type: [AttendanceItemDto] })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => AttendanceItemDto)
  items: AttendanceItemDto[];
}

export class GroupFeedbackDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(5000) text?: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID('all', { each: true }) skillIds?: string[];
}

export class StudentFeedbackDto {
  @ApiProperty() @IsUUID() studentId: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(3000) text?: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID('all', { each: true }) skillIds?: string[];
  @ApiPropertyOptional({ nullable: true, minimum: 1, maximum: 5 }) @IsOptional() @IsInt() @Min(1) @Max(5) rating?: number | null;
}

export class FeedbackDto {
  @ApiPropertyOptional({ type: GroupFeedbackDto }) @IsOptional() @ValidateNested() @Type(() => GroupFeedbackDto) group?: GroupFeedbackDto;

  @ApiPropertyOptional({ type: [StudentFeedbackDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => StudentFeedbackDto)
  students?: StudentFeedbackDto[];
}

export class DayQuery {
  @ApiPropertyOptional({ example: '2026-12-07' }) @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) date?: string;
}
