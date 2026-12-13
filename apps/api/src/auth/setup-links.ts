import { DataSource, In, IsNull, Not } from 'typeorm';
import { AuditLog } from '../audit/audit-log.entity';
import { randomToken, sha256 } from '../common/crypto';
import { isPlaceholderPhone } from '../common/phone';
import { Role, User, UserStatus } from '../users/user.entity';
import { InvitePurpose, UserInvite } from './auth-token.entity';

export interface SetupLinkOptions {
  appUrl: string;
  /** how long a link works */
  days?: number;
  /** also people who already activated their account (they re-confirm phone, email and password) */
  all?: boolean;
  /** also mentors, not only administrators */
  mentors?: boolean;
  /** only people whose name contains one of these */
  names?: string[];
}

export interface SetupLink {
  fullName: string;
  role: Role;
  url: string;
  expiresAt: Date;
  /** the account still has a placeholder number: the person must enter their own */
  needsPhone: boolean;
}

/**
 * One-time personal links for the first sign-in on a fresh server: the person opens it, enters their own phone
 * (the login), email and password. Earlier unused links of the same person stop working. Used by `npm run db:admin-links`.
 */
export async function issueSetupLinks(ds: DataSource, o: SetupLinkOptions): Promise<SetupLink[]> {
  // every administrator kind: the head admin is SUPER_ADMIN since multibranch, branch admins are BRANCH_ADMIN
  const admins = [Role.SUPER_ADMIN, Role.ADMIN, Role.BRANCH_ADMIN];
  const roles = o.mentors ? [...admins, Role.MENTOR] : admins;
  let people = await ds.getRepository(User).find({
    where: { role: In(roles), status: o.all ? Not(UserStatus.BLOCKED) : UserStatus.INVITED },
    order: { role: 'ASC', fullName: 'ASC' },
  });
  const names = (o.names ?? []).map((n) => n.toLowerCase());
  if (names.length) people = people.filter((p) => names.some((n) => p.fullName.toLowerCase().includes(n)));

  const days = o.days ?? 7;
  const base = o.appUrl.replace(/\/$/, '');
  const out: SetupLink[] = [];
  await ds.transaction(async (m) => {
    for (const p of people) {
      const token = randomToken(32);
      const expiresAt = new Date(Date.now() + days * 86_400_000);
      await m.update(UserInvite, { userId: p.id, purpose: InvitePurpose.INVITE, usedAt: IsNull() }, { usedAt: new Date() });
      await m.insert(UserInvite, { userId: p.id, purpose: InvitePurpose.INVITE, tokenHash: sha256(token), expiresAt, createdById: null });
      await m.insert(AuditLog, { actorId: null, actorName: 'db:admin-links', action: 'user.invite', entityType: 'user', entityId: p.id, data: { expiresAt } });
      out.push({ fullName: p.fullName, role: p.role, url: `${base}/invite/${token}`, expiresAt, needsPhone: isPlaceholderPhone(p.phone) });
    }
  });
  return out;
}
