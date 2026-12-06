import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Request } from 'express';
import { Repository } from 'typeorm';
import { Actor } from '../common/actor';
import { IS_PUBLIC, ROLES } from '../common/decorators';
import { Role, User, UserStatus } from '../users/user.entity';

export interface AccessPayload {
  sub: string;
  role: Role;
}

export function clientIp(req: Request): string | null {
  const fwd = (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim();
  return (fwd || req.ip || req.socket?.remoteAddress || null)?.slice(0, 64) ?? null;
}

/**
 * Global guard: every route requires a valid access token unless marked @Public().
 * The user row is re-read on each request so blocking takes effect immediately.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    const req = ctx.switchToHttp().getRequest<Request & { user?: Actor }>();
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;

    if (!token) {
      if (isPublic) return true;
      throw new UnauthorizedException('Требуется вход');
    }
    let payload: AccessPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessPayload>(token);
    } catch {
      if (isPublic) return true;
      throw new UnauthorizedException('Сессия истекла, войдите снова');
    }
    const user = await this.users.findOne({ where: { id: payload.sub } });
    if (!user || user.status !== UserStatus.ACTIVE) {
      if (isPublic) return true;
      throw new UnauthorizedException('Аккаунт недоступен');
    }
    req.user = { id: user.id, role: user.role, fullName: user.fullName, phone: user.phone, ip: clientIp(req) };

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, [ctx.getHandler(), ctx.getClass()]);
    if (roles?.length && !roles.includes(user.role)) throw new ForbiddenException('Недостаточно прав');
    return true;
  }
}
