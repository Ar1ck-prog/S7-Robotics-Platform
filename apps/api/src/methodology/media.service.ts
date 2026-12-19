import { ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import sharp from 'sharp';
import { DataSource } from 'typeorm';
import { Actor } from '../common/actor';
import { loadEnv } from '../config/env';
import { SettingsService } from '../settings/settings.service';
import { StorageService } from '../storage/storage.service';
import { Role, User, UserStatus } from '../users/user.entity';
import { MethodologyAccessService } from './methodology-access.service';
import { MaterialKind, MaterialStatus } from './methodology.entities';
import { isAdminRole } from '../users/user.entity';

interface PageToken {
  t: 'p';
  m: string; // material
  p: number; // page
  u: string; // user
  g: string | null; // group lesson
}
interface PlaylistToken {
  t: 'v';
  m: string;
  u: string;
  g: string | null;
}
interface SegmentToken {
  t: 's';
  m: string;
  u: string;
  f: string; // segment file
}

const esc = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);

/**
 * Protected delivery of methodology:
 *  - the client gets URLs carrying a signed token valid MEDIA_TOKEN_TTL_SECONDS (default 60 s), bound to user+material+page;
 *  - every page is rendered with a personal watermark (name · phone · date/time) on the server;
 *  - responses are `no-store`; the original file is never served here.
 */
@Injectable()
export class MediaService {
  private readonly env = loadEnv();
  private readonly secret = `${this.env.JWT_ACCESS_SECRET}:media`;
  /**
   * Rendered watermark layers, keyed by size + text. The text carries the minute, so a key lives about a minute;
   * drawing the SVG pattern was the slowest step, and a lesson's pages share one size.
   */
  private readonly overlays = new Map<string, Promise<Buffer>>();

  constructor(
    private readonly ds: DataSource,
    private readonly jwt: JwtService,
    private readonly storage: StorageService,
    private readonly settings: SettingsService,
    private readonly access: MethodologyAccessService,
  ) {}

  private sign(payload: object, ttlSeconds = this.env.MEDIA_TOKEN_TTL_SECONDS) {
    return this.jwt.signAsync(payload, { secret: this.secret, expiresIn: ttlSeconds });
  }

  private async verify<T>(token: string): Promise<T> {
    try {
      return await this.jwt.verifyAsync<T & object>(token, { secret: this.secret });
    } catch {
      throw new UnauthorizedException('Ссылка устарела — обновите страницу');
    }
  }

  /** Called by the viewer: returns fresh short-lived URLs for all pages (or the HLS playlist). */
  async session(actor: Actor, materialId: string, groupLessonId?: string) {
    const { material, groupLessonId: gl } = await this.access.assertMaterial(actor, materialId, groupLessonId);
    if (material.status !== MaterialStatus.READY) return { materialId, kind: material.kind, status: material.status, pages: 0, urls: [], ttl: 0 };
    const ttl = this.env.MEDIA_TOKEN_TTL_SECONDS;
    if (material.kind === MaterialKind.VIDEO) {
      const token = await this.sign({ t: 'v', m: material.id, u: actor.id, g: gl } satisfies PlaylistToken);
      return {
        materialId,
        kind: material.kind,
        status: material.status,
        pages: 0,
        urls: [],
        hls: `/api/media/v/${token}/index.m3u8`,
        ttl,
        expiresAt: Date.now() + ttl * 1000,
      };
    }
    const urls = await Promise.all(
      Array.from({ length: material.pages }, (_, i) =>
        this.sign({ t: 'p', m: material.id, p: i + 1, u: actor.id, g: gl } satisfies PageToken).then((tk) => `/api/media/p/${tk}`),
      ),
    );
    return { materialId, kind: material.kind, status: material.status, pages: material.pages, urls, ttl, expiresAt: Date.now() + ttl * 1000 };
  }

  /** Re-checks the user on every request: a blocked mentor loses access immediately. */
  private async actorFor(userId: string): Promise<Actor> {
    const u = await this.ds.getRepository(User).findOne({ where: { id: userId } });
    if (!u || u.status !== UserStatus.ACTIVE) throw new ForbiddenException('Аккаунт недоступен');
    return { id: u.id, role: u.role, fullName: u.fullName, phone: u.phone };
  }

  async page(token: string, ip: string | null) {
    const t = await this.verify<PageToken>(token);
    if (t.t !== 'p') throw new UnauthorizedException();
    const actor = await this.actorFor(t.u);
    const { material } = await this.access.assertMaterial(actor, t.m, t.g);
    this.access.readyMaterialOrThrow(material);
    if (t.p < 1 || t.p > material.pages) throw new NotFoundException();
    const [src] = await Promise.all([
      this.storage.getBuffer(`${material.outputPrefix}/p/${t.p}.webp`),
      this.access.logView(actor, material.id, t.g, t.p, ip),
    ]);
    return this.watermark(src, actor);
  }

