import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Headers,
  HttpCode,
  Injectable,
  Logger,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { CurrentUser, Public, Roles } from '../common/decorators';
import { loadEnv } from '../config/env';
import { Role, User } from '../users/user.entity';

interface TgUpdate {
  message?: { chat: { id: number }; text?: string; from?: { first_name?: string } };
}

/**
 * Linking a user to the S7 Telegram bot.
 * The profile page opens t.me/<bot>?start=<token>; the bot receives "/start <token>" through the webhook
 * and stores the chat id. From then on login codes and notifications go to Telegram for free.
 * Token = user id + expiry + HMAC (fits Telegram's 64-char start parameter), valid 15 minutes.
 */
@Injectable()
export class TelegramService {
  private readonly log = new Logger('Telegram');
  private readonly env = loadEnv();

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly audit: AuditService,
  ) {}

  get enabled() {
    return !!(this.env.TELEGRAM_BOT_TOKEN && this.env.TELEGRAM_BOT_NAME);
  }

  private sign(payload: string) {
    return createHmac('sha256', `${this.env.JWT_ACCESS_SECRET}:tg`).update(payload).digest('base64url').slice(0, 16);
  }

  linkToken(userId: string) {
    const exp = Math.floor(Date.now() / 1000 + 15 * 60).toString(36);
    const payload = `${userId.replace(/-/g, '')}_${exp}`;
    return `${payload}_${this.sign(payload)}`;
  }

  parseToken(token: string): string | null {
    const m = /^([0-9a-f]{32})_([0-9a-z]+)_([\w-]{16})$/.exec(token);
    if (!m) return null;
    const payload = `${m[1]}_${m[2]}`;
    const a = Buffer.from(this.sign(payload));
    const b = Buffer.from(m[3]);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    if (parseInt(m[2], 36) * 1000 < Date.now()) return null;
    const h = m[1];
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }

  async send(chatId: number | string, text: string) {
    if (!this.env.TELEGRAM_BOT_TOKEN) return;
    await fetch(`https://api.telegram.org/bot${this.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
      signal: AbortSignal.timeout(8000),
    }).catch((e) => this.log.warn(`send failed: ${(e as Error).message}`));
  }

  async handle(update: TgUpdate) {
    const msg = update.message;
    if (!msg?.text) return;
    const chatId = String(msg.chat.id);
    const [cmd, arg] = msg.text.trim().split(/\s+/, 2);
    if (cmd === '/start' && arg) {
      const userId = this.parseToken(arg);
      const user = userId ? await this.users.findOne({ where: { id: userId } }) : null;
      if (!user) return this.send(chatId, 'Ссылка устарела. Откройте профиль на платформе S7 Robotics и нажмите «Подключить Telegram» ещё раз.');
      // one chat ↔ one account
      await this.users.update({ telegramChatId: chatId }, { telegramChatId: null });
      await this.users.update(user.id, { telegramChatId: chatId });
      await this.audit.log({ id: user.id, role: user.role, fullName: user.fullName, phone: user.phone }, 'user.telegram_linked', 'user', user.id);
      return this.send(chatId, `Готово, ${user.fullName.split(' ')[0]}! Сюда будут приходить коды для входа и уведомления S7 Robotics.`);
    }
    if (cmd === '/stop') {
      await this.users.update({ telegramChatId: chatId }, { telegramChatId: null });
      return this.send(chatId, 'Telegram отключён. Коды будут приходить по SMS.');
    }
    return this.send(
      chatId,
      'Это бот платформы S7 Robotics. Чтобы подключить уведомления, откройте свой профиль на платформе и нажмите «Подключить Telegram».',
    );
  }

  async setupWebhook() {
    if (!this.env.TELEGRAM_BOT_TOKEN) throw new ServiceUnavailableException('TELEGRAM_BOT_TOKEN не задан');
    const url = `${this.env.APP_URL.replace(/\/$/, '')}/api/telegram/webhook`;
    const res = await fetch(`https://api.telegram.org/bot${this.env.TELEGRAM_BOT_TOKEN}/setWebhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url, secret_token: this.env.TELEGRAM_WEBHOOK_SECRET, allowed_updates: ['message'] }),
    });
    const json = (await res.json()) as { ok: boolean; description?: string };
    if (!json.ok) throw new BadRequestException(json.description ?? 'Telegram отклонил запрос');
    return { ok: true, url };
  }
}

@ApiTags('telegram')
@Controller('telegram')
export class TelegramController {
  private readonly env = loadEnv();

  constructor(
    private readonly tg: TelegramService,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  /** Personal deep link to the bot (valid 15 minutes). */
  @ApiBearerAuth()
  @Post('link')
  @HttpCode(200)
  link(@CurrentUser() actor: Actor) {
    if (!this.tg.enabled) throw new ServiceUnavailableException('Telegram-бот ещё не подключён администратором');
    return { url: `https://t.me/${this.env.TELEGRAM_BOT_NAME}?start=${this.tg.linkToken(actor.id)}` };
  }

  @ApiBearerAuth()
  @Delete('link')
  async unlink(@CurrentUser() actor: Actor) {
    await this.users.update(actor.id, { telegramChatId: null });
    return { ok: true };
  }

  @ApiBearerAuth()
  @Roles(Role.ADMIN)
  @Post('setup')
  setup() {
    return this.tg.setupWebhook();
  }

  @Public()
  @ApiExcludeEndpoint()
  @Post('webhook')
  @HttpCode(200)
  async webhook(@Headers('x-telegram-bot-api-secret-token') secret: string | undefined, @Body() update: TgUpdate) {
    const expected = this.env.TELEGRAM_WEBHOOK_SECRET;
    if (!expected || secret !== expected) throw new ForbiddenException();
    await this.tg.handle(update);
    return { ok: true };
  }
}
