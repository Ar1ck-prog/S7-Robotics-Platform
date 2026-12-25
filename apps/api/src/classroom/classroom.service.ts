import { InjectQueue } from '@nestjs/bullmq';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import { extname } from 'node:path';
import { DataSource, In, IsNull, MoreThan, Repository } from 'typeorm';
import { AccessService } from '../access/access.service';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { loadEnv } from '../config/env';
import { MediaService } from '../methodology/media.service';
import { fixName, materialKind, titleFromName, UploadedFile } from '../methodology/materials.service';
import { MethodologyAccessService } from '../methodology/methodology-access.service';
import { MaterialStatus } from '../methodology/methodology.entities';
import { ConversionJob, QUEUE_CONVERSION } from '../queue/queues';
import { StorageService } from '../storage/storage.service';
import { isAdminRole, Role } from '../users/user.entity';
import { BroadcastDto, CommandDto, ReleaseTabletsDto, TabletDto, TabletStatusDto, TakeTabletsDto, TimerDto } from './classroom.dto';
import { ClassFile, ClassFileStatus, ClassTablet, ScreenWithMeta, TabletScreen, TabletTimer } from './classroom.entities';
import { ClassroomGateway, sha256 } from './classroom.gateway';

/** Native apps a tablet can launch with one tap (Android intent links; fallback — Google Play). */
export const CLASS_APPS = ['spike', 'wedo', 'ev3'] as const;
const APP_TITLES: Record<(typeof CLASS_APPS)[number], string> = { spike: 'SPIKE', wedo: 'WeDo 2.0', ev3: 'EV3 Classroom' };

const PAIR_CODE_TTL_MS = 15 * 60_000;

/** A lesson is 90 minutes: tablets that were not given back become free by themselves, but never in the middle of it. */
const HOLD_MS = 3 * 3600_000;
/** Every command of the mentor keeps the tablets at least this much longer. */
const HOLD_MORE_MS = 60 * 60_000;

const isHeld = (t: ClassTablet) => !!t.heldById && !!t.heldUntil && t.heldUntil.getTime() > Date.now();
const heldBy = (t: ClassTablet, userId: string) => isHeld(t) && t.heldById === userId;

interface ClassPageToken {
  t: 'cp';
  tb: string; // tablet
  s: 'methodology' | 'upload';
  m: string;
  p: number;
}
interface ClassPlaylistToken {
  t: 'cv';
  tb: string;
  s: 'methodology' | 'upload';
  m: string;
}
interface ClassSegmentToken {
  t: 'cs';
  tb: string;
  s: 'methodology' | 'upload';
  m: string;
  f: string;
}

/** A timer that is still running (or has just finished: the tablet shows «time is up» a little longer). */
const liveTimer = (t: TabletTimer | undefined) => (t && Date.parse(t.startedAt) + t.seconds * 1000 > Date.now() ? t : undefined);

const publicTablet = (t: ClassTablet, online: boolean) => ({
  id: t.id,
  name: t.name,
  branchId: t.branchId,
  sortOrder: t.sortOrder,
  paired: !!t.pairedAt,
  pairedAt: t.pairedAt,
  pairCodeExpiresAt: t.pairCodeExpiresAt && t.pairCodeExpiresAt.getTime() > Date.now() ? t.pairCodeExpiresAt : null,
  lastSeenAt: t.lastSeenAt,
  online,
  screen: t.screen,
});

const publicFile = (f: ClassFile) => ({
  id: f.id,
  title: f.title,
  kind: f.kind,
  status: f.status,
  pages: f.pages,
  size: f.size,
  error: f.error,
  originalName: f.originalName,
  createdAt: f.createdAt,
});

/**
 * «Класс» mode: the mentor shows methodology, an uploaded file, a link or a native app on all classroom tablets at once.
 * Tablets only get watermarked pages through short-lived links bound to the tablet and to what is on screen right now.
 */
@Injectable()
export class ClassroomService {
  private readonly log = new Logger('Classroom');
  private readonly env = loadEnv();
  private readonly secret = `${this.env.JWT_ACCESS_SECRET}:classroom`;

