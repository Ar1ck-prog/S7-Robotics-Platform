import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes, timingSafeEqual } from 'crypto';
import { Repository } from 'typeorm';
import { AiSecretsService, EncryptedSecret } from '../ai/ai-secrets.service';
import { loadEnv } from '../config/env';
import { CloudApiClient, explainMetaError, MetaApiError } from './cloud-api.client';
import { WhatsAppIntegration } from './whatsapp.entity';

type Patch = { accessToken?: string; phoneNumberId?: string; businessAccountId?: string; appSecret?: string; verifyToken?: string; enabled?: boolean };
type SecretName = 'accessToken' | 'appSecret' | 'verifyToken';
const SECRETS: SecretName[] = ['accessToken', 'appSecret', 'verifyToken'];
const SECRET_COLUMNS = SECRETS.flatMap((p) => [`i.${p}Ciphertext`, `i.${p}Iv`, `i.${p}Tag`]);

/** What the sender needs; only ever held in memory inside the API process. */
export interface WhatsAppRuntime {
  enabled: boolean;
  phoneNumberId: string;
  businessAccountId: string | null;
  graphVersion: string;
  accessToken: string;
}

/** Encrypted Meta Cloud API connection. Secrets are AES-256-GCM (AiSecretsService) and never leave the server. */
@Injectable()
export class WhatsAppIntegrationService {
  constructor(
    @InjectRepository(WhatsAppIntegration) private readonly repo: Repository<WhatsAppIntegration>,
    private readonly secrets: AiSecretsService,
    private readonly cloud: CloudApiClient,
  ) {}

  private async current() {
    const found = await this.repo.createQueryBuilder('i').addSelect(SECRET_COLUMNS).where('i.active = true').getOne();
    return (
      found ??
      this.repo.create({
        active: true,
        enabled: false,
        graphVersion: 'v27.0',
        phoneNumberId: null,
        businessAccountId: null,
        lastCheckedAt: null,
        lastError: null,
      })
    );
  }

  private envelope(i: WhatsAppIntegration, name: SecretName): EncryptedSecret | null {
    const r = i as unknown as Record<string, string | null>;
    const [ciphertext, iv, tag] = [r[`${name}Ciphertext`], r[`${name}Iv`], r[`${name}Tag`]];
    return ciphertext && iv && tag ? { ciphertext, iv, tag, version: 1 } : null;
  }

  private complete(i: WhatsAppIntegration) {
    return !!(i.phoneNumberId && SECRETS.every((s) => this.envelope(i, s)));
  }

  private view(i: WhatsAppIntegration) {
    const env = loadEnv();
    const mask = (v: string | null) => (v ? `••••${v.slice(-4)}` : null);
    return {
      configured: this.complete(i),
      enabled: i.enabled,
      phoneNumberId: mask(i.phoneNumberId),
      businessAccountId: mask(i.businessAccountId),
      hasAccessToken: !!this.envelope(i, 'accessToken'),
      hasAppSecret: !!this.envelope(i, 'appSecret'),
      verifyTokenHint: this.envelope(i, 'verifyToken') ? '••••••••' : null,
      webhookUrl: `${env.APP_URL.replace(/\/$/, '')}/api/whatsapp/webhook`,
      graphVersion: i.graphVersion,
      lastCheckedAt: i.lastCheckedAt,
      lastError: i.lastError,
    };
  }

  async viewCurrent() {
    return this.view(await this.current());
  }

  async update(patch: Patch) {
    const i = await this.current();
    for (const k of ['phoneNumberId', 'businessAccountId'] as const) {
      if (patch[k] === undefined) continue;
      const v = patch[k]?.trim() || null;
      if (v && !/^[0-9]{5,30}$/.test(v)) throw new BadRequestException('Идентификатор Meta должен содержать только цифры');
      i[k] = v;
    }
    for (const name of SECRETS) {
      const value = patch[name];
      if (value === undefined) continue;
      if (value.trim().length < 8 || value.length > 4096) throw new BadRequestException('Некорректный секрет интеграции');
      const s = this.secrets.encrypt(value.trim());
      Object.assign(i, { [`${name}Ciphertext`]: s.ciphertext, [`${name}Iv`]: s.iv, [`${name}Tag`]: s.tag });
    }
    if (patch.enabled !== undefined) i.enabled = patch.enabled;
    if (i.enabled && !this.complete(i)) throw new BadRequestException('Для включения заполните Phone Number ID, Access Token, App Secret и Verify Token');
    return this.view(await this.repo.save(i));
  }

