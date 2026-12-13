/**
 * Prints a one-time personal link for every administrator who has not activated their account yet.
 * Each person opens their own link and enters their phone (the login), email and password.
 *
 *   npm run db:admin-links                      admins still «приглашён»
 *   npm run db:admin-links -- --mentors         also mentors
 *   npm run db:admin-links -- --all             also those already active (re-confirm contacts)
 *   npm run db:admin-links -- --name Арлан      only matching names (repeatable)
 *   npm run db:admin-links -- --days 3          link lifetime, default 7 days
 *   npm run db:admin-links:prod                 the same on a built server (node dist/...)
 *
 * Links are built from APP_URL — set it to the site address first. Send each link privately: it opens the account.
 */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { issueSetupLinks } from '../auth/setup-links';
import { loadEnv } from '../config/env';
import { buildDataSourceOptions } from './data-source';

function args() {
  const a = process.argv.slice(2);
  const names: string[] = [];
  let days = 7;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--name' && a[i + 1]) names.push(a[++i]);
    if (a[i] === '--days' && a[i + 1]) days = Math.max(1, Math.min(30, Number(a[++i]) || 7));
  }
  return { names, days, all: a.includes('--all'), mentors: a.includes('--mentors') };
}

async function main() {
  const env = loadEnv();
  const o = args();
  if (/localhost|127\.0\.0\.1/.test(env.APP_URL)) console.warn(`[links] APP_URL = ${env.APP_URL} — on a server set it to the site address, otherwise links lead to localhost`);
  const ds = await new DataSource(buildDataSourceOptions()).initialize();
  try {
    const links = await issueSetupLinks(ds, { appUrl: env.APP_URL, ...o });
    if (!links.length) {
      console.log(o.all ? '[links] nobody matched' : '[links] every administrator is already active (use --all to send new links anyway)');
      return;
    }
    console.log(`\nPersonal links, valid ${o.days} d. Send each one privately — it opens the account:\n`);
    for (const l of links) {
      console.log(`${l.role === 'MENTOR' ? 'Ментор' : 'Админ '}  ${l.fullName}${l.needsPhone ? '  (введёт свой номер)' : ''}`);
      console.log(`        ${l.url}\n`);
    }
  } finally {
    await ds.destroy();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
