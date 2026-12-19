import { InjectQueue } from '@nestjs/bullmq';
import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import { extname } from 'node:path';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { loadEnv } from '../config/env';
import { ConversionJob, QUEUE_CONVERSION } from '../queue/queues';
import { StorageService } from '../storage/storage.service';
import { MaterialUpdateDto } from './methodology.dto';
import { Material, MaterialKind, MaterialStatus, MethodologyLesson } from './methodology.entities';
import { ProgramsService, publicMaterial } from './programs.service';

export interface UploadedFile {
  originalname: string;
  mimetype: string;
  size: number;
  path: string;
}

const DOC_EXT = ['.pdf', '.ppt', '.pptx', '.odp', '.key', '.doc', '.docx', '.odt', '.rtf', '.xls', '.xlsx', '.txt'];
const IMG_EXT = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.heic'];
const VIDEO_EXT = ['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi'];

export function materialKind(name: string, mime: string): MaterialKind | null {
  const ext = extname(name).toLowerCase();
  if (VIDEO_EXT.includes(ext) || mime.startsWith('video/')) return MaterialKind.VIDEO;
  if (IMG_EXT.includes(ext) || mime.startsWith('image/')) return MaterialKind.IMAGE;
  if (DOC_EXT.includes(ext)) return MaterialKind.DOCUMENT;
  return null;
}

/**
 * Lesson number from a file name: "05.pptx", "Урок 5 — Механизмы.pdf", "lesson_005.pdf", "Занятие-12.docx".
 * The first standalone number of 1–3 digits wins.
 */
export function lessonNumberFromName(name: string): number | null {
  const base = name.replace(/\.[^.]+$/, '');
  const m = base.match(/(?:^|[^\d])(\d{1,3})(?!\d)/);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= 400 ? n : null;
}

