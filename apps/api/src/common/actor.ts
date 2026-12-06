import { Role } from '../users/user.entity';

/** The authenticated user performing a request (attached by AuthGuard). */
export interface Actor {
  id: string;
  role: Role;
  fullName: string;
  phone: string;
  ip?: string | null;
}

/** System actor for background jobs (reminders, scheduled invoices). */
export const SYSTEM_ACTOR: Actor = {
  id: '00000000-0000-0000-0000-000000000000',
  role: Role.ADMIN,
  fullName: 'Система',
  phone: '',
  ip: null,
};
