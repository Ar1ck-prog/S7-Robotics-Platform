import { Role } from '../users/user.entity';

/** Authenticated user performing a request. branchIds is loaded by AuthGuard. */
export interface Actor {
  id: string;
  role: Role;
  fullName: string;
  phone: string;
  branchIds?: string[];
  ip?: string | null;
}

export const SYSTEM_ACTOR: Actor = {
  id: '00000000-0000-0000-0000-000000000000',
  role: Role.ADMIN,
  fullName: 'Система',
  phone: '',
  ip: null,
};
