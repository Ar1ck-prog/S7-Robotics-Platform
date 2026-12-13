import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { loadEnv } from '../config/env';
import { AdminLimitService } from '../users/admin-limit.service';
import { User, UserBranch } from '../users/user.entity';
import { UsersController } from '../users/users.controller';
import { UsersService } from '../users/users.service';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { RefreshToken, UserInvite } from './auth-token.entity';
import { Lead } from '../leads/lead.entity';
import { OtpCode } from './otp.entity';
import { OtpSenderService } from './otp-sender.service';
import { OtpService } from './otp.service';
import { TelegramController, TelegramService } from './telegram';

/** Accounts, sessions, invitations. Global so other modules can inject the User repo & guard deps. */
@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([User, UserBranch, RefreshToken, UserInvite, OtpCode, Lead]),
    JwtModule.registerAsync({
      global: true,
      useFactory: () => {
        const env = loadEnv();
        return { secret: env.JWT_ACCESS_SECRET, signOptions: { expiresIn: env.JWT_ACCESS_TTL as any } };
      },
    }),
  ],
  controllers: [AuthController, UsersController, TelegramController],
  providers: [AuthService, UsersService, AdminLimitService, AuthGuard, OtpService, OtpSenderService, TelegramService],
  exports: [AuthService, UsersService, AdminLimitService, AuthGuard, OtpSenderService, TypeOrmModule],
})
export class IdentityModule {}