  constructor(
    private readonly ds: DataSource,
    private readonly jwt: JwtService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly media: MediaService,
    private readonly methodology: MethodologyAccessService,
    private readonly gateway: ClassroomGateway,
    @InjectRepository(ClassTablet) private readonly tablets: Repository<ClassTablet>,
    @InjectRepository(ClassFile) private readonly files: Repository<ClassFile>,
    @InjectQueue(QUEUE_CONVERSION) private readonly queue: Queue<ConversionJob>,
  ) {}

  // ───────────── scope ─────────────

  /** Branches whose tablets the actor may control; null — every tablet. */
  private async scope(a: Actor): Promise<string[] | null> {
    if (this.access.isGlobalAdmin(a)) return null;
    if (a.role === Role.BRANCH_ADMIN) return this.access.branchIds(a);
    // a mentor works where their groups are (or where they are a branch member); no binding at all — the whole centre
    const rows: { id: string }[] = await this.ds.query(
      `SELECT branch_id AS id FROM user_branches WHERE user_id = $1 AND deleted_at IS NULL
       UNION SELECT branch_id AS id FROM groups WHERE mentor_id = $1 AND deleted_at IS NULL AND branch_id IS NOT NULL`,
      [a.id],
    );
    return rows.length ? rows.map((r) => r.id) : null;
  }

  private inScope(t: ClassTablet, scope: string[] | null) {
    return scope === null || t.branchId === null || scope.includes(t.branchId);
  }

  private async tabletFor(a: Actor, id: string) {
    const t = await this.tablets.findOne({ where: { id } });
    if (!t || !this.inScope(t, await this.scope(a))) throw new NotFoundException('Планшет не найден');
    return t;
  }

  private assertManager(a: Actor) {
    if (!isAdminRole(a.role)) throw new ForbiddenException('Планшеты добавляет администратор');
  }

  // ───────────── tablets (staff) ─────────────

  async list(a: Actor) {
    const scope = await this.scope(a);
    const rows = await this.tablets.find({ order: { sortOrder: 'ASC', name: 'ASC' } });
    const seen = rows.filter((t) => this.inScope(t, scope));
    const names = await this.holderNames(seen.filter(isHeld));
    return seen.map((t) => ({
      ...publicTablet(t, this.gateway.isOnline(t.id)),
      ...this.gateway.live(t.id),
      hold: isHeld(t)
        ? { mine: t.heldById === a.id, by: names.get(t.heldById!) ?? '', groupId: t.heldGroupId, group: names.get(t.heldGroupId ?? '') ?? null }
        : null,
    }));
  }

