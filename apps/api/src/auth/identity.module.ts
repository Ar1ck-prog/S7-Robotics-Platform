import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { loadEnv } from '../config/env';
import { AdminLimitService } from '../users/admin-limit.service';
import { User } from '../users/user.entity';
import { UsersController } from '../users/users.controller';
import { UsersService } from '../users/users.service';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { RefreshToken, UserInvite } from './auth-token.entity';

/** Accounts, sessions, invitations. Global so other modules can inject the User repo & guard deps. */
@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([User, RefreshToken, UserInvite]),
    JwtModule.registerAsync({
      global: true,
      useFactory: () => {
        const env = loadEnv();
        return { secret: env.JWT_ACCESS_SECRET, signOptions: { expiresIn: env.JWT_ACCESS_TTL as any } };
      },
    }),
  ],
  controllers: [AuthController, UsersController],
  providers: [AuthService, UsersService, AdminLimitService, AuthGuard],
  exports: [AuthService, UsersService, AdminLimitService, AuthGuard, TypeOrmModule],
})
export class IdentityModule {}
