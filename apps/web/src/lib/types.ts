import { tr } from '@/lib/i18n';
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

export const ROLE_LABEL: Record<Role, string> = { ADMIN: tr('Администратор'), MENTOR: tr('Ментор'), PARENT: tr('Родитель') };
export const STATUS_LABEL: Record<UserStatus, string> = { invited: tr('Приглашён'), active: tr('Активен'), blocked: tr('Заблокирован') };