/** "05 Механизмы и передачи" → "Механизмы и передачи" (title without the leading number). */
export function titleFromName(name: string) {
  const base = name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ');
  const t = base.replace(/^\s*(урок|занятие|lesson|тема)?\s*[№#]?\s*\d{1,3}\s*[.)\-–—:]*\s*/i, '').trim();
  return t || base.trim();
}

/** Browsers send Latin-1 decoded names; restore UTF-8 (Cyrillic file names). */
export function fixName(name: string) {
  try {
    const decoded = Buffer.from(name, 'latin1').toString('utf8');
    return /�/.test(decoded) ? name : decoded;
  } catch {
    return name;
  }
}

@Injectable()
export class MaterialsService {
  private readonly log = new Logger('Materials');

  constructor(
    private readonly ds: DataSource,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly programs: ProgramsService,
    @InjectQueue(QUEUE_CONVERSION) private readonly queue: Queue<ConversionJob>,
  ) {}

  private get repo() {
    return this.ds.getRepository(Material);
  }

  async upload(lessonId: string, file: UploadedFile, actor: Actor, opts: { title?: string; replaceId?: string } = {}) {
    try {
      const lesson = await this.ds.getRepository(MethodologyLesson).findOne({ where: { id: lessonId } });
      if (!lesson) throw new NotFoundException('Урок методики не найден');
      const name = fixName(file.originalname);
      const kind = materialKind(name, file.mimetype);
      if (!kind) throw new BadRequestException(`Формат файла «${name}» не поддерживается. Подойдут PDF, PowerPoint, Word, картинки и видео.`);

      let version = 1;
      let rootId: string | null = null;
      let sortOrder = 0;
      let title = opts.title || titleFromName(name);
      if (opts.replaceId) {
        const prev = await this.repo.findOne({ where: { id: opts.replaceId, lessonId } });
        if (!prev) throw new NotFoundException('Заменяемый материал не найден');
        version = prev.version + 1;
        rootId = prev.rootId ?? prev.id;
        sortOrder = prev.sortOrder;
        title = opts.title || prev.title;
      } else {
        const [{ max }] = await this.ds.query(`SELECT coalesce(max(sort_order), -1)::int AS max FROM materials WHERE lesson_id = $1 AND deleted_at IS NULL`, [
          lessonId,
        ]);
        sortOrder = max + 1;
      }

      const id = randomUUID();
      const key = `methodology/${lesson.programId}/${lessonId}/${id}/original${extname(name).toLowerCase()}`;
      await this.storage.putFile(key, file.path, file.mimetype || 'application/octet-stream');
      const material = await this.ds.transaction(async (m) => {
        if (opts.replaceId) await m.update(Material, { id: opts.replaceId }, { isCurrent: false });
        return m.save(
          Material,
          m.create(Material, {
            id,
            lessonId,
            title: title.slice(0, 255),
            kind,
            originalName: name.slice(0, 255),
            originalKey: key,
            mimeType: file.mimetype || 'application/octet-stream',
            size: file.size,
            version,
            rootId,
            sortOrder,
            status: MaterialStatus.PENDING,
            uploadedById: actor.id,
          }),
        );
      });
      await this.enqueue(material);
      await this.audit.log(actor, opts.replaceId ? 'material.replace' : 'material.upload', 'material', material.id, {
        lessonId,
        name,
        size: file.size,
        version,
      });
      return publicMaterial(material);
    } finally {
      await unlink(file.path).catch(() => undefined);
    }
  }

  /**
   * Bulk upload for a whole program: each file goes to the lesson whose number is in the file name.
   * Missing lessons are created. Files without a number are reported back, not guessed.
   */
  async bulkUpload(programId: string, files: UploadedFile[], actor: Actor) {
    await this.programs.get(programId);
    const results: { file: string; lessonNumber: number | null; ok: boolean; materialId?: string; error?: string }[] = [];
    for (const f of files) {
      const name = fixName(f.originalname);
      const n = lessonNumberFromName(name);
      if (!n) {
        results.push({ file: name, lessonNumber: null, ok: false, error: 'В названии нет номера урока' });
        await unlink(f.path).catch(() => undefined);
        continue;
      }
      try {
        const lesson = await this.programs.lessonByNumber(programId, n, true);
        const title = titleFromName(name);
        if (lesson && /^Урок \d+$/.test(lesson.topic) && title && !/^\d+$/.test(title)) {
          await this.ds.getRepository(MethodologyLesson).update(lesson.id, { topic: title.slice(0, 200) });
        }
        const m = await this.upload(lesson!.id, f, actor);
        results.push({ file: name, lessonNumber: n, ok: true, materialId: m.id });
      } catch (e) {
        results.push({ file: name, lessonNumber: n, ok: false, error: (e as Error).message });
      }
    }
    await this.audit.log(actor, 'material.bulk_upload', 'program', programId, { total: files.length, ok: results.filter((r) => r.ok).length });
    return { results, uploaded: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length };
  }

  async enqueue(m: Material) {
    if (!loadEnv().QUEUES_ENABLED) return;
    await this.queue
      .add(
        'convert',
        { materialId: m.id, sourceKey: m.originalKey, mimeType: m.mimeType, kind: m.kind },
        { attempts: 2, backoff: { type: 'exponential', delay: 10_000 }, removeOnComplete: 500, removeOnFail: 500 },
      )
      .catch((e) => this.log.warn(`Conversion queue unavailable: ${(e as Error).message}`));
  }

  async retry(id: string, actor: Actor) {
    const m = await this.get(id);
    await this.repo.update(id, { status: MaterialStatus.PENDING, error: null });
    await this.enqueue(m);
    await this.audit.log(actor, 'material.retry', 'material', id);
    return { ok: true };
  }

  async get(id: string) {
    const m = await this.repo.findOne({ where: { id } });
    if (!m) throw new NotFoundException('Материал не найден');
    return m;
  }

  async update(id: string, dto: MaterialUpdateDto, actor: Actor) {
    await this.get(id);
    await this.repo.update(id, dto);
    await this.audit.log(actor, 'material.update', 'material', id, dto);
    return publicMaterial(await this.get(id));
  }

  async remove(id: string, actor: Actor) {
    const m = await this.get(id);
    await this.repo.softDelete(id);
    await this.audit.log(actor, 'material.delete', 'material', id, { title: m.title, version: m.version });
    return { ok: true };
  }

  /** Original file — admins only (enforced in the controller and audited). */
  async original(id: string, actor: Actor) {
    const m = await this.get(id);
    const obj = await this.storage.getObject(m.originalKey);
    await this.audit.log(actor, 'material.download_original', 'material', id, { name: m.originalName });
    return { material: m, ...obj };
  }
}
