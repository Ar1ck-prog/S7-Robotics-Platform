import { BadRequestException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import { DataSource, IsNull, Not, Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { randomToken, sha256 } from '../common/crypto';
import { isPlaceholderPhone, normalizePhone } from '../common/phone';
import { loadEnv } from '../config/env';
import { SettingsService } from '../settings/settings.service';
import { AdminLimitService } from '../users/admin-limit.service';
import { Role, toPublicUser, User, UserStatus } from '../users/user.entity';
import { AccessPayload } from './auth.guard';
import { AcceptInviteDto, LoginDto, SetPasswordDto } from './auth.dto';
import { InvitePurpose, RefreshToken, UserInvite } from './auth-token.entity';

export interface ClientMeta {
  ip: string | null;
  userAgent: string | null;
}

export interface IssuedSession {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  user: ReturnType<typeof toPublicUser>;
}

const GENERIC_LOGIN_ERROR = 'Неверный логин или пароль';
const REFRESH_REUSE_GRACE_MS = 30_000;

@Injectable()
export class AuthService {
  private readonly env = loadEnv();

  constructor(
    private readonly ds: DataSource,
    private readonly jwt: JwtService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly adminLimit: AdminLimitService,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(RefreshToken) private readonly refreshTokens: Repository<RefreshToken>,
    @InjectRepository(UserInvite) private readonly invites: Repository<UserInvite>,
  ) {}

  static hashPassword(password: string) {
    return argon2.hash(password, { type: argon2.argon2id });
  }

  private findByLogin(login: string) {
    const trimmed = login.trim();
    const qb = this.users.createQueryBuilder('u').addSelect('u.passwordHash');
    if (trimmed.includes('@')) qb.where('lower(u.email) = :email', { email: trimmed.toLowerCase() });
    else {
      const phone = normalizePhone(trimmed);
      if (!phone) return Promise.resolve(null);
      qb.where('u.phone = :phone', { phone });
    }
    return qb.getOne();
  }

  async login(dto: LoginDto, meta: ClientMeta): Promise<IssuedSession> {
    const user = await this.findByLogin(dto.login);
    if (!user || !user.passwordHash) {
      // Spend comparable time to avoid user enumeration by timing.
      await argon2.hash('timing-equalizer').catch(() => undefined);
      throw new UnauthorizedException(GENERIC_LOGIN_ERROR);
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const minutes = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000);
      throw new ForbiddenException(`Слишком много попыток. Попробуйте через ${minutes} мин.`);
    }
    const ok = await argon2.verify(user.passwordHash, dto.password).catch(() => false);
    if (!ok) {
      const maxAttempts = await this.settings.get('auth.maxFailedAttempts');
      const failed = user.failedLoginCount + 1;
      const patch: Partial<User> = { failedLoginCount: failed };
      if (failed >= maxAttempts) {
        const lockMinutes = await this.settings.get('auth.lockMinutes');
        patch.lockedUntil = new Date(Date.now() + lockMinutes * 60000);
        patch.failedLoginCount = 0;
        await this.audit.log({ ...this.asActor(user), ip: meta.ip }, 'auth.locked', 'user', user.id, { failed });
      }
      await this.users.update(user.id, patch);
      throw new UnauthorizedException(GENERIC_LOGIN_ERROR);
    }
    if (user.status === UserStatus.BLOCKED) throw new ForbiddenException('Аккаунт заблокирован. Обратитесь к администратору.');
    if (user.status !== UserStatus.ACTIVE) throw new ForbiddenException('Аккаунт ещё не активирован — откройте ссылку-приглашение.');

    await this.users.update(user.id, { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() });
    await this.audit.log({ ...this.asActor(user), ip: meta.ip }, 'auth.login', 'user', user.id);
    return this.issueSession(user, meta, randomUUID());
  }

  async refresh(rawToken: string | undefined, meta: ClientMeta): Promise<IssuedSession> {
    if (!rawToken) throw new UnauthorizedException('Требуется вход');
    const row = await this.refreshTokens.findOne({ where: { tokenHash: sha256(rawToken) } });
    if (!row) throw new UnauthorizedException('Сессия недействительна');
    if (row.revokedAt) {
      // Two tabs refreshing at the same moment present the same token: tolerate a short grace window.
      const inGrace = row.rotated && Date.now() - row.revokedAt.getTime() < REFRESH_REUSE_GRACE_MS;
      if (!inGrace) {
        // Reuse of a rotated token → possible theft: revoke the whole family.
        await this.refreshTokens.update({ familyId: row.familyId, revokedAt: IsNull() }, { revokedAt: new Date() });
        throw new UnauthorizedException('Сессия недействительна');
      }
    }
    if (row.expiresAt < new Date()) throw new UnauthorizedException('Сессия истекла');
    const user = await this.users.findOne({ where: { id: row.userId } });
    if (!user || user.status !== UserStatus.ACTIVE) throw new UnauthorizedException('Аккаунт недоступен');
    if (!row.revokedAt) await this.refreshTokens.update(row.id, { revokedAt: new Date(), rotated: true });
    return this.issueSession(user, meta, row.familyId);
  }

  async logout(rawToken: string | undefined) {
    if (!rawToken) return;
    const row = await this.refreshTokens.findOne({ where: { tokenHash: sha256(rawToken) } });
    if (row) await this.refreshTokens.update({ familyId: row.familyId, revokedAt: IsNull() }, { revokedAt: new Date() });
  }

  async revokeAllSessions(userId: string) {
    await this.refreshTokens.update({ userId, revokedAt: IsNull() }, { revokedAt: new Date() });
  }

  async issueSession(user: User, meta: ClientMeta, familyId: string): Promise<IssuedSession> {
    const payload: AccessPayload = { sub: user.id, role: user.role };
    const accessToken = await this.jwt.signAsync(payload);
    const refreshToken = randomToken(48);
    const refreshExpiresAt = new Date(Date.now() + this.env.REFRESH_TTL_DAYS * 86400_000);
    await this.refreshTokens.insert({
      userId: user.id,
      tokenHash: sha256(refreshToken),
      familyId,
      expiresAt: refreshExpiresAt,
      userAgent: meta.userAgent?.slice(0, 255) ?? null,
      ip: meta.ip,
    });
    return { accessToken, refreshToken, refreshExpiresAt, user: toPublicUser(user) };
  }

  // ---------- invitations & password reset ----------

  /** Creates a one-time link (72 h by default). Previous unused links of the same purpose are invalidated. */
  async issueInvite(userId: string, purpose: InvitePurpose, actor: Actor) {
    const ttlHours = await this.settings.get('invite.ttlHours');
    const token = randomToken(32);
    await this.invites.update({ userId, purpose, usedAt: IsNull() }, { usedAt: new Date() });
    const expiresAt = new Date(Date.now() + ttlHours * 3600_000);
    await this.invites.insert({ userId, purpose, tokenHash: sha256(token), expiresAt, createdById: actor.id });
    await this.audit.log(actor, purpose === InvitePurpose.INVITE ? 'user.invite' : 'user.password_reset_link', 'user', userId, {
      expiresAt,
    });
    const path = purpose === InvitePurpose.INVITE ? 'invite' : 'reset';
    return { url: `${this.env.APP_URL.replace(/\/$/, '')}/${path}/${token}`, token, expiresAt };
  }

  private async findValidInvite(token: string) {
    const invite = await this.invites.findOne({ where: { tokenHash: sha256(token) }, relations: { user: true } });
    if (!invite || invite.usedAt || invite.expiresAt < new Date() || !invite.user || invite.user.deletedAt) {
      throw new BadRequestException('Ссылка недействительна или устарела. Попросите администратора отправить новую.');
    }
    if (invite.user.status === UserStatus.BLOCKED) throw new ForbiddenException('Аккаунт заблокирован');
    return invite;
  }

  async inviteInfo(token: string) {
    const invite = await this.findValidInvite(token);
    return {
      purpose: invite.purpose,
      fullName: invite.user.fullName,
      role: invite.user.role,
      // a placeholder number is nobody's login: the invitation asks for the real one
      phone: isPlaceholderPhone(invite.user.phone) ? null : invite.user.phone,
      email: invite.user.email,
      needsPhone: invite.purpose === InvitePurpose.INVITE && isPlaceholderPhone(invite.user.phone),
      expiresAt: invite.expiresAt,
      requiresConsent: invite.purpose === InvitePurpose.INVITE && !invite.user.consentAt,
    };
  }

  async acceptInvite(token: string, dto: AcceptInviteDto, meta: ClientMeta): Promise<IssuedSession> {
    const invite = await this.findValidInvite(token);
    const user = invite.user;
    const needsConsent = invite.purpose === InvitePurpose.INVITE && !user.consentAt;
    if (needsConsent && !dto.consent) {
      throw new BadRequestException('Нужно согласие на обработку персональных данных');
    }
    if (user.role === Role.ADMIN && user.status !== UserStatus.ACTIVE) {
      await this.adminLimit.assertCanActivate(user.id);
    }
    // on an invitation the person confirms their own contacts: phone (login) and email
    const contacts: Partial<User> = {};
    if (invite.purpose === InvitePurpose.INVITE) {
      if (dto.phone !== undefined && dto.phone !== '') {
        const phone = normalizePhone(dto.phone);
        if (!phone || isPlaceholderPhone(phone)) throw new BadRequestException('Укажите номер в формате +7 7XX XXX XX XX');
        if (phone !== user.phone) {
          if (await this.users.exists({ where: { phone, id: Not(user.id) } })) throw new BadRequestException('Этот номер уже занят другим аккаунтом');
          contacts.phone = phone;
        }
      } else if (isPlaceholderPhone(user.phone)) {
        throw new BadRequestException('Укажите свой номер телефона — он будет логином');
      }
      if (dto.email !== undefined) {
        const email = dto.email?.trim().toLowerCase() || null;
        if (email && email !== user.email && (await this.users.exists({ where: { email, id: Not(user.id) } })))
          throw new BadRequestException('Этот email уже занят другим аккаунтом');
        contacts.email = email;
      }
    }
    const passwordHash = await AuthService.hashPassword(dto.password);
    await this.ds.transaction(async (m) => {
      await m.update(User, user.id, {
        ...contacts,
        passwordHash,
        status: UserStatus.ACTIVE,
        failedLoginCount: 0,
        lockedUntil: null,
        consentAt: needsConsent ? new Date() : user.consentAt,
      });
      await m.update(UserInvite, invite.id, { usedAt: new Date() });
    });
    await this.revokeAllSessions(user.id);
    const actor = { ...this.asActor(user), ip: meta.ip };
    await this.audit.log(actor, invite.purpose === InvitePurpose.INVITE ? 'user.invite_accepted' : 'user.password_reset', 'user', user.id, {
      changed: Object.keys(contacts),
    });
    const fresh = await this.users.findOneOrFail({ where: { id: user.id } });
    return this.issueSession(fresh, meta, randomUUID());
  }

  /** Changes the password; users who only ever logged in by code set their first password without the current one. */
  async changePassword(actor: Actor, dto: SetPasswordDto) {
    const user = await this.users.createQueryBuilder('u').addSelect('u.passwordHash').where('u.id = :id', { id: actor.id }).getOne();
    if (!user) throw new BadRequestException('Аккаунт не найден');
    if (user.passwordHash && !(await argon2.verify(user.passwordHash, dto.currentPassword ?? '').catch(() => false))) {
      throw new BadRequestException('Текущий пароль указан неверно');
    }
    await this.users.update(user.id, { passwordHash: await AuthService.hashPassword(dto.newPassword) });
    await this.audit.log(actor, user.passwordHash ? 'user.password_changed' : 'user.password_set', 'user', user.id);
    return { ok: true };
  }

  asActor(user: User): Actor {
    return { id: user.id, role: user.role, fullName: user.fullName, phone: user.phone };
  }
}
