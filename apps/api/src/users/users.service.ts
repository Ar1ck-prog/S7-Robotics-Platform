import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { InvitePurpose } from '../auth/auth-token.entity';
import { AuthService } from '../auth/auth.service';
import { Actor } from '../common/actor';
import { likeTerm, Page, pageArgs } from '../common/pagination';
import { normalizePhone } from '../common/phone';
import { AdminLimitService } from './admin-limit.service';
import { CreateUserDto, UpdateProfileDto, UpdateUserDto, UserQuery } from './users.dto';
import { PublicUser, Role, toPublicUser, User, UserStatus } from './user.entity';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly adminLimit: AdminLimitService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
  ) {}

  async list(q: UserQuery): Promise<Page<PublicUser>> {
    const { skip, take, page, pageSize } = pageArgs(q);
    const qb = this.users.createQueryBuilder('u').orderBy('u.fullName', 'ASC').skip(skip).take(take);
    if (q.role) qb.andWhere('u.role = :role', { role: q.role });
    if (q.status) qb.andWhere('u.status = :status', { status: q.status });
    const term = likeTerm(q.q);
    if (term) qb.andWhere('(u.full_name ILIKE :term OR u.phone ILIKE :term OR u.email ILIKE :term)', { term });
    const [items, total] = await qb.getManyAndCount();
    return { items: items.map(toPublicUser), total, page, pageSize };
  }

  async get(id: string) {
    const u = await this.users.findOne({ where: { id } });
    if (!u) throw new NotFoundException('Пользователь не найден');
    return u;
  }

  private async assertUnique(phone: string, email: string | null, exceptId?: string) {
    const byPhone = await this.users.findOne({ where: { phone } });
    if (byPhone && byPhone.id !== exceptId) throw new ConflictException('Пользователь с таким телефоном уже есть');
    if (email) {
      const byEmail = await this.users.createQueryBuilder('u').where('lower(u.email) = :e', { e: email }).getOne();
      if (byEmail && byEmail.id !== exceptId) throw new ConflictException('Пользователь с таким email уже есть');
    }
  }

  /** A staff member's administrator identity must not be reused for a mentor account. */
  private async assertMentorNameAvailable(fullName: string, role: Role, exceptId?: string) {
    if (role !== Role.MENTOR) return;
    const normalized = fullName.trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru-RU');
    const admins = await this.users
      .createQueryBuilder('u')
      .where('u.deleted_at IS NULL')
      .andWhere('u.role IN (:...roles)', { roles: [Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN] })
      .getMany();
    if (admins.some((admin) => admin.id !== exceptId && admin.fullName.trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru-RU') === normalized)) {
      throw new ConflictException('Нельзя создать ментора с именем действующего администратора');
    }
  }

  /** Admin creates a mentor/parent/admin; returns a one-time invitation link to send (WhatsApp/Telegram/SMS). */
  async create(dto: CreateUserDto, actor: Actor) {
    const phone = normalizePhone(dto.phone);
    if (!phone) throw new BadRequestException('Некорректный номер телефона');
    const email = dto.email?.trim().toLowerCase() || null;
    await this.assertUnique(phone, email);
    await this.assertMentorNameAvailable(dto.fullName, dto.role);
    if (dto.role === Role.ADMIN) await this.adminLimit.assertCanActivate();

    const user = await this.users.save(
      this.users.create({ role: dto.role, fullName: dto.fullName.trim(), position: dto.position?.trim() || null, phone, email, status: UserStatus.INVITED }),
    );
    await this.audit.log(actor, 'user.create', 'user', user.id, { role: user.role, fullName: user.fullName, phone });
    const invite = await this.auth.issueInvite(user.id, InvitePurpose.INVITE, actor);
    return { user: toPublicUser(user), invite };
  }

  async update(id: string, dto: UpdateUserDto & { locale?: string }, actor: Actor) {
    const user = await this.get(id);
    const before = toPublicUser(user);
    const patch: Partial<User> = {};
    if (dto.fullName) patch.fullName = dto.fullName.trim();
    if (dto.phone) {
      const phone = normalizePhone(dto.phone);
      if (!phone) throw new BadRequestException('Некорректный номер телефона');
      patch.phone = phone;
    }
    if (dto.email !== undefined) patch.email = dto.email?.trim().toLowerCase() || null;
    if (dto.position !== undefined) patch.position = dto.position?.trim() || null;
    if ('locale' in dto && dto.locale) patch.locale = dto.locale as string;
    if (dto.role && dto.role !== user.role) {
      if (user.id === actor.id) throw new ForbiddenException('Нельзя менять собственную роль');
      if (dto.role === Role.ADMIN && user.status !== UserStatus.BLOCKED) await this.adminLimit.assertCanActivate(user.id);
      patch.role = dto.role;
    }
    await this.assertMentorNameAvailable(patch.fullName ?? user.fullName, patch.role ?? user.role, user.id);
    await this.assertUnique(patch.phone ?? user.phone, patch.email !== undefined ? patch.email : user.email, user.id);
    await this.users.update(id, patch);
    await this.audit.log(actor, 'user.update', 'user', id, { before, after: patch });
    return toPublicUser(await this.get(id));
  }

  async updateProfile(actor: Actor, dto: UpdateProfileDto) {
    return this.update(actor.id, dto, actor);
  }

  async reinvite(id: string, actor: Actor) {
    const user = await this.get(id);
    if (user.status !== UserStatus.INVITED) throw new BadRequestException('Пользователь уже активировал аккаунт — используйте сброс пароля');
    return this.auth.issueInvite(id, InvitePurpose.INVITE, actor);
  }

  async resetPasswordLink(id: string, actor: Actor) {
    const user = await this.get(id);
    if (user.status === UserStatus.BLOCKED) throw new BadRequestException('Сначала разблокируйте пользователя');
    return this.auth.issueInvite(id, user.status === UserStatus.INVITED ? InvitePurpose.INVITE : InvitePurpose.RESET, actor);
  }

  async block(id: string, actor: Actor) {
    if (id === actor.id) throw new ForbiddenException('Нельзя заблокировать самого себя');
    const user = await this.get(id);
    await this.users.update(id, { status: UserStatus.BLOCKED });
    await this.auth.revokeAllSessions(id);
    await this.audit.log(actor, 'user.block', 'user', id, { previous: user.status });
    return toPublicUser(await this.get(id));
  }

  async unblock(id: string, actor: Actor) {
    const user = await this.get(id);
    if (user.status !== UserStatus.BLOCKED) return toPublicUser(user);
    if (user.role === Role.ADMIN) await this.adminLimit.assertCanActivate(user.id);
    const hasPassword = await this.users
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .where('u.id = :id', { id })
      .getOne()
      .then((u) => !!u?.passwordHash);
    await this.users.update(id, { status: hasPassword ? UserStatus.ACTIVE : UserStatus.INVITED, failedLoginCount: 0, lockedUntil: null });
    await this.audit.log(actor, 'user.unblock', 'user', id);
    return toPublicUser(await this.get(id));
  }

  async remove(id: string, actor: Actor) {
    if (id === actor.id) throw new ForbiddenException('Нельзя удалить самого себя');
    await this.get(id);
    await this.users.softDelete(id);
    await this.auth.revokeAllSessions(id);
    await this.audit.log(actor, 'user.delete', 'user', id);
    return { ok: true };
  }

  async adminStats() {
    return { admins: await this.adminLimit.countAdmins() };
  }

  /**
   * «Доступ родителям»: every parent with their children and how far they got — no link yet, link sent (still valid
   * or expired), signed in. The admin works through this list after importing the families.
   */
  async parentAccess(): Promise<ParentAccessRow[]> {
    return this.users.query(
      `SELECT u.id, u.full_name AS "fullName", u.phone, u.status, u.last_login_at AS "lastLoginAt",
              (SELECT max(i.created_at) FROM user_invites i WHERE i.user_id = u.id AND i.purpose = 'invite') AS "invitedAt",
              EXISTS (SELECT 1 FROM user_invites i WHERE i.user_id = u.id AND i.used_at IS NULL AND i.expires_at > now()) AS "linkActive",
              COALESCE(array_agg(s.full_name ORDER BY s.full_name) FILTER (WHERE s.id IS NOT NULL), '{}') AS children
         FROM users u
         LEFT JOIN parent_students ps ON ps.parent_id = u.id AND ps.deleted_at IS NULL
         LEFT JOIN students s ON s.id = ps.student_id AND s.deleted_at IS NULL
        WHERE u.role = 'PARENT' AND u.deleted_at IS NULL
        GROUP BY u.id
        ORDER BY u.full_name`,
    );
  }

  /**
   * One-time links for parents who have not activated their account (each sets their own password and gives consent
   * to data processing on the link page). Passwords are never generated or sent: the admin would know them and they
   * would sit in chat histories.
   */
  async parentInvites(dto: { ids?: string[]; onlyWithoutLink?: boolean }, actor: Actor) {
    let rows = (await this.parentAccess()).filter((p) => p.status === UserStatus.INVITED);
    if (dto.ids?.length) rows = rows.filter((p) => dto.ids!.includes(p.id));
    if (dto.onlyWithoutLink) rows = rows.filter((p) => !p.linkActive);
    const out: (Pick<ParentAccessRow, 'id' | 'fullName' | 'phone' | 'children'> & { url: string; expiresAt: Date })[] = [];
    for (const p of rows) {
      const { url, expiresAt } = await this.auth.issueInvite(p.id, InvitePurpose.INVITE, actor);
      out.push({ id: p.id, fullName: p.fullName, phone: p.phone, children: p.children, url, expiresAt });
    }
    return out;
  }
}

export interface ParentAccessRow {
  id: string;
  fullName: string;
  phone: string;
  status: UserStatus;
  lastLoginAt: Date | null;
  invitedAt: Date | null;
  linkActive: boolean;
  children: string[];
}
