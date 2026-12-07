import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { readFile, unlink } from 'node:fs/promises';
import { extname } from 'node:path';
import sharp from 'sharp';
import { DataSource, In } from 'typeorm';
import { AccessService } from '../access/access.service';
import { Actor } from '../common/actor';
import { loadEnv } from '../config/env';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { SettingsService } from '../settings/settings.service';
import { StorageService } from '../storage/storage.service';
import { Role, User, UserStatus } from '../users/user.entity';
import { ChatAttachment, ChatParticipant, ChatThread, Message, ThreadKind } from './chat.entities';

export interface ChatUpload {
  path: string;
  originalname: string;
  mimetype: string;
  size: number;
}

const IMAGE = /^image\/(jpeg|png|webp|heic|heif|gif)$/;
const ALLOWED_FILES = ['application/pdf'];
const HOME: Record<Role, string> = { [Role.ADMIN]: '/admin/chats', [Role.MENTOR]: '/mentor/chats', [Role.PARENT]: '/parent/chats' };

/**
 * Chats (spec 5.7): parent ↔ mentor of the child, parent ↔ administration.
 * Admins see every thread. Messages go out over Socket.IO; an in-app notification is created once per unread batch.
 */
@Injectable()
export class ChatService {
  private readonly fileSecret = `${loadEnv().JWT_ACCESS_SECRET}:chatfile`;

  constructor(
    private readonly ds: DataSource,
    private readonly access: AccessService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeGateway,
    private readonly settings: SettingsService,
    private readonly storage: StorageService,
    private readonly jwt: JwtService,
  ) {}

  private threads = () => this.ds.getRepository(ChatThread);
  private participants = () => this.ds.getRepository(ChatParticipant);

  private canSee(actor: Actor, t: ChatThread) {
    if (actor.role === Role.ADMIN) return true;
    if (actor.role === Role.PARENT) return t.parentId === actor.id;
    return t.kind === ThreadKind.MENTOR && t.mentorId === actor.id;
  }

  async assertThread(actor: Actor, id: string) {
    const t = await this.threads().findOne({ where: { id } });
    if (!t) throw new NotFoundException('Чат не найден');
    if (!this.canSee(actor, t)) throw new ForbiddenException('Нет доступа к этому чату');
    return t;
  }

  /** Threads with title, last message and unread count for the actor. */
  async list(actor: Actor) {
    const where = actor.role === Role.ADMIN ? 'TRUE' : actor.role === Role.PARENT ? 't.parent_id = $1' : `t.kind = 'mentor' AND t.mentor_id = $1`;
    return this.ds.query(
      `SELECT t.id, t.kind, t.parent_id AS "parentId", t.mentor_id AS "mentorId", t.student_id AS "studentId",
              t.last_message_at AS "lastMessageAt", t.last_message_preview AS "lastMessagePreview", t.last_author_id AS "lastAuthorId",
              pu.full_name AS "parentName", pu.phone AS "parentPhone", mu.full_name AS "mentorName", s.full_name AS "studentName",
              (me.id IS NOT NULL) AS "isParticipant",
              CASE WHEN me.id IS NULL THEN 0 ELSE (
                SELECT count(*)::int FROM messages m WHERE m.thread_id = t.id AND m.deleted_at IS NULL AND m.author_id <> $1
                   AND (me.last_read_at IS NULL OR m.created_at > me.last_read_at)) END AS unread
         FROM chat_threads t
         JOIN users pu ON pu.id = t.parent_id
         LEFT JOIN users mu ON mu.id = t.mentor_id
         LEFT JOIN students s ON s.id = t.student_id
         LEFT JOIN chat_participants me ON me.thread_id = t.id AND me.user_id = $1
        WHERE t.deleted_at IS NULL AND ${where}
        ORDER BY t.last_message_at DESC NULLS LAST, t.created_at DESC
        LIMIT 300`,
      [actor.id],
    );
  }