  async playlist(token: string, ip: string | null) {
    const t = await this.verify<PlaylistToken>(token);
    if (t.t !== 'v') throw new UnauthorizedException();
    const actor = await this.actorFor(t.u);
    const { material } = await this.access.assertMaterial(actor, t.m, t.g);
    this.access.readyMaterialOrThrow(material);
    const raw = (await this.storage.getBuffer(`${material.outputPrefix}/hls/index.m3u8`)).toString('utf8');
    const total = [...raw.matchAll(/#EXTINF:([\d.]+)/g)].reduce((s, m) => s + Number(m[1]), 0);
    // segment links must outlive playback, but stay bound to this user and material
    const segTtl = Math.ceil(total) + 600;
    const lines = await Promise.all(
      raw.split('\n').map(async (line) => {
        const l = line.trim();
        if (!l || l.startsWith('#')) return line;
        const tk = await this.sign({ t: 's', m: material.id, u: actor.id, f: l.replace(/[^\w.-]/g, '') } satisfies SegmentToken, segTtl);
        return `/api/media/s/${tk}`;
      }),
    );
    await this.access.logView(actor, material.id, t.g, null, ip);
    return lines.join('\n');
  }

  async segment(token: string) {
    const t = await this.verify<SegmentToken>(token);
    if (t.t !== 's') throw new UnauthorizedException();
    await this.actorFor(t.u);
    const m = await this.ds.query(`SELECT output_prefix FROM materials WHERE id = $1 AND status = 'ready' AND deleted_at IS NULL`, [t.m]);
    if (!m.length) throw new NotFoundException();
    return this.storage.getObject(`${m[0].output_prefix}/hls/${t.f}`);
  }

  /** Personal watermark: a diagonal tiled pattern, the centre's name (Settings → center.name) on top, and a clear footer line. */
  async watermark(src: Buffer, actor: Actor) {
    const img = sharp(src);
    const meta = await img.metadata();
    const w = meta.width ?? 1600;
    const h = meta.height ?? 900;
    const template = await this.settings.get('methodology.watermarkTemplate');
    const brand = esc((await this.settings.get('center.name')) || 'S7 Robotics');
    const now = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Almaty', dateStyle: 'short', timeStyle: 'short' }).format(new Date());
    const text = esc(template.replace('{name}', actor.fullName).replace('{phone}', actor.phone).replace('{datetime}', now));
    const fs = Math.max(14, Math.round(w / 70));
    const tileW = Math.round(fs * text.length * 0.62 + fs * 4);
    const tileH = fs * 7;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
  <defs>
    <pattern id="wm" width="${tileW}" height="${tileH}" patternUnits="userSpaceOnUse" patternTransform="rotate(-28)">
      <text x="0" y="${fs * 2}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${fs}" font-weight="600" fill="#000" fill-opacity="0.09">${text}</text>
      <text x="${tileW / 2}" y="${fs * 5.5}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${fs}" font-weight="600" fill="#fff" fill-opacity="0.10">${text}</text>
    </pattern>
  </defs>
  <rect width="100%" height="100%" fill="url(#wm)"/>
  <rect x="${fs * 0.8}" y="${fs * 0.8}" width="${Math.round(fs * 1.3 * brand.length * 0.54 + fs * 1.6)}" height="${fs * 2.2}" rx="${fs * 0.5}" fill="#000" fill-opacity="0.45"/>
  <text x="${fs * 1.6}" y="${fs * 2.35}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${Math.round(fs * 1.3)}" font-weight="700" fill="#fff" fill-opacity="0.95">${brand}</text>
  <rect x="0" y="${h - fs * 2}" width="${w}" height="${fs * 2}" fill="#000" fill-opacity="0.35"/>
  <text x="${w - fs}" y="${h - fs * 0.65}" text-anchor="end" font-family="DejaVu Sans, Arial, sans-serif" font-size="${Math.round(fs * 0.85)}" fill="#fff" fill-opacity="0.9">${brand} · ${text}</text>
</svg>`;
    const key = `${w}x${h}|${brand}|${text}`;
    let overlay = this.overlays.get(key);
    if (!overlay) {
      overlay = sharp(Buffer.from(svg)).png({ compressionLevel: 0 }).toBuffer();
      overlay.catch(() => this.overlays.delete(key));
      this.overlays.set(key, overlay);
      // keep the cache small: the oldest entries go first
      while (this.overlays.size > 64) this.overlays.delete(this.overlays.keys().next().value!);
    }
    // effort 2 encodes about 3x faster than the default with the same size at this quality
    return img
      .composite([{ input: await overlay, top: 0, left: 0 }])
      .webp({ quality: 80, effort: 2 })
      .toBuffer();
  }

  isAdmin(a: Actor) {
    return isAdminRole(a.role);
  }
}
