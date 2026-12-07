import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: '+77010000001', description: 'Телефон или email' })
  @IsString()
  @MinLength(3)
  @MaxLength(160)
  login: string;

  @ApiProperty({ example: 'Admin123!' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  password: string;
}

export class AcceptInviteDto {
  @ApiProperty()
  @IsString()
  @MinLength(8, { message: 'Пароль — минимум 8 символов' })
  @MaxLength(200)
  password: string;

  @ApiProperty({ required: false, description: 'Согласие на обработку персональных данных' })
  @IsOptional()
  @IsBoolean()
  consent?: boolean;

  /** Invitation only: the person's own phone (the login). Required when the account was created with a placeholder number. */
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  /** Invitation only: email for sign-in and notices; null clears it. */
  @ApiProperty({ required: false, nullable: true })
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @IsEmail({}, { message: 'Некорректный email' })
  @MaxLength(160)
  email?: string | null;
}

export class OtpRequestDto {
  @ApiProperty({ example: '+77030000001' })
  @IsString()
  @MinLength(10)
  @MaxLength(32)
  phone: string;

  @ApiProperty({ enum: ['login', 'register'], required: false })
  @IsOptional()
  @IsIn(['login', 'register'])
  purpose?: 'login' | 'register';
}

export class OtpVerifyDto {
  @ApiProperty() @IsString() @MaxLength(32) phone: string;

  @ApiProperty({ example: '123456' })
  @Matches(/^\d{6}$/, { message: 'Код — 6 цифр' })
  code: string;

  @ApiProperty({ required: false }) @IsOptional() @IsBoolean() consent?: boolean;
}

export class RegisterDto {
  @ApiProperty() @IsString() @MaxLength(32) phone: string;

  @ApiProperty() @Matches(/^\d{6}$/, { message: 'Код — 6 цифр' }) code: string;

  @ApiProperty({ example: 'Айгерим Нурланова' })
  @IsString()
  @MinLength(2, { message: 'Укажите имя' })
  @MaxLength(160)
  fullName: string;

  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(160) childName?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsInt()
  @Min(3)
  @Max(18)
  childAge?: number;

  @ApiProperty() @IsBoolean() consent: boolean;
}

export class SetPasswordDto {
  @ApiProperty({ required: false, description: 'Не нужен, если пароля ещё нет (вход был по коду)' })
  @IsOptional()
  @IsString()
  currentPassword?: string;

  @ApiProperty()
  @IsString()
  @MinLength(8, { message: 'Пароль — минимум 8 символов' })
  @MaxLength(200)
  newPassword: string;
}