  /** People the actor can start a conversation with. */
  async contacts(actor: Actor) {
    if (actor.role === Role.PARENT) {
      const mentors: { mentorId: string; mentorName: string; studentId: string; studentName: string; groupName: string }[] = await this.ds.query(
        `SELECT DISTINCT ON (g.mentor_id, s.id) g.mentor_id AS "mentorId", u.full_name AS "mentorName", s.id AS "studentId", s.full_name AS "studentName", g.name AS "groupName"
           FROM parent_students ps JOIN students s ON s.id = ps.student_id AND s.deleted_at IS NULL
           JOIN group_enrollments e ON e.student_id = s.id AND e.end_date IS NULL AND e.deleted_at IS NULL
           JOIN groups g ON g.id = e.group_id AND g.deleted_at IS NULL AND g.mentor_id IS NOT NULL
           JOIN users u ON u.id = g.mentor_id
          WHERE ps.parent_id = $1 AND ps.deleted_at IS NULL`,
        [actor.id],
      );
      return { mentors, admin: true, parents: [] };
    }
    if (actor.role === Role.MENTOR) {
      const ids = await this.access.mentorStudentIds(actor.id);
      const parents = ids.length
        ? await this.ds.query(
            `SELECT u.id AS "parentId", u.full_name AS "parentName", s.id AS "studentId", s.full_name AS "studentName"
               FROM parent_students ps JOIN users u ON u.id = ps.parent_id AND u.deleted_at IS NULL JOIN students s ON s.id = ps.student_id
              WHERE ps.student_id = ANY($1) AND ps.deleted_at IS NULL ORDER BY s.full_name, u.full_name`,
            [ids],
          )
        : [];
      return { mentors: [], admin: false, parents };
    }
    const parents = await this.ds.query(
      `SELECT u.id AS "parentId", u.full_name AS "parentName", string_agg(s.full_name, ', ' ORDER BY s.full_name) AS "studentName", NULL AS "studentId"
         FROM users u JOIN parent_students ps ON ps.parent_id = u.id AND ps.deleted_at IS NULL JOIN students s ON s.id = ps.student_id AND s.deleted_at IS NULL
        WHERE u.role = 'PARENT' AND u.deleted_at IS NULL GROUP BY u.id ORDER BY u.full_name`,
    );
    return { mentors: [], admin: false, parents };
  }

