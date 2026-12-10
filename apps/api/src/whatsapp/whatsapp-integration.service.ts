import { BadRequestException, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { randomBytes, timingSafeEqual } from "crypto";
import { Repository } from "typeorm";
import { AiSecretsService, EncryptedSecret } from "../ai/ai-secrets.service";
import { loadEnv } from "../config/env";
import { WhatsAppIntegration } from "./whatsapp.entity";

type Patch = { accessToken?: string; phoneNumberId?: string; businessAccountId?: string; appSecret?: string; verifyToken?: string; enabled?: boolean };
type SecretName = "accessToken" | "appSecret" | "verifyToken";

@Injectable()
export class WhatsAppIntegrationService {
  constructor(@InjectRepository(WhatsAppIntegration) private readonly repo: Repository<WhatsAppIntegration>, private readonly secrets: AiSecretsService) {}
  private query() { return this.repo.createQueryBuilder("i").addSelect(["i.accessTokenCiphertext", "i.accessTokenIv", "i.accessTokenTag", "i.appSecretCiphertext", "i.appSecretIv", "i.appSecretTag", "i.verifyTokenCiphertext", "i.verifyTokenIv", "i.verifyTokenTag"]).where("i.active = true"); }
  private async current() { return (await this.query().getOne()) ?? this.repo.create({ active: true, enabled: false, graphVersion: "v27.0", phoneNumberId: null, businessAccountId: null, lastCheckedAt: null, lastError: null }); }
  private envelope(i: WhatsAppIntegration, name: SecretName): EncryptedSecret | null { const p = name as string; const ciphertext = (i as any)[`${p}Ciphertext`]; const iv = (i as any)[`${p}Iv`]; const tag = (i as any)[`${p}Tag`]; return ciphertext && iv && tag ? { ciphertext, iv, tag, version: 1 } : null; }
  private view(i: WhatsAppIntegration) { const env = loadEnv(); return { configured: !!(i.phoneNumberId && this.envelope(i, "accessToken") && this.envelope(i, "appSecret") && this.envelope(i, "verifyToken")), enabled: i.enabled, phoneNumberId: i.phoneNumberId ? `••••${i.phoneNumberId.slice(-4)}` : null, businessAccountId: i.businessAccountId ? `••••${i.businessAccountId.slice(-4)}` : null, hasAccessToken: !!this.envelope(i, "accessToken"), hasAppSecret: !!this.envelope(i, "appSecret"), verifyTokenHint: this.envelope(i, "verifyToken") ? "••••••••" : null, webhookUrl: `${env.APP_URL.replace(/\/$/, "")}/api/whatsapp/webhook`, graphVersion: i.graphVersion, lastCheckedAt: i.lastCheckedAt, lastError: i.lastError }; }
  async viewCurrent() { return this.view(await this.current()); }
  async update(patch: Patch) { const i = await this.current(); for (const k of ["phoneNumberId", "businessAccountId"] as const) if (patch[k] !== undefined) { const v = patch[k]?.trim() || null; if (v && !/^[0-9]+$/.test(v)) throw new BadRequestException("Идентификатор Meta должен содержать только цифры"); i[k] = v; } for (const name of ["accessToken", "appSecret", "verifyToken"] as const) { const value = patch[name]; if (value !== undefined) { if (value.trim().length < 8 || value.length > 4096) throw new BadRequestException("Некорректный секрет интеграции"); const s = this.secrets.encrypt(value.trim()); (i as any)[`${name}Ciphertext`] = s.ciphertext; (i as any)[`${name}Iv`] = s.iv; (i as any)[`${name}Tag`] = s.tag; } } if (patch.enabled !== undefined) i.enabled = patch.enabled; if (i.enabled && !(i.phoneNumberId && this.envelope(i, "accessToken") && this.envelope(i, "appSecret") && this.envelope(i, "verifyToken"))) throw new BadRequestException("Для включения заполните все параметры WhatsApp"); return this.view(await this.repo.save(i)); }
  async disable() { const i = await this.current(); i.enabled = false; return this.view(await this.repo.save(i)); }
  async generateVerifyToken() { return randomBytes(32).toString("base64url"); }
  async verifyToken(value: string) { const i = await this.current(); const s = this.envelope(i, "verifyToken"); if (!s) return false; const expected = Buffer.from(this.secrets.decrypt(s)); const got = Buffer.from(value); return expected.length === got.length && timingSafeEqual(expected, got); }
  async appSecret() { const i = await this.current(); const s = this.envelope(i, "appSecret"); return s ? this.secrets.decrypt(s) : null; }
  async testConnection() { const i = await this.current(); const token = this.envelope(i, "accessToken"); if (!i.phoneNumberId || !token) throw new BadRequestException("Сначала сохраните Phone Number ID и Access Token"); try { const r = await fetch(`https://graph.facebook.com/${i.graphVersion}/${i.phoneNumberId}?fields=id,display_phone_number,verified_name`, { headers: { Authorization: `Bearer ${this.secrets.decrypt(token)}` } }); const data = await r.json() as any; i.lastCheckedAt = new Date(); i.lastError = r.ok ? null : String(data?.error?.message ?? "Meta API error").slice(0, 300); await this.repo.save(i); if (!r.ok) throw new ServiceUnavailableException(i.lastError); return { connected: true, phoneNumber: data.display_phone_number ?? null, verifiedName: data.verified_name ?? null }; } catch (e) { if (e instanceof ServiceUnavailableException) throw e; i.lastCheckedAt = new Date(); i.lastError = "Не удалось связаться с Meta API"; await this.repo.save(i); throw new ServiceUnavailableException(i.lastError); }
  }
}