  async disable() {
    const i = await this.current();
    i.enabled = false;
    return this.view(await this.repo.save(i));
  }

  generateVerifyToken() {
    return { verifyToken: randomBytes(32).toString('base64url') };
  }

  async verifyToken(value: string) {
    const s = this.envelope(await this.current(), 'verifyToken');
    if (!s) return false;
    const expected = Buffer.from(this.secrets.decrypt(s));
    const got = Buffer.from(value);
    return expected.length === got.length && timingSafeEqual(expected, got);
  }

  async appSecret() {
    const s = this.envelope(await this.current(), 'appSecret');
    return s ? this.secrets.decrypt(s) : null;
  }

  /** Configured phone number id (for ignoring webhooks of other numbers). */
  async phoneNumberId() {
    return (await this.current()).phoneNumberId;
  }

  /** Decrypted connection for the sender; null when not configured. `enabled` is reported, not enforced here. */
  async runtime(): Promise<WhatsAppRuntime | null> {
    const i = await this.current();
    const token = this.envelope(i, 'accessToken');
    if (!i.phoneNumberId || !token) return null;
    return {
      enabled: i.enabled,
      phoneNumberId: i.phoneNumberId,
      businessAccountId: i.businessAccountId,
      graphVersion: i.graphVersion,
      accessToken: this.secrets.decrypt(token),
    };
  }

  /** Remembers the last Meta failure for the diagnostics card (never a token). */
  async recordError(message: string | null) {
    const i = await this.current();
    if (!i.id) return;
    await this.repo.update(i.id, { lastError: message?.slice(0, 300) ?? null, lastCheckedAt: new Date() });
  }

  /** Manual diagnostics: a real GET to Meta, only when an administrator presses the button. */
  async testConnection() {
    const i = await this.current();
    const rt = await this.runtime();
    if (!rt) throw new BadRequestException('Сначала сохраните Phone Number ID и Access Token');
    const checks: { name: string; ok: boolean; detail: string | null }[] = [
      { name: 'Секреты сохранены', ok: this.complete(i), detail: this.complete(i) ? null : 'Не хватает App Secret или Verify Token: webhook не будет принят' },
      { name: 'Интеграция включена', ok: i.enabled, detail: i.enabled ? null : 'Пока выключена, сообщения не отправляются' },
    ];
    try {
      const info = await this.cloud.phoneInfo(rt.accessToken, rt.graphVersion, rt.phoneNumberId);
      await this.repo.update(i.id, { lastCheckedAt: new Date(), lastError: null });
      checks.unshift({ name: 'Meta API отвечает', ok: true, detail: info.verified_name ?? null });
      return {
        connected: true,
        phoneNumber: info.display_phone_number ?? null,
        verifiedName: info.verified_name ?? null,
        qualityRating: info.quality_rating ?? null,
        checks,
      };
    } catch (e) {
      const err = e instanceof MetaApiError ? e : new MetaApiError('network', 'Не удалось связаться с Meta API', true);
      const message = explainMetaError(err.code) ?? err.message;
      await this.repo.update(i.id, { lastCheckedAt: new Date(), lastError: `${err.code}: ${message}`.slice(0, 300) });
      // a failed check is still a result: the administrator sees which step failed and why
      checks.unshift({ name: 'Meta API отвечает', ok: false, detail: `${message} (код ${err.code})` });
      return { connected: false, phoneNumber: null, verifiedName: null, qualityRating: null, error: `Meta API: ${message} (код ${err.code})`, checks };
    }
  }
}
