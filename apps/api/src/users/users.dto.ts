import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsEnum, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { PageQuery } from '../common/pagination';
import { Role, UserStatus } from './user.entity';

export class CreateUserDto {
  @ApiProperty({ enum: Role })
  @IsEnum(Role)
  role: Role;

  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  fullName: string;

  @ApiProperty({ example: '+7 701 123 45 67' })
  @IsString()
  phone: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail({}, { message: 'Некорректный email' })
  email?: string;

  @ApiPropertyOptional({ example: 'Генеральный директор (CEO)' })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(120)
  position?: string | null;
}

export class UpdateUserDto extends PartialType(CreateUserDto) {}

export class UserQuery extends PageQuery {
  @IsOptional() @IsEnum(Role) role?: Role;
  @IsOptional() @IsEnum(UserStatus) status?: UserStatus;
}

export class UpdateProfileDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  fullName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail({}, { message: 'Некорректный email' })
  email?: string;

  /** Interface language: ru, kk or en. */
  @ApiPropertyOptional({ enum: ['ru', 'kk', 'en'] })
  @IsOptional()
  @IsIn(['ru', 'kk', 'en'])
  locale?: string;
}

export class ParentInvitesDto {
  @ApiPropertyOptional({ type: [String], description: 'only these parents; empty = every parent who has not signed in yet' })
  @IsOptional()
  @IsUUID('all', { each: true })
  ids?: string[];

  @ApiPropertyOptional({ description: 'skip parents who already have a link that still works' })
  @IsOptional()
  @IsBoolean()
  onlyWithoutLink?: boolean;
}
