/**
 * Sets up the real S7 Robotics centre in a (production) database. Safe to run again: nothing is duplicated.
 *   npm run db:center            (dev, ts-node)
 *   npm run db:center:prod       (built, node dist/...)
 *
 * 1. Creates the 4 branches from center-data.ts that do not exist yet (matched by name).
 * 2. Fills «Партнёры и доли» if it is still empty (--force overwrites it).
 * 3. Invites the administrators listed in center.local.json (gitignored — it holds phone numbers):
 *      { "admins": [ { "fullName": "Батырхан Амантай", "phone": "+7 701 ..." }, ... ] }
 *    An admin already there with the same name only gets the phone (and keeps the password).
 *    Others are created as «приглашён» without a password; then in Пользователи press «Пригласить снова»
 *    and send the link, or the person signs in by an SMS/Telegram code.
 */
import 'reflect-metadata';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { Branch } from '../center/center.entities';
import { normalizePhone } from '../common/phone';
import { Setting } from '../settings/setting.entity';
import type { PartnerShare } from '../settings/settings.defaults';
import { Role, User, UserStatus } from '../users/user.entity';
import { CENTER_BRANCHES, CENTER_PARTNERS } from './center-data';
import { buildDataSourceOptions } from './data-source';

interface LocalFile {
  admins?: { fullName: string; phone: string; position?: string }[];
}

async function main() {
  const force = process.argv.includes('--force');
  const ds = await new DataSource(buildDataSourceOptions()).initialize();
  try {
    await ds.transaction(async (m) => {
      const branches = m.getRepository(Branch);
      for (const b of CENTER_BRANCHES) {
        if (await branches.findOne({ where: { name: b.name } })) continue;
        await branches.save({ name: b.name, address: b.address, phone: null, isActive: true });
        console.log(`[center] branch created: ${b.name}`);
      }

      const users = m.getRepository(User);
      const file = join(process.cwd(), 'center.local.json');
      const local: LocalFile = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
      if (!local.admins?.length) console.log('[center] center.local.json not found or empty — no admins invited');
      for (const a of local.admins ?? []) {
        const phone = normalizePhone(a.phone);
        if (!phone) throw new Error(`bad phone for ${a.fullName}: ${a.phone}`);
        const position = a.position ?? CENTER_PARTNERS.find((p) => p.fullName === a.fullName)?.position ?? null;
        const existing = await users.findOne({ where: { phone } });
        // an admin already in the database under this name (e.g. from the demo seed) gets the real phone instead of a twin
        const sameName = existing ? null : await users.findOne({ where: { role: Role.ADMIN, fullName: a.fullName } });
        if (existing) {
          if (existing.role !== Role.ADMIN) throw new Error(`${phone} already belongs to a ${existing.role}, not an admin`);
          await users.save(Object.assign(existing, { fullName: a.fullName, position }));
          console.log(`[center] admin updated: ${a.fullName}`);
        } else if (sameName) {
          await users.save(Object.assign(sameName, { phone, position }));
          console.log(`[center] admin phone set: ${a.fullName} ${phone}`);
        } else {
          await users.save(users.create({ role: Role.ADMIN, fullName: a.fullName, position, phone, status: UserStatus.INVITED }));
          console.log(`[center] admin invited: ${a.fullName} ${phone}`);
        }
      }

      const settings = m.getRepository(Setting);
      const current = await settings.findOne({ where: { key: 'partners.shares' } });
      if (current && Array.isArray(current.value) && current.value.length && !force) {
        console.log('[center] partner shares already set — kept (use --force to overwrite)');
      } else {
        const admins = await users.find({ where: { role: Role.ADMIN } });
        const shares: PartnerShare[] = CENTER_PARTNERS.map((p) => ({
          name: p.fullName,
          userId: admins.find((u) => u.fullName === p.fullName)?.id ?? null,
          percent: p.percent,
        }));
        await settings.save({ key: 'partners.shares', value: shares, updatedById: null });
        console.log(`[center] partner shares set: ${shares.map((s) => `${s.name} ${s.percent}%`).join(', ')}`);
      }
    });
    console.log('[center] done');
  } finally {
    await ds.destroy();
  }
}

main().catch((e) => {
  console.error('[center] failed:', (e as Error).message);
  process.exit(1);
});
