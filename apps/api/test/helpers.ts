import { INestApplication } from '@nestjs/common';
import { Test, TestingModuleBuilder } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { AuthService } from '../src/auth/auth.service';
import { configureApp } from '../src/bootstrap-app';
import { Role, User, UserStatus } from '../src/users/user.entity';

export interface TestCtx {
  app: INestApplication;
  ds: DataSource;
  http: () => ReturnType<typeof request>;
}

/** `configure` swaps providers, e.g. the AI engine for a fake. */
export async function createTestApp(configure?: (b: TestingModuleBuilder) => TestingModuleBuilder): Promise<TestCtx> {
  const builder = Test.createTestingModule({ imports: [AppModule] });
  const mod = await (configure ? configure(builder) : builder).compile();
  // same options as main.ts: rawBody is required for the Meta webhook HMAC
  const app = mod.createNestApplication({ logger: ['error'], rawBody: true });
  configureApp(app);
  await app.init();
  const ds = app.get(DataSource);
  await resetDatabase(ds);
  return { app, ds, http: () => request(app.getHttpServer()) };
}

/** Each test file starts from an empty centre: files share one DB and totals/numbering are centre-wide. */
async function resetDatabase(ds: DataSource) {
  const [{ db }] = await ds.query(`SELECT current_database() AS db`);
  if (!String(db).endsWith('_test')) throw new Error(`Refusing to wipe "${db}": e2e tests need a *_test database`);
  const tables: { tablename: string }[] = await ds.query(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('migrations', 'settings')`,
  );
  if (tables.length) await ds.query(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
}

// random start per test file: files run in sequence against one database
let phoneSeq = 1_000_000 + Math.floor(Math.random() * 8_000_000);
export function uniquePhone() {
  phoneSeq += 1;
  return `+7705${String(phoneSeq).padStart(7, '0')}`;
}

export async function createUser(ds: DataSource, role: Role, opts: Partial<User> & { password?: string } = {}) {
  const { password = 'Passw0rd!', ...rest } = opts;
  const repo = ds.getRepository(User);
  return repo.save(
    repo.create({
      role,
      fullName: `${role} ${phoneSeq}`,
      phone: uniquePhone(),
      status: UserStatus.ACTIVE,
      consentAt: new Date(),
      passwordHash: await AuthService.hashPassword(password),
      ...rest,
    }),
  );
}

export async function login(ctx: TestCtx, user: User, password = 'Passw0rd!') {
  const res = await ctx.http().post('/api/auth/login').send({ login: user.phone, password }).expect(200);
  return res.body.accessToken as string;
}

export async function asRole(ctx: TestCtx, role: Role, opts: Partial<User> = {}) {
  const user = await createUser(ctx.ds, role, opts);
  const token = await login(ctx, user);
  return { user, token, auth: { Authorization: `Bearer ${token}` } };
}
