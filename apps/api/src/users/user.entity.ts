import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../common/entities/base.entity';

export enum Role {
  ADMIN = 'ADMIN',
  MENTOR = 'MENTOR',
  PARENT = 'PARENT',
}

export enum UserStatus {
  INVITED = 'invited',
  ACTIVE = 'active',
  BLOCKED = 'blocked',
}

/** Exactly three account types. Children have no accounts (see Student). */
@Entity('users')
@Index('uq_users_phone', ['phone'], { unique: true, where: 'deleted_at IS NULL' })
@Index('uq_users_email', ['email'], { unique: true, where: 'deleted_at IS NULL AND email IS NOT NULL' })
export class User extends AppBaseEntity {
  @Column({ type: 'enum', enum: Role, enumName: 'user_role' })
  role: Role;

  @Column({ type: 'varchar', length: 160 })
  fullName: string;

  /** Job title shown next to the name: «Генеральный директор (CEO)», «Партнёр», «Ментор LEGO». */
  @Column({ type: 'varchar', length: 120, nullable: true })
  position: string | null;

  /** Normalized E.164-ish: +77011234567 */
  @Column({ type: 'varchar', length: 20 })
  phone: string;

  @Column({ type: 'varchar', length: 160, nullable: true })
  email: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true, select: false })
  passwordHash: string | null;

  @Column({ type: 'enum', enum: UserStatus, enumName: 'user_status', default: UserStatus.INVITED })
  status: UserStatus;

  @Column({ type: 'varchar', length: 255, nullable: true })
  avatarKey: string | null;

  @Column({ type: 'int', default: 0 })
  failedLoginCount: number;

  @Column({ type: 'timestamptz', nullable: true })
  lockedUntil: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastLoginAt: Date | null;

  /** Personal-data processing consent (Law of RK "On personal data"), given when accepting the invite. */
  @Column({ type: 'timestamptz', nullable: true })
  consentAt: Date | null;

  @Column({ type: 'varchar', length: 5, default: 'ru' })
  locale: string;

  /** Telegram chat linked through the S7 bot: login codes and notifications go there. */
  @Column({ type: 'varchar', length: 32, nullable: true })
  telegramChatId: string | null;
}

export type PublicUser = Omit<User, 'passwordHash' | 'failedLoginCount' | 'lockedUntil' | 'deletedAt'>;

export function toPublicUser(u: User): PublicUser {
  const { passwordHash: _p, failedLoginCount: _f, lockedUntil: _l, deletedAt: _d, ...rest } = u as User;
  return rest;
}
