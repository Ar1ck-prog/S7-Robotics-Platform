import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { AppBaseEntity } from '../common/entities/base.entity';
import { Branch } from '../center/center.entities';

export enum Role {
  ADMIN = 'ADMIN',
  /** Legacy network-wide administrator role. New accounts should use SUPER_ADMIN. */
  SUPER_ADMIN = 'SUPER_ADMIN',
  /** Administrator scoped to one or more branch memberships. */
  BRANCH_ADMIN = 'BRANCH_ADMIN',
  MENTOR = 'MENTOR',
  PARENT = 'PARENT',
}

export enum UserStatus {
  INVITED = 'invited',
  ACTIVE = 'active',
  BLOCKED = 'blocked',
}

@Entity('users')
@Index('uq_users_phone', ['phone'], { unique: true, where: 'deleted_at IS NULL' })
@Index('uq_users_email', ['email'], { unique: true, where: 'deleted_at IS NULL AND email IS NOT NULL' })
export class User extends AppBaseEntity {
  @Column({ type: 'enum', enum: Role, enumName: 'user_role' }) role: Role;
  @Column({ type: 'varchar', length: 160 }) fullName: string;
  @Column({ type: 'varchar', length: 120, nullable: true }) position: string | null;
  @Column({ type: 'varchar', length: 20 }) phone: string;
  @Column({ type: 'varchar', length: 160, nullable: true }) email: string | null;
  @Column({ type: 'varchar', length: 255, nullable: true, select: false }) passwordHash: string | null;
  @Column({ type: 'enum', enum: UserStatus, enumName: 'user_status', default: UserStatus.INVITED }) status: UserStatus;
  @Column({ type: 'varchar', length: 255, nullable: true }) avatarKey: string | null;
  @Column({ type: 'int', default: 0 }) failedLoginCount: number;
  @Column({ type: 'timestamptz', nullable: true }) lockedUntil: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) lastLoginAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) consentAt: Date | null;
  @Column({ type: 'varchar', length: 5, default: 'ru' }) locale: string;
  @Column({ type: 'varchar', length: 32, nullable: true }) telegramChatId: string | null;
}

@Entity('user_branches')
@Index('uq_user_branches_user_branch', ['userId', 'branchId'], { unique: true, where: 'deleted_at IS NULL' })
export class UserBranch extends AppBaseEntity {
  @Column({ type: 'uuid' }) userId: string;
  @Column({ type: 'uuid' }) branchId: string;
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' }) user: User;
  @ManyToOne(() => Branch, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'branch_id' }) branch: Branch;
}

export type PublicUser = Omit<User, 'passwordHash' | 'failedLoginCount' | 'lockedUntil' | 'deletedAt'>;

export function toPublicUser(u: User): PublicUser {
  const { passwordHash: _p, failedLoginCount: _f, lockedUntil: _l, deletedAt: _d, ...rest } = u as User;
  return rest;
}

/** Centre-wide administrator: ADMIN or SUPER_ADMIN (the guard lets SUPER_ADMIN through every ADMIN route). */
export const isAdminRole = (role: Role | string | null | undefined) => role === Role.ADMIN || role === Role.SUPER_ADMIN;