  /** Names of the mentors and groups that have taken these tablets, by id. */
  private async holderNames(held: ClassTablet[]) {
    if (!held.length) return new Map<string, string>();
    const rows: { id: string; name: string }[] = await this.ds.query(
      `SELECT id, full_name AS name FROM users WHERE id = ANY($1) UNION ALL SELECT id, name FROM groups WHERE id = ANY($2)`,
      [held.map((t) => t.heldById), held.map((t) => t.heldGroupId).filter(Boolean)],
    );
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  async create(a: Actor, dto: TabletDto) {
    this.assertManager(a);
    if (dto.branchId) this.access.assertBranch(a, dto.branchId);
    const [{ max }] = await this.ds.query(`SELECT coalesce(max(sort_order), 0)::int AS max FROM class_tablets WHERE deleted_at IS NULL`);
    const t = await this.tablets.save(this.tablets.create({ name: dto.name.trim(), branchId: dto.branchId ?? null, sortOrder: max + 1 }));
    await this.audit.log(a, 'classroom.tablet.create', 'class_tablet', t.id, { name: t.name });
    this.gateway.changed();
    return publicTablet(t, false);
  }

  async update(a: Actor, id: string, dto: Partial<TabletDto>) {
    this.assertManager(a);
    const t = await this.tabletFor(a, id);
    if (dto.branchId) this.access.assertBranch(a, dto.branchId);
    if (dto.name !== undefined) t.name = dto.name.trim();
    if (dto.branchId !== undefined) t.branchId = dto.branchId || null;
    await this.tablets.save(t);
    this.gateway.changed();
    return publicTablet(t, this.gateway.isOnline(t.id));
  }

  async remove(a: Actor, id: string) {
    this.assertManager(a);
    const t = await this.tabletFor(a, id);
    await this.tablets.update(t.id, { tokenHash: null, pairCodeHash: null });
    await this.tablets.softDelete(t.id);
    this.gateway.kick(t.id);
    await this.audit.log(a, 'classroom.tablet.delete', 'class_tablet', t.id, { name: t.name });
    return { ok: true };
  }

  /** A fresh 6-digit code for the tablet's «enter code» screen. Valid 15 minutes, single use. */
  async pairCode(a: Actor, id: string) {
    this.assertManager(a);
    const t = await this.tabletFor(a, id);
    let code = '';
    for (let i = 0; i < 20; i++) {
      code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      // two tablets must never wait for the same code
      const clash = await this.tablets.count({ where: { pairCodeHash: sha256(code), pairCodeExpiresAt: MoreThan(new Date()) } });
      if (!clash) break;
    }
    const expiresAt = new Date(Date.now() + PAIR_CODE_TTL_MS);
    await this.tablets.update(t.id, { pairCodeHash: sha256(code), pairCodeExpiresAt: expiresAt });
    await this.audit.log(a, 'classroom.tablet.pair_code', 'class_tablet', t.id, {});
    this.gateway.changed();
    return { code, expiresAt: expiresAt.toISOString() };
  }

  async unpair(a: Actor, id: string) {
    this.assertManager(a);
    const t = await this.tabletFor(a, id);
    await this.tablets.update(t.id, { tokenHash: null, pairedAt: null, pairCodeHash: null, pairCodeExpiresAt: null });
    this.gateway.kick(t.id);
    await this.audit.log(a, 'classroom.tablet.unpair', 'class_tablet', t.id, {});
    return { ok: true };
  }

  // ───────────── tablet side ─────────────

  /** The tablet enters the code once and gets a device token (kept in its localStorage). */
  async pair(code: string) {
    const clean = code.replace(/\D/g, '');
    if (clean.length !== 6) throw new BadRequestException('Код состоит из 6 цифр');
    const t = await this.tablets.findOne({ where: { pairCodeHash: sha256(clean), pairCodeExpiresAt: MoreThan(new Date()) } });
    if (!t) throw new BadRequestException('Код неверный или устарел. Попросите администратора создать новый.');
    const token = randomBytes(32).toString('base64url');
    // the previous device of this tablet slot (if any) is signed out
    this.gateway.kick(t.id);
    await this.tablets.update(t.id, { tokenHash: sha256(token), pairedAt: new Date(), pairCodeHash: null, pairCodeExpiresAt: null });
    this.gateway.changed();
    return { token, tablet: { id: t.id, name: t.name } };
  }

  async tabletByToken(token: string | undefined) {
    if (!token) throw new UnauthorizedException('Планшет не подключён');
    const t = await this.tablets.findOne({ where: { tokenHash: sha256(token), deletedAt: IsNull() } });
    if (!t) throw new UnauthorizedException('Планшет не подключён');
    return t;
  }

  async me(token: string | undefined) {
    const t = await this.tabletByToken(token);
    return { id: t.id, name: t.name, screen: t.screen, now: new Date().toISOString(), hand: !!this.gateway.live(t.id).hand };
  }

  async report(token: string | undefined, dto: TabletStatusDto) {
    const t = await this.tabletByToken(token);
    this.gateway.report(t.id, dto);
    return { ok: true };
  }

  async raiseHand(token: string | undefined, up: boolean) {
    const t = await this.tabletByToken(token);
    this.gateway.hand(t.id, up);
    return { ok: true, up };
  }

  // ───────────── broadcast ─────────────

  private async visible(a: Actor, ids: string[]) {
    const scope = await this.scope(a);
    const all = (await this.tablets.find({ where: { id: In(ids) }, order: { sortOrder: 'ASC' } })).filter((t) => this.inScope(t, scope));
    if (!all.length) throw new BadRequestException('Нет планшетов для показа');
    return all;
  }

  private async assertNotOthers(a: Actor, all: ClassTablet[]) {
    const others = all.filter((t) => isHeld(t) && t.heldById !== a.id);
    if (!others.length) return;
    const names = await this.holderNames(others);
    const list = others.map((t) => `${t.name} (${[names.get(t.heldById!), names.get(t.heldGroupId ?? '')].filter(Boolean).join(', ')})`);
    throw new ConflictException(`Планшет занят другой группой: ${list.join('; ')}`);
  }

  /**
   * Tablets the actor has taken for the lesson (all of them when the list is empty): several groups work at once, a
   * command of one mentor must never reach the children of another. Using them keeps them taken.
   */
  private async targets(a: Actor, ids: string[] | undefined) {
    const all = ids?.length ? await this.visible(a, ids) : (await this.tablets.find({ where: { heldById: a.id } })).filter(isHeld);
    await this.assertNotOthers(a, all);
    if (!all.length || !all.every((t) => heldBy(t, a.id))) throw new BadRequestException('Сначала возьмите планшеты для своей группы');
    await this.ds.query(`UPDATE class_tablets SET held_until = greatest(held_until, $2) WHERE id = ANY($1) AND held_by_id = $3`, [
      all.map((t) => t.id),
      new Date(Date.now() + HOLD_MORE_MS),
      a.id,
    ]);
    return all;
  }

  /** The mentor takes tablets for a group. All or nothing; another mentor's tablet only when it is named in takeOver. */
  async take(a: Actor, dto: TakeTabletsDto) {
    const ids = [...new Set(dto.tabletIds)];
    const all = await this.visible(a, ids);
    if (all.length !== ids.length) throw new NotFoundException('Планшет не найден');
    const agreed = new Set(dto.takeOver ?? []);
    await this.assertNotOthers(
      a,
      all.filter((t) => !agreed.has(t.id)),
    );
    const groupId = dto.groupId || null;
    if (groupId) {
      const [g] = await this.ds.query(`SELECT id FROM groups WHERE id = $1 AND deleted_at IS NULL`, [groupId]);
      if (!g) throw new NotFoundException('Группа не найдена');
    }
    // two mentors may press the button at the same moment: the check is repeated by the database
    await this.ds.transaction(async (m) => {
      const [, n] = await m.query(
        `UPDATE class_tablets SET held_by_id = $2, held_group_id = $3, held_until = $4
         WHERE id = ANY($1) AND deleted_at IS NULL AND (held_by_id IS NULL OR held_by_id = $2 OR held_until IS NULL OR held_until <= now() OR id = ANY($5))`,
        [ids, a.id, groupId, new Date(Date.now() + HOLD_MS), [...agreed]],
      );
      if (n !== ids.length) throw new ConflictException('Планшет только что занял другой ментор');
    });
    // a clean start for the group: nothing of the previous lesson stays on the screen
    for (const t of all.filter((x) => !heldBy(x, a.id))) await this.clear(t);
    const from = all.filter((t) => isHeld(t) && t.heldById !== a.id);
    await this.audit.log(a, 'classroom.take', 'class_tablet', null, {
      tablets: all.map((t) => t.name),
      groupId,
      ...(from.length ? { takenFrom: from.map((t) => ({ tablet: t.name, userId: t.heldById })) } : {}),
    });
    this.gateway.changed();
    return { ok: true, tablets: ids.length };
  }

  /** The lesson is over (or a tablet is not needed): the screen is cleared, another group may take it. */
  async release(a: Actor, dto: ReleaseTabletsDto) {
    const mine = (await this.tablets.find({ where: { heldById: a.id, ...(dto.tabletIds?.length ? { id: In(dto.tabletIds) } : {}) } })).filter(isHeld);
    for (const t of mine) {
      const r = await this.tablets.update({ id: t.id, heldById: a.id }, { heldById: null, heldGroupId: null, heldUntil: null });
      if (r.affected) await this.clear(t);
    }
    this.gateway.changed();
    return { ok: true, tablets: mine.length };
  }

  /** Waiting screen, no timer, no raised hand. */
  private async clear(t: ClassTablet) {
    this.gateway.hand(t.id, false);
    if (t.screen?.timer) this.gateway.timer(t.id, null);
    if (t.screen?.type === 'idle' && !t.screen.timer) return;
    const next: ScreenWithMeta = { type: 'idle', at: new Date().toISOString(), seq: (t.screen?.seq ?? 0) + 1 };
    await this.tablets.update(t.id, { screen: next });
    this.gateway.show(t.id, next);
  }

  /** The mentor came to the child who raised a hand. */
  async lowerHand(a: Actor, id: string) {
    const t = await this.tabletFor(a, id);
    await this.assertNotOthers(a, [t]);
    this.gateway.hand(t.id, false);
    return { ok: true };
  }

  /**
   * Starts (or with 0 stops) the countdown. It is not a new screen: `seq` stays, so nothing switches and a tablet
   * in WeDo keeps working. One jsonb key is written, a page flipped at the same moment is not lost.
   */
  async setTimer(a: Actor, dto: TimerDto) {
    const all = await this.targets(a, dto.tabletIds);
    const ids = all.map((t) => t.id);
    const timer: TabletTimer | null = dto.seconds ? { startedAt: new Date().toISOString(), seconds: dto.seconds } : null;
    if (timer) await this.ds.query(`UPDATE class_tablets SET screen = jsonb_set(screen, '{timer}', $2::jsonb) WHERE id = ANY($1)`, [ids, JSON.stringify(timer)]);
    else await this.ds.query(`UPDATE class_tablets SET screen = screen - 'timer' WHERE id = ANY($1)`, [ids]);
    for (const id of ids) this.gateway.timer(id, timer);
    this.gateway.changed();
    return { ok: true, tablets: ids.length, timer };
  }

  /** Something to do right now (sound, volume, screen off, update). Not stored: a tablet that is offline misses it. */
  async command(a: Actor, dto: CommandDto) {
    if (dto.command === 'volume' && dto.value === undefined) throw new BadRequestException('Укажите громкость');
    // «find», «update» and the like are also needed for a tablet nobody has taken
    const all = dto.tabletIds?.length ? await this.visible(a, dto.tabletIds) : await this.targets(a, undefined);
    await this.assertNotOthers(a, all);
    const online = all.filter((t) => this.gateway.isOnline(t.id));
    for (const t of online) this.gateway.command(t.id, dto.command, dto.value);
    return { ok: true, online: online.length };
  }

  /** Shows one screen on the chosen tablets (all tablets of the lesson when tabletIds is empty). */
  async broadcast(a: Actor, dto: BroadcastDto) {
    const screen = await this.resolveScreen(a, dto);
    const all = await this.targets(a, dto.tabletIds);

    const at = new Date().toISOString();
    const shown: ScreenWithMeta[] = [];
    for (const t of all) {
      const timer = liveTimer(t.screen?.timer);
      const next = { ...screen, at, seq: (t.screen?.seq ?? 0) + 1, ...(timer ? { timer } : {}) } as ScreenWithMeta;
      await this.tablets.update(t.id, { screen: next });
      this.gateway.show(t.id, next);
      shown.push(next);
    }
    const pageFlip =
      screen.type === 'material' && all.every((t) => t.screen?.type === 'material' && t.screen.id === screen.id && t.screen.source === screen.source);
    if (!pageFlip) {
      await this.audit.log(a, 'classroom.show', 'class_tablet', null, {
        type: screen.type,
        ...(screen.type === 'material' ? { source: screen.source, id: screen.id } : {}),
        ...(screen.type === 'link' ? { url: screen.url } : {}),
        ...(screen.type === 'app' ? { app: screen.app } : {}),
        tablets: all.length,
      });
    }
    return { ok: true, tablets: all.length, online: all.filter((t) => this.gateway.isOnline(t.id)).length };
  }

  private async resolveScreen(a: Actor, dto: BroadcastDto): Promise<TabletScreen> {
    switch (dto.type) {
      case 'idle':
        return { type: 'idle' };
      case 'message': {
        const text = (dto.text ?? '').trim();
        if (!text) throw new BadRequestException('Напишите текст');
        return { type: 'message', text: text.slice(0, 300) };
      }
      case 'link': {
        let url: URL;
        try {
          url = new URL((dto.url ?? '').trim());
        } catch {
          throw new BadRequestException('Неверная ссылка');
        }
        if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new BadRequestException('Подойдут только ссылки http(s)');
        return { type: 'link', url: url.toString(), title: (dto.title ?? '').trim().slice(0, 120) || url.hostname };
      }
      case 'app': {
        if (!CLASS_APPS.includes(dto.app as (typeof CLASS_APPS)[number])) throw new BadRequestException('Неизвестное приложение');
        return { type: 'app', app: dto.app!, title: APP_TITLES[dto.app as (typeof CLASS_APPS)[number]] };
      }
      case 'material': {
        if (!dto.id) throw new BadRequestException('Не выбран материал');
        const page = Math.max(1, dto.page ?? 1);
        if (dto.source === 'upload') {
          const f = await this.files.findOne({ where: { id: dto.id } });
          if (!f || (!isAdminRole(a.role) && f.uploadedById !== a.id)) throw new NotFoundException('Файл не найден');
          if (f.status !== ClassFileStatus.READY) throw new BadRequestException('Файл ещё обрабатывается');
          return {
            type: 'material',
            source: 'upload',
            id: f.id,
            title: f.title,
            kind: f.kind,
            page: Math.min(page, Math.max(1, f.pages)),
            groupLessonId: null,
            by: a.fullName,
          };
        }
        // methodology: the same rules as the mentor's own viewer (their lesson, released, current version)
        const { material, groupLessonId } = await this.methodology.assertMaterial(a, dto.id, dto.groupLessonId ?? null);
        if (material.status !== MaterialStatus.READY) throw new BadRequestException('Материал ещё обрабатывается');
        return {
          type: 'material',
          source: 'methodology',
          id: material.id,
          title: material.title,
          kind: material.kind as 'document' | 'image' | 'video',
          page: Math.min(page, Math.max(1, material.pages)),
          groupLessonId: groupLessonId ?? null,
          by: a.fullName,
        };
      }
      default:
        throw new BadRequestException('Неизвестная команда');
    }
  }

  // ───────────── protected media for tablets ─────────────

  private sign(payload: object, ttl = this.env.MEDIA_TOKEN_TTL_SECONDS) {
    return this.jwt.signAsync(payload, { secret: this.secret, expiresIn: ttl });
  }

  private async verify<T>(token: string): Promise<T> {
    try {
      return await this.jwt.verifyAsync<T & object>(token, { secret: this.secret });
    } catch {
      throw new UnauthorizedException('Ссылка устарела');
    }
  }

  /** Output of what the tablet shows right now (pages count / storage prefix). Anything else is refused. */
  private async current(tabletId: string, source: 'methodology' | 'upload', id: string) {
    const t = await this.tablets.findOne({ where: { id: tabletId, deletedAt: IsNull() }, select: { id: true, name: true, screen: true, pairedAt: true } });
    if (!t || !t.pairedAt) throw new UnauthorizedException('Планшет не подключён');
    const s = t.screen;
    if (s.type !== 'material' || s.id !== id || s.source !== source) throw new ForbiddenException('Ментор уже показывает другое');
    const row =
      source === 'upload'
        ? await this.files.findOne({ where: { id } })
        : ((await this.ds.query(`SELECT pages, output_prefix AS "outputPrefix", status, kind FROM materials WHERE id = $1 AND deleted_at IS NULL`, [id]))[0] as
            | { pages: number; outputPrefix: string | null; status: string; kind: string }
            | undefined);
    if (!row || row.status !== 'ready' || !row.outputPrefix) throw new NotFoundException('Материал недоступен');
    return { tablet: t, screen: s, pages: row.pages, prefix: row.outputPrefix, kind: row.kind };
  }

  /** Called by the tablet for its current screen: fresh short-lived URLs (pages) or an HLS playlist. */
  async session(token: string | undefined) {
    const t = await this.tabletByToken(token);
    const s = t.screen;
    if (s.type !== 'material') return { kind: null, pages: 0, urls: [], ttl: 0 };
    const cur = await this.current(t.id, s.source, s.id);
    const ttl = this.env.MEDIA_TOKEN_TTL_SECONDS;
    if (cur.kind === 'video') {
      const tk = await this.sign({ t: 'cv', tb: t.id, s: s.source, m: s.id } satisfies ClassPlaylistToken);
      return { kind: 'video', pages: 0, urls: [], hls: `/api/classroom/media/v/${tk}/index.m3u8`, ttl };
    }
    const urls = await Promise.all(
      Array.from({ length: cur.pages }, (_, i) =>
        this.sign({ t: 'cp', tb: t.id, s: s.source, m: s.id, p: i + 1 } satisfies ClassPageToken).then((x) => `/api/classroom/media/p/${x}`),
      ),
    );
    return { kind: cur.kind, pages: cur.pages, urls, ttl };
  }

  async page(token: string) {
    const tk = await this.verify<ClassPageToken>(token);
    if (tk.t !== 'cp') throw new UnauthorizedException();
    const cur = await this.current(tk.tb, tk.s, tk.m);
    if (tk.p < 1 || tk.p > cur.pages) throw new NotFoundException();
    const src = await this.storage.getBuffer(`${cur.prefix}/p/${tk.p}.webp`);
    // watermark: tablet name · who opened it · date and time
    const by = cur.screen.type === 'material' ? cur.screen.by : '';
    return this.media.watermark(src, { id: cur.tablet.id, role: Role.MENTOR, fullName: cur.tablet.name, phone: by });
  }

  async playlist(token: string) {
    const tk = await this.verify<ClassPlaylistToken>(token);
    if (tk.t !== 'cv') throw new UnauthorizedException();
    const cur = await this.current(tk.tb, tk.s, tk.m);
    const raw = (await this.storage.getBuffer(`${cur.prefix}/hls/index.m3u8`)).toString('utf8');
    const total = [...raw.matchAll(/#EXTINF:([\d.]+)/g)].reduce((s, m) => s + Number(m[1]), 0);
    const segTtl = Math.ceil(total) + 600;
    const lines = await Promise.all(
      raw.split('\n').map(async (line) => {
        const l = line.trim();
        if (!l || l.startsWith('#')) return line;
        const seg = await this.sign({ t: 'cs', tb: tk.tb, s: tk.s, m: tk.m, f: l.replace(/[^\w.-]/g, '') } satisfies ClassSegmentToken, segTtl);
        return `/api/classroom/media/s/${seg}`;
      }),
    );
    return lines.join('\n');
  }

  async segment(token: string) {
    const tk = await this.verify<ClassSegmentToken>(token);
    if (tk.t !== 'cs') throw new UnauthorizedException();
    const cur = await this.current(tk.tb, tk.s, tk.m);
    return this.storage.getObject(`${cur.prefix}/hls/${tk.f}`);
  }

  // ───────────── uploaded files ─────────────

  async listFiles(a: Actor) {
    const rows = await this.files.find({
      where: isAdminRole(a.role) ? {} : { uploadedById: a.id },
      order: { createdAt: 'DESC' },
      take: 60,
    });
    return rows.map(publicFile);
  }

  async upload(a: Actor, file: UploadedFile | undefined, title?: string) {
    if (!file) throw new BadRequestException('Прикрепите файл');
    try {
      const name = fixName(file.originalname);
      const kind = materialKind(name, file.mimetype);
      if (!kind) throw new BadRequestException(`Формат файла «${name}» не поддерживается. Подойдут PDF, PowerPoint, Word, картинки и видео.`);
      const id = randomUUID();
      const key = `classroom/${id}/original${extname(name).toLowerCase()}`;
      await this.storage.putFile(key, file.path, file.mimetype || 'application/octet-stream');
      const row = await this.files.save(
        this.files.create({
          id,
          title: (title?.trim() || titleFromName(name)).slice(0, 255),
          kind,
          originalName: name.slice(0, 255),
          originalKey: key,
          mimeType: file.mimetype || 'application/octet-stream',
          size: file.size,
          status: ClassFileStatus.PENDING,
          uploadedById: a.id,
        }),
      );
      await this.enqueue(row);
      await this.audit.log(a, 'classroom.file.upload', 'class_file', row.id, { name, size: file.size });
      return publicFile(row);
    } finally {
      await unlink(file.path).catch(() => undefined);
    }
  }

  private async enqueue(f: ClassFile) {
    if (!this.env.QUEUES_ENABLED) return;
    await this.queue
      .add(
        'convert',
        { materialId: f.id, table: 'class_files', sourceKey: f.originalKey, mimeType: f.mimeType, kind: f.kind },
        { attempts: 2, backoff: { type: 'exponential', delay: 10_000 }, removeOnComplete: 500, removeOnFail: 500 },
      )
      .catch((e) => this.log.warn(`Conversion queue unavailable: ${(e as Error).message}`));
  }

  async removeFile(a: Actor, id: string) {
    const f = await this.files.findOne({ where: { id } });
    if (!f || (!isAdminRole(a.role) && f.uploadedById !== a.id)) throw new NotFoundException('Файл не найден');
    await this.files.softDelete(f.id);
    await this.storage.deletePrefix(`classroom/${f.id}/`).catch(() => undefined);
    await this.audit.log(a, 'classroom.file.delete', 'class_file', f.id, { name: f.originalName });
    return { ok: true };
  }
}
