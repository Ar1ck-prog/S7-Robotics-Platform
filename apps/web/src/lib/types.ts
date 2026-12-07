export type Role = 'ADMIN' | 'MENTOR' | 'PARENT';
export type UserStatus = 'invited' | 'active' | 'blocked';

export interface User {
  id: string;
  role: Role;
  fullName: string;
  /** job title, e.g. «Генеральный директор (CEO)» */
  position?: string | null;
  locale?: string;
  phone: string;
  email: string | null;
  status: UserStatus;
  avatarKey: string | null;
  lastLoginAt: string | null;
  consentAt: string | null;
  createdAt: string;
}

export const ROLE_LABEL: Record<Role, string> = { ADMIN: 'Администратор', MENTOR: 'Ментор', PARENT: 'Родитель' };
export const STATUS_LABEL: Record<UserStatus, string> = { invited: 'Приглашён', active: 'Активен', blocked: 'Заблокирован' };
