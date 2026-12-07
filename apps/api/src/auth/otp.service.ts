import { BadRequestException, ForbiddenException, HttpException, HttpStatus, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { DataSource, IsNull, MoreThan, Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { normalizePhone } from '../common/phone';
import { loadEnv } from '../config/env';
import { Lead, LeadStatus } from '../leads/lead.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';
import { AdminLimitService } from '../users/admin-limit.service';
import { Role, User, UserStatus } from '../users/user.entity';
import { ClientMeta, AuthService, IssuedSession } from './auth.service';
import { OtpCode, OtpPurpose } from './otp.entity';
import { OtpSenderService } from './otp-sender.service';

export interface OtpRequestResult {
  /** where the code went */
  channel: 'telegram' | 'sms' | 'console';
  /** seconds before another code may be requested */
  resendIn: number;
  expiresIn: number;
  /** development only */
  devCode?: string;
}

export interface RegisterInput {
  phone: string;
  code: string;
  fullName: string;
  childName?: string;
  childAge?: number;
  consent: boolean;
}

/**
 * Login and parent self-registration by one-time code.
 *
 * Login: any active account (and invited accounts — the code proves the phone, so it activates them).
 * Registration: only parents. If an admin already created the parent (same phone), the account is activated;
 * otherwise a parent account + a «new» lead are created and admins are notified.
 */
@Injectable()
export class OtpService {
  private readonly env = loadEnv();

  constructor(
    private readonly ds: DataSource,
    private readonly settings: SettingsService,
    private readonly sender: OtpSenderService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
    private readonly adminLimit: AdminLimitService,
    private readonly notifications: NotificationsService,
    @InjectRepository(OtpCode) private readonly codes: Repository<OtpCode>,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  private hash(phone: string, code: string) {
    return createHmac('sha256', `${this.env.JWT_ACCESS_SECRET}:otp`).update(`${phone}:${code}`).digest('hex');
  }

  private phoneOrThrow(raw: string) {
    const phone = normalizePhone(raw);
    if (!phone) throw new BadRequestException('Введите номер в формате +7 7XX XXX XX XX');
    return phone;
  }

  async options() {
    const [otpEnabled, registrationEnabled] = await Promise.all([this.settings.get('auth.otpEnabled'), this.settings.get('auth.registrationEnabled')]);
    const otp = otpEnabled && this.sender.canReachAnyPhone();
    return {
      otp,
      registration: registrationEnabled && otp,
      channels: this.sender.available(),
      telegramBot: this.env.TELEGRAM_BOT_NAME ?? null,
    };
  }

  async request(rawPhone: string, purpose: OtpPurpose, meta: ClientMeta): Promise<OtpRequestResult & { registered: boolean }> {
    const opts = await this.options();
    if (!opts.otp) throw new ServiceUnavailableException('Вход по коду пока не настроен. Войдите по паролю.');
    if (purpose === OtpPurpose.REGISTER && !opts.registration) throw new ForbiddenException('Регистрация отключена. Обратитесь в центр.');
    const phone = this.phoneOrThrow(rawPhone);
    const user = await this.users.findOne({ where: { phone } });

    if (purpose === OtpPurpose.LOGIN && !user) {
      // Parents can self-register, so revealing "no account" is acceptable and spares a code that would never work.
      throw new HttpException({ statusCode: 404, message: 'Аккаунт с этим номером не найден', registered: false }, HttpStatus.NOT_FOUND);
    }
    if (user?.status === UserStatus.BLOCKED) throw new ForbiddenException('Аккаунт заблокирован. Обратитесь к администратору.');
    if (purpose === OtpPurpose.REGISTER && user && (user.role !== Role.PARENT || user.status === UserStatus.ACTIVE)) {
      throw new HttpException({ statusCode: 409, message: 'Этот номер уже зарегистрирован — войдите', registered: true }, HttpStatus.CONFLICT);
    }

    const [ttlMin, resendSec, maxPerHour] = await Promise.all([
      this.settings.get('auth.otpTtlMinutes'),
      this.settings.get('auth.otpResendSeconds'),
      this.settings.get('auth.otpMaxPerHour'),
    ]);
    const last = await this.codes.findOne({ where: { phone }, order: { createdAt: 'DESC' } });
    if (last) {
      const wait = Math.ceil(resendSec - (Date.now() - last.createdAt.getTime()) / 1000);
      if (wait > 0) throw new HttpException({ statusCode: 429, message: `Новый код можно запросить через ${wait} с`, resendIn: wait }, 429);
    }
    const hourCount = await this.codes.count({ where: { phone, createdAt: MoreThan(new Date(Date.now() - 3600_000)) } });
    if (hourCount >= maxPerHour) throw new HttpException('Слишком много кодов за час. Попробуйте позже или войдите по паролю.', 429);

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    // invalidate older codes of this phone
    await this.codes.update({ phone, consumedAt: IsNull() }, { consumedAt: new Date() });
    let channel: OtpRequestResult['channel'];
    try {
      channel = await this.sender.send(phone, code, user?.telegramChatId);
    } catch (e) {
      throw new ServiceUnavailableException(`Не удалось отправить код: ${(e as Error).message}`);
    }
    await this.codes.insert({ phone, purpose, codeHash: this.hash(phone, code), expiresAt: new Date(Date.now() + ttlMin * 60_000), channel, ip: meta.ip });
    return {
      channel,
      resendIn: resendSec,
      expiresIn: ttlMin * 60,
      registered: !!user && user.status === UserStatus.ACTIVE,
      ...(this.sender.devEcho ? { devCode: code } : {}),
    };
  }

  /** Checks the code; on success the code is consumed. Wrong codes count attempts. */
  private async consume(phone: string, code: string, purpose: OtpPurpose) {
    const maxAttempts = await this.settings.get('auth.otpMaxAttempts');
    const row = await this.codes.findOne({ where: { phone, consumedAt: IsNull() }, order: { createdAt: 'DESC' } });
    if (!row || row.expiresAt < new Date() || row.purpose !== purpose) throw new BadRequestException('Код устарел — запросите новый');
    if (row.attempts >= maxAttempts) throw new BadRequestException('Слишком много попыток — запросите новый код');
    const expected = Buffer.from(row.codeHash, 'hex');
    const actual = Buffer.from(this.hash(phone, code.replace(/\D/g, '')), 'hex');
    if (!timingSafeEqual(expected, actual)) {
      await this.codes.increment({ id: row.id }, 'attempts', 1);
      const left = maxAttempts - row.attempts - 1;
      throw new BadRequestException(left > 0 ? `Неверный код. Осталось попыток: ${left}` : 'Неверный код. Запросите новый');
    }
    // atomic: a code can be used once even with parallel requests
    const res = await this.codes.update({ id: row.id, consumedAt: IsNull() }, { consumedAt: new Date() });
    if (!res.affected) throw new BadRequestException('Код уже использован');
  }

  async verifyLogin(rawPhone: string, code: string, consent: boolean | undefined, meta: ClientMeta): Promise<IssuedSession> {
    const phone = this.phoneOrThrow(rawPhone);
    const user = await this.users.findOne({ where: { phone } });
    if (!user) throw new BadRequestException('Аккаунт не найден');
    if (user.status === UserStatus.BLOCKED) throw new ForbiddenException('Аккаунт заблокирован. Обратитесь к администратору.');
    const needsConsent = !user.consentAt;
    if (needsConsent && !consent) {
      // checked before consuming the code, so the user can tick the box and resend the same code
      throw new HttpException({ statusCode: 428, message: 'Подтвердите согласие на обработку персональных данных', consentRequired: true }, 428);
    }
    if (user.role === Role.ADMIN && user.status !== UserStatus.ACTIVE) await this.adminLimit.assertCanActivate(user.id);
    await this.consume(phone, code, OtpPurpose.LOGIN);
    const activated = user.status === UserStatus.INVITED;
    await this.users.update(user.id, {
      status: UserStatus.ACTIVE,
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: new Date(),
      consentAt: user.consentAt ?? new Date(),
    });
    const actor = { ...this.auth.asActor(user), ip: meta.ip };
    await this.audit.log(actor, activated ? 'auth.activated_by_code' : 'auth.login_code', 'user', user.id);
    return this.auth.issueSession(await this.users.findOneOrFail({ where: { id: user.id } }), meta, randomUUID());
  }

  async register(input: RegisterInput, meta: ClientMeta): Promise<IssuedSession> {
    const opts = await this.options();
    if (!opts.registration) throw new ForbiddenException('Регистрация отключена. Обратитесь в центр.');
    if (!input.consent) throw new BadRequestException('Нужно согласие на обработку персональных данных');
    const phone = this.phoneOrThrow(input.phone);
    const existing = await this.users.findOne({ where: { phone } });
    if (existing && (existing.role !== Role.PARENT || existing.status === UserStatus.ACTIVE)) {
      throw new HttpException({ statusCode: 409, message: 'Этот номер уже зарегистрирован — войдите', registered: true }, HttpStatus.CONFLICT);
    }
    if (existing?.status === UserStatus.BLOCKED) throw new ForbiddenException('Аккаунт заблокирован. Обратитесь к администратору.');
    await this.consume(phone, input.code, OtpPurpose.REGISTER);

    const fullName = input.fullName.trim().replace(/\s+/g, ' ');
    let userId: string;
    let lead: Lead | null = null;
    await this.ds.transaction(async (m) => {
      if (existing) {
        // The centre already added this parent: just activate, keep the name the admin entered.
        await m.update(User, existing.id, { status: UserStatus.ACTIVE, consentAt: new Date(), lastLoginAt: new Date() });
        userId = existing.id;
      } else {
        const user = await m.save(
          User,
          m.create(User, { role: Role.PARENT, fullName, phone, status: UserStatus.ACTIVE, consentAt: new Date(), lastLoginAt: new Date() }),
        );
        userId = user.id;
        lead = await m.save(
          Lead,
          m.create(Lead, {
            name: fullName,
            phone,
            childName: input.childName?.trim() || null,
            childAge: input.childAge ?? null,
            source: 'Регистрация в приложении',
            status: LeadStatus.NEW,
            userId: user.id,
            statusChangedAt: new Date(),
          }),
        );
      }
    });
    const user = await this.users.findOneOrFail({ where: { id: userId! } });
    await this.audit.log({ ...this.auth.asActor(user), ip: meta.ip }, existing ? 'auth.activated_by_code' : 'auth.registered', 'user', user.id);
    if (lead) {
      const l = lead as Lead;
      await this.notifications.notifyAdmins({
        type: 'lead.new',
        title: 'Новая регистрация родителя',
        body: `${l.name}, ${phone}${l.childName ? ` · ребёнок: ${l.childName}${l.childAge ? `, ${l.childAge} лет` : ''}` : ''}`,
        link: '/admin/leads',
        dedupKey: `lead:${l.id}`,
      });
    }
    return this.auth.issueSession(user, meta, randomUUID());
  }
}
