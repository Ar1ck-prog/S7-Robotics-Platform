import { Injectable, Logger } from '@nestjs/common';
import { loadEnv } from '../config/env';

export type OtpChannel = 'telegram' | 'sms' | 'console';

/**
 * Delivers one-time codes. Channel order:
 *   1. Telegram — when the user linked the S7 bot (free, instant);
 *   2. SMS — when SMS_PROVIDER is configured (Mobizon or SMSC.kz);
 *   3. console — development only: the code is written to the API log (and echoed to the UI if OTP_DEV_ECHO).
 * Switching providers is a matter of .env values, no code changes.
 */
@Injectable()
export class OtpSenderService {
  private readonly log = new Logger('OTP');
  private readonly env = loadEnv();

  /** Channels that can reach a phone right now (used by the login screen to decide whether to offer code login). */
  available(): OtpChannel[] {
    const list: OtpChannel[] = [];
    if (this.env.TELEGRAM_BOT_TOKEN) list.push('telegram');
    if (this.env.SMS_PROVIDER !== 'none') list.push('sms');
    if (this.env.NODE_ENV !== 'production') list.push('console');
    return list;
  }

  /** True when any phone can receive a code (SMS or dev console). Telegram alone reaches only linked users. */
  canReachAnyPhone() {
    return this.env.SMS_PROVIDER !== 'none' || this.env.NODE_ENV !== 'production';
  }

  get devEcho() {
    return this.env.NODE_ENV !== 'production' && this.env.OTP_DEV_ECHO;
  }

  async send(phone: string, code: string, telegramChatId?: string | null): Promise<OtpChannel> {
    const text = `S7 Robotics: код для входа ${code}. Никому его не сообщайте.`;
    if (telegramChatId && this.env.TELEGRAM_BOT_TOKEN) {
      try {
        await this.telegram(telegramChatId, text);
        return 'telegram';
      } catch (e) {
        this.log.warn(`telegram failed, falling back: ${(e as Error).message}`);
      }
    }
    if (this.env.SMS_PROVIDER !== 'none') {
      await this.sms(phone, text);
      return 'sms';
    }
    if (this.env.NODE_ENV === 'production') throw new Error('Нет канала доставки кода');
    this.log.log(`code for ${phone}: ${code}`);
    return 'console';
  }

  private async telegram(chatId: string, text: string) {
    const res = await fetch(`https://api.telegram.org/bot${this.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`telegram ${res.status}`);
  }

  private async sms(phone: string, text: string) {
    const recipient = phone.replace(/\D/g, '');
    let res: Response;
    if (this.env.SMS_PROVIDER === 'mobizon') {
      const url = new URL(`https://${this.env.SMS_API_HOST ?? 'api.mobizon.kz'}/service/message/sendsmsmessage`);
      url.searchParams.set('output', 'json');
      url.searchParams.set('api', 'v1');
      url.searchParams.set('apiKey', this.env.SMS_API_KEY ?? '');
      const body = new URLSearchParams({ recipient, text });
      if (this.env.SMS_SENDER) body.set('from', this.env.SMS_SENDER);
      res = await fetch(url, { method: 'POST', body, signal: AbortSignal.timeout(10_000) });
      const json = (await res.json().catch(() => ({}))) as { code?: number; message?: string };
      if (!res.ok || json.code !== 0) throw new Error(`mobizon: ${json.message ?? res.status}`);
      return;
    }
    // SMSC.kz
    const body = new URLSearchParams({
      login: this.env.SMS_LOGIN ?? '',
      psw: this.env.SMS_PASSWORD ?? '',
      phones: recipient,
      mes: text,
      fmt: '3',
      charset: 'utf-8',
    });
    if (this.env.SMS_SENDER) body.set('sender', this.env.SMS_SENDER);
    res = await fetch('https://smsc.kz/sys/send.php', { method: 'POST', body, signal: AbortSignal.timeout(10_000) });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok || json.error) throw new Error(`smsc: ${json.error ?? res.status}`);
  }
}
