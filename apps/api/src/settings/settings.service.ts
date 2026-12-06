import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { Setting } from './setting.entity';
import { PUBLIC_SETTINGS, SETTINGS_DEFAULTS, SettingsKey, SettingsValue, validateSettingValue } from './settings.defaults';

@Injectable()
export class SettingsService {
  private cache = new Map<string, { value: unknown; at: number }>();
  private static readonly TTL_MS = 10_000;

  constructor(
    @InjectRepository(Setting) private readonly repo: Repository<Setting>,
    private readonly audit: AuditService,
  ) {}

  async get<K extends SettingsKey>(key: K): Promise<SettingsValue<K>> {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < SettingsService.TTL_MS) return hit.value as SettingsValue<K>;
    const row = await this.repo.findOne({ where: { key } });
    const value = (row ? row.value : SETTINGS_DEFAULTS[key]) as SettingsValue<K>;
    this.cache.set(key, { value, at: Date.now() });
    return value;
  }

  async getAll(): Promise<Record<SettingsKey, unknown>> {
    const rows = await this.repo.find();
    const out = { ...SETTINGS_DEFAULTS } as Record<SettingsKey, unknown>;
    for (const r of rows) if (r.key in SETTINGS_DEFAULTS) out[r.key as SettingsKey] = r.value;
    return out;
  }

  async getPublic(): Promise<Record<string, unknown>> {
    const rows = await this.repo.find({ where: { key: In(PUBLIC_SETTINGS) } });
    const out: Record<string, unknown> = {};
    for (const k of PUBLIC_SETTINGS) out[k] = SETTINGS_DEFAULTS[k];
    for (const r of rows) out[r.key] = r.value;
    return out;
  }

  async update(patch: Record<string, unknown>, actor: Actor) {
    const errors: string[] = [];
    for (const [key, value] of Object.entries(patch)) {
      if (!(key in SETTINGS_DEFAULTS)) errors.push(`${key}: неизвестная настройка`);
      else {
        const err = validateSettingValue(key as SettingsKey, value);
        if (err) errors.push(`${key}: ${err}`);
      }
    }
    if (errors.length) throw new BadRequestException(errors);

    const before = await this.getAll();
    for (const [key, value] of Object.entries(patch)) {
      await this.repo.save({ key, value: value as object, updatedById: actor.id });
      this.cache.delete(key);
      await this.audit.log(actor, 'settings.update', 'settings', key, {
        before: before[key as SettingsKey],
        after: value,
      });
    }
    return this.getAll();
  }

  clearCache() {
    this.cache.clear();
  }
}
