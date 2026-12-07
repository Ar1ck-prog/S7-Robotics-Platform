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

  /** Admin creates a mentor/parent/admin; returns a one-time invitation link to send (WhatsApp/Telegram/SMS). */
  async create(dto: CreateUserDto, actor: Actor) {
    const phone = normalizePhone(dto.phone);
    if (!phone) throw new BadRequestException('Некорректный номер телефона');
    const email = dto.email?.trim().toLowerCase() || null;
    await this.assertUnique(phone, email);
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
}
