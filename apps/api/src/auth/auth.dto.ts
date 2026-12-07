import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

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
}

export class ChangePasswordDto {
  @ApiProperty() @IsString() currentPassword: string;
  @ApiProperty()
  @IsString()
  @MinLength(8, { message: 'Пароль — минимум 8 символов' })
  @MaxLength(200)
  newPassword: string;
}