  private async activeAdminIds() {
    const rows = await this.ds.getRepository(User).find({ where: { role: Role.ADMIN, status: UserStatus.ACTIVE }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  private async join(threadId: string, userIds: string[]) {
    if (!userIds.length) return;
    await this.participants()
      .createQueryBuilder()
      .insert()
      .values(userIds.map((userId) => ({ threadId, userId })))
      .orIgnore()
      .execute();
  }

  /** Find or create a thread. Ownership is checked: a parent only with mentors of own children, a mentor only with parents of own students. */
  async open(actor: Actor, dto: { kind: ThreadKind; mentorId?: string; parentId?: string; studentId?: string }) {
    let parentId: string;
    let mentorId: string | null = null;
    let studentId: string | null = null;
    if (dto.kind === ThreadKind.ADMIN) {
      if (actor.role === Role.MENTOR) throw new ForbiddenException('Менторы пишут администрации через задачи');
      parentId = actor.role === Role.PARENT ? actor.id : (dto.parentId ?? '');
      if (!parentId) throw new BadRequestException('Укажите родителя');
    } else {
      if (!dto.studentId) throw new BadRequestException('Укажите ребёнка');
      studentId = dto.studentId;
      if (actor.role === Role.PARENT) {
        parentId = actor.id;
        if (!(await this.access.parentStudentIds(actor.id)).includes(studentId)) throw new ForbiddenException('Нет доступа к этому ребёнку');
        const ok = await this.ds.query(
          `SELECT 1 FROM group_enrollments e JOIN groups g ON g.id = e.group_id
            WHERE e.student_id = $1 AND g.mentor_id = $2 AND e.deleted_at IS NULL AND (e.end_date IS NULL OR e.end_date >= now()::date - 30) LIMIT 1`,
          [studentId, dto.mentorId],
        );
        if (!ok.length) throw new ForbiddenException('Это не ментор вашего ребёнка');
        mentorId = dto.mentorId!;
      } else {
        if (!dto.parentId) throw new BadRequestException('Укажите родителя');
        parentId = dto.parentId;
        mentorId = actor.role === Role.MENTOR ? actor.id : (dto.mentorId ?? null);
        if (!mentorId) throw new BadRequestException('Укажите ментора');
        if (actor.role === Role.MENTOR && !(await this.access.mentorStudentIds(actor.id)).includes(studentId))
          throw new ForbiddenException('Это не ваш ученик');
        const link = await this.ds.query(`SELECT 1 FROM parent_students WHERE parent_id = $1 AND student_id = $2 AND deleted_at IS NULL`, [
          parentId,
          studentId,
        ]);
        if (!link.length) throw new ForbiddenException('Это не родитель этого ребёнка');
      }
    }
    const parent = await this.ds.getRepository(User).findOne({ where: { id: parentId, role: Role.PARENT } });
    if (!parent) throw new NotFoundException('Родитель не найден');

    const where =
      dto.kind === ThreadKind.ADMIN ? { kind: ThreadKind.ADMIN, parentId } : { kind: ThreadKind.MENTOR, parentId, mentorId: mentorId!, studentId: studentId! };
    let t = await this.threads().findOne({ where });
    if (!t) {
      try {
        t = await this.threads().save(this.threads().create({ ...where, mentorId, studentId }));
      } catch {
        t = await this.threads().findOneOrFail({ where }); // created concurrently
      }
    }
    await this.join(t.id, dto.kind === ThreadKind.ADMIN ? [parentId, ...(await this.activeAdminIds())] : [parentId, mentorId!]);
    return { id: t.id };
  }

  private async view(m: Message, authors: Map<string, { fullName: string; role: Role }>) {
    const a = authors.get(m.authorId);
    return {
      id: m.id,
      threadId: m.threadId,
      authorId: m.authorId,
      authorName: a?.fullName ?? 'Пользователь',
      authorRole: a?.role ?? null,
      text: m.text,
      createdAt: m.createdAt,
      attachments: await Promise.all(m.attachments.map((f) => this.fileView(f))),
    };
  }

  private async authors(ids: string[]) {
    const rows = ids.length
      ? await this.ds.getRepository(User).find({ where: { id: In([...new Set(ids)]) }, select: { id: true, fullName: true, role: true } })
      : [];
    return new Map(rows.map((u) => [u.id, { fullName: u.fullName, role: u.role }]));
  }

  async messages(actor: Actor, threadId: string, before?: string) {
    const t = await this.assertThread(actor, threadId);
    const qb = this.ds.getRepository(Message).createQueryBuilder('m').where('m.thread_id = :threadId', { threadId }).orderBy('m.created_at', 'DESC').take(51);
    if (before) qb.andWhere('m.created_at < :before', { before });
    const rows = await qb.getMany();
    const page = rows.slice(0, 50).reverse();
    const authors = await this.authors(page.map((m) => m.authorId));
    const parts = await this.participants().find({ where: { threadId } });
    // "read" ticks: the latest time anyone else in the thread read it
    const othersReadAt = parts
      .filter((p) => p.userId !== actor.id && p.lastReadAt)
      .map((p) => p.lastReadAt!.getTime())
      .sort((a, b) => b - a)[0];
    return {
      thread: t,
      items: await Promise.all(page.map((m) => this.view(m, authors))),
      hasMore: rows.length > 50,
      othersReadAt: othersReadAt ? new Date(othersReadAt) : null,
    };
  }

  async send(actor: Actor, threadId: string, text: string, file?: ChatUpload) {
    try {
      const t = await this.assertThread(actor, threadId);
      const body = (text ?? '').trim();
      if (!body && !file) throw new BadRequestException('Пустое сообщение');
      if (body.length > 4000) throw new BadRequestException('Сообщение слишком длинное');
      const attachments: ChatAttachment[] = file ? [await this.storeFile(threadId, file)] : [];
      const msg = await this.ds.getRepository(Message).save(this.ds.getRepository(Message).create({ threadId, authorId: actor.id, text: body, attachments }));
      const preview = body ? body.slice(0, 160) : attachments[0].kind === 'image' ? 'Фото' : `Файл: ${attachments[0].name}`.slice(0, 160);
      await this.threads().update(threadId, { lastMessageAt: msg.createdAt, lastMessagePreview: preview, lastAuthorId: actor.id });
      await this.join(threadId, [actor.id]);
      await this.participants().update({ threadId, userId: actor.id }, { lastReadAt: msg.createdAt });

      const parts = await this.participants().find({ where: { threadId } });
      const users = await this.ds.getRepository(User).find({ where: { id: In(parts.map((p) => p.userId)) }, select: { id: true, role: true, status: true } });
      const roleOf = new Map(users.map((u) => [u.id, u.role]));
      const view = await this.view(msg, await this.authors([actor.id]));
      const admins = await this.activeAdminIds();
      this.realtime.toUsers([...new Set([...parts.map((p) => p.userId), ...admins])], 'chat.message', view);

      // who should be notified: the other side (an admin writing does not ping other admins)
      const recipients = parts.filter((p) => p.userId !== actor.id && !(actor.role === Role.ADMIN && roleOf.get(p.userId) === Role.ADMIN));
      const [author] = await this.ds.query(`SELECT full_name AS "fullName" FROM users WHERE id = $1`, [actor.id]);
      for (const p of recipients) {
        const role = roleOf.get(p.userId);
        if (!role) continue;
        await this.notifications.notify([p.userId], {
          type: 'chat.message',
          title: actor.role === Role.ADMIN && t.kind === ThreadKind.ADMIN ? 'Администрация S7' : author.fullName,
          body: preview,
          link: `${HOME[role]}?thread=${threadId}`,
          // one notification per unread batch: the key changes after the recipient reads the thread
          dedupKey: `chat:${threadId}:${p.lastReadAt?.getTime() ?? 0}`,
          data: { threadId },
          external: true,
        });
        this.realtime.toUser(p.userId, 'counters', {});
      }
      return view;
    } finally {
      if (file) await unlink(file.path).catch(() => undefined);
    }
  }

  async read(actor: Actor, threadId: string) {
    const t = await this.assertThread(actor, threadId);
    const existing = await this.participants().findOne({ where: { threadId, userId: actor.id } });
    // admins silently looking into a mentor thread do not become its participants
    if (!existing && actor.role === Role.ADMIN && t.kind === ThreadKind.MENTOR) return { ok: true };
    if (!existing) await this.join(threadId, [actor.id]);
    const at = new Date();
    await this.participants().update({ threadId, userId: actor.id }, { lastReadAt: at });
    await this.ds.query(
      `UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL AND type = 'chat.message' AND data->>'threadId' = $2`,
      [actor.id, threadId],
    );
    const parts = await this.participants().find({ where: { threadId } });
    this.realtime.toUsers(
      parts.map((p) => p.userId),
      'chat.read',
      { threadId, userId: actor.id, at },
    );
    this.realtime.toUser(actor.id, 'counters', {});
    return { ok: true };
  }

  private async storeFile(threadId: string, file: ChatUpload): Promise<ChatAttachment> {
    const maxMb = Number(await this.settings.get('chat.maxAttachmentMb')) || 10;
    if (file.size > maxMb * 1024 * 1024) throw new BadRequestException(`Файл больше ${maxMb} МБ`);
    const id = randomUUID();
    const ext = extname(file.originalname).toLowerCase();
    if (IMAGE.test(file.mimetype) || ['.jpg', '.jpeg', '.png', '.webp', '.heic'].includes(ext)) {
      const buf = await sharp(await readFile(file.path))
        .rotate()
        .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
      const key = `chat/${threadId}/${id}.webp`;
      await this.storage.put(key, buf, 'image/webp');
      return { key, kind: 'image', name: file.originalname.slice(0, 120), size: buf.length, contentType: 'image/webp' };
    }
    if (!ALLOWED_FILES.includes(file.mimetype) && ext !== '.pdf') throw new BadRequestException('Можно отправить фото или PDF');
    const key = `chat/${threadId}/${id}.pdf`;
    await this.storage.putFile(key, file.path, 'application/pdf');
    return { key, kind: 'file', name: file.originalname.slice(0, 120), size: file.size, contentType: 'application/pdf' };
  }

  private async fileView(f: ChatAttachment) {
    const token = await this.jwt.signAsync({ k: f.key, n: f.name }, { secret: this.fileSecret, expiresIn: 6 * 3600 });
    return { ...f, url: `/api/chat-files/${token}` };
  }

  async fileByToken(token: string) {
    let payload: { k: string; n: string };
    try {
      payload = await this.jwt.verifyAsync(token, { secret: this.fileSecret });
    } catch {
      throw new ForbiddenException('Ссылка устарела — обновите страницу');
    }
    if (!payload.k.startsWith('chat/')) throw new ForbiddenException();
    return { ...(await this.storage.getObject(payload.k)), name: payload.n };
  }
}
