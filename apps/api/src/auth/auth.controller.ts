import { Body, Controller, Get, HttpCode, Param, Patch, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Actor } from '../common/actor';
import { CurrentUser, Public } from '../common/decorators';
import { loadEnv } from '../config/env';
import { toPublicUser, User } from '../users/user.entity';
import { clientIp } from './auth.guard';
import { AcceptInviteDto, LoginDto, OtpRequestDto, OtpVerifyDto, RegisterDto, SetPasswordDto } from './auth.dto';
import { OtpPurpose } from './otp.entity';
import { OtpService } from './otp.service';
import { AuthService, IssuedSession } from './auth.service';

export const REFRESH_COOKIE = 's7_refresh';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  private readonly env = loadEnv();

  constructor(
    private readonly auth: AuthService,
    private readonly otp: OtpService,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  private meta(req: Request) {
    return { ip: clientIp(req), userAgent: (req.headers['user-agent'] as string) ?? null };
  }

  private respond(res: Response, s: IssuedSession) {
    res.cookie(REFRESH_COOKIE, s.refreshToken, {
      httpOnly: true,
      secure: this.env.COOKIE_SECURE,
      sameSite: 'lax',
      path: '/api/auth',
      expires: s.refreshExpiresAt,
    });
    return { accessToken: s.accessToken, user: s.user };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.respond(res, await this.auth.login(dto, this.meta(req)));
  }

  @Public()
  // every page load refreshes; the whole centre often shares one Wi-Fi IP. Needs a valid httpOnly cookie anyway.
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try {
      return this.respond(res, await this.auth.refresh(req.cookies?.[REFRESH_COOKIE], this.meta(req)));
    } catch (e) {
      res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
      throw e;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(req.cookies?.[REFRESH_COOKIE]);
    res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
    return { ok: true };
  }

  @ApiBearerAuth()
  @Get('me')
  async me(@CurrentUser() actor: Actor) {
    const user = await this.users.createQueryBuilder('u').addSelect('u.passwordHash').where('u.id = :id', { id: actor.id }).getOneOrFail();
    return { ...toPublicUser(user), hasPassword: !!user.passwordHash, telegramLinked: !!user.telegramChatId };
  }

  @ApiBearerAuth()
  @Patch('me/password')
  changePassword(@CurrentUser() actor: Actor, @Body() dto: SetPasswordDto) {
    return this.auth.changePassword(actor, dto);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('invite/:token')
  inviteInfo(@Param('token') token: string) {
    return this.auth.inviteInfo(token);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('invite/:token/accept')
  @HttpCode(200)
  async accept(@Param('token') token: string, @Body() dto: AcceptInviteDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.respond(res, await this.auth.acceptInvite(token, dto, this.meta(req)));
  }

  // ---------- one-time codes & registration ----------

  /** What the login screen may offer: code login, registration, delivery channels. */
  @Public()
  @Get('options')
  options() {
    return this.otp.options();
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('otp/request')
  @HttpCode(200)
  requestCode(@Body() dto: OtpRequestDto, @Req() req: Request) {
    return this.otp.request(dto.phone, dto.purpose === 'register' ? OtpPurpose.REGISTER : OtpPurpose.LOGIN, this.meta(req));
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('otp/verify')
  @HttpCode(200)
  async verifyCode(@Body() dto: OtpVerifyDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.respond(res, await this.otp.verifyLogin(dto.phone, dto.code, dto.consent, this.meta(req)));
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('register')
  @HttpCode(200)
  async register(@Body() dto: RegisterDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.respond(res, await this.otp.register(dto, this.meta(req)));
  }
}
