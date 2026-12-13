import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AiProvider, AiProviderConfig } from './ai-provider-config.entity';
import { AiSecretsService } from './ai-secrets.service';

type ConfigPatch = { apiKey?: string; model?: string | null; enabled?: boolean };

@Injectable()
export class AiProviderConfigService {
  constructor(
    @InjectRepository(AiProviderConfig) private readonly repo: Repository<AiProviderConfig>,
    private readonly secrets: AiSecretsService,
  ) {}

  /** Explicitly select secret metadata internally; it is never returned to HTTP clients. */
  private withSecret(provider?: AiProvider) {
    const qb = this.repo.createQueryBuilder('config').addSelect(['config.secretCiphertext', 'config.secretIv', 'config.secretTag']);
    return provider ? qb.where('config.provider = :provider', { provider }) : qb;
  }

  private view(c: AiProviderConfig) {
    return {
      provider: c.provider,
      model: c.model,
      enabled: c.enabled,
      hasApiKey: !!c.secretCiphertext,
      apiKeyMasked: c.secretCiphertext ? '••••••••' : null,
      lastCheckedAt: c.lastCheckedAt,
      lastError: c.lastError,
      updatedAt: c.updatedAt,
    };
  }

  async list() {
    const configs = await this.withSecret().getMany();
    const byProvider = new Map(configs.map((c) => [c.provider, c]));
    return Object.values(AiProvider).map((provider) => {
      const config = byProvider.get(provider);
      return config
        ? this.view(config)
        : { provider, model: null, enabled: false, hasApiKey: false, apiKeyMasked: null, lastCheckedAt: null, lastError: null, updatedAt: null };
    });
  }

  async update(provider: AiProvider, patch: ConfigPatch) {
    if (patch.apiKey !== undefined && (patch.apiKey.trim().length < 8 || patch.apiKey.length > 2000)) throw new BadRequestException('Некорректный API-ключ');
    if (patch.model !== undefined && patch.model !== null && (patch.model.trim().length < 1 || patch.model.length > 120))
      throw new BadRequestException('Некорректная модель');
    const config =
      (await this.withSecret(provider).getOne()) ?? this.repo.create({ provider, model: null, enabled: false, lastCheckedAt: null, lastError: null });
    if (patch.apiKey !== undefined) {
      const secret = this.secrets.encrypt(patch.apiKey.trim());
      config.secretCiphertext = secret.ciphertext;
      config.secretIv = secret.iv;
      config.secretTag = secret.tag;
      config.secretVersion = secret.version;
      config.lastError = null;
    }
    if (patch.model !== undefined) config.model = patch.model?.trim() || null;
    if (patch.enabled !== undefined) config.enabled = patch.enabled;
    return this.view(await this.repo.save(config));
  }

  async removeApiKey(provider: AiProvider) {
    const config = await this.withSecret(provider).getOne();
    if (!config) throw new NotFoundException('AI-провайдер не настроен');
    config.secretCiphertext = null;
    config.secretIv = null;
    config.secretTag = null;
    config.enabled = false;
    config.lastCheckedAt = null;
    config.lastError = null;
    return this.view(await this.repo.save(config));
  }

  /**
   * Server-side only: decrypted key of an enabled provider, or null. Never return this from a controller,
   * never log it, never put it into Settings or audit.
   */
  async runtime(provider: AiProvider): Promise<{ apiKey: string; model: string | null } | null> {
    const config = await this.withSecret(provider).getOne();
    if (!config?.enabled || !config.secretCiphertext || !config.secretIv || !config.secretTag) return null;
    const apiKey = this.secrets.decrypt({ ciphertext: config.secretCiphertext, iv: config.secretIv, tag: config.secretTag, version: config.secretVersion });
    return { apiKey, model: config.model };
  }

  /** Remembers the outcome of the last real call for the settings screen (a short message, never the key). */
  async recordResult(provider: AiProvider, error: string | null) {
    await this.repo.update({ provider }, { lastCheckedAt: new Date(), lastError: error ? error.slice(0, 300) : null });
  }
}
