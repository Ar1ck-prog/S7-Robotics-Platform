import { z } from 'zod';

const bool = z.union([z.boolean(), z.string()]).transform((v) => (typeof v === 'boolean' ? v : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));

/**
 * All runtime configuration comes from environment variables.
 * Switching between "own server" and "Supabase" is only a matter of changing
 * DATABASE_URL and STORAGE_* values — no code changes.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  APP_URL: z.string().default('http://localhost:5173'),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost'),
  TZ: z.string().default('Asia/Almaty'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DATABASE_SSL: bool.default(false),

  REDIS_URL: z.string().default('redis://localhost:6379'),
  QUEUES_ENABLED: bool.default(true),

  JWT_ACCESS_SECRET: z.string().min(16, 'JWT_ACCESS_SECRET must be at least 16 chars'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  REFRESH_TTL_DAYS: z.coerce.number().default(30),
  COOKIE_SECURE: bool.default(false),

  STORAGE_ENDPOINT: z.string().default('http://localhost:9000'),
  STORAGE_REGION: z.string().default('us-east-1'),
  STORAGE_BUCKET: z.string().default('s7-private'),
  STORAGE_ACCESS_KEY: z.string().default('s7minio'),
  STORAGE_SECRET_KEY: z.string().default('s7minio-secret'),
  STORAGE_FORCE_PATH_STYLE: bool.default(true),

  MEDIA_TOKEN_TTL_SECONDS: z.coerce.number().default(60),

  BOOTSTRAP_ADMIN_PHONE: z.string().optional(),
  BOOTSTRAP_ADMIN_PASSWORD: z.string().optional(),
  BOOTSTRAP_ADMIN_NAME: z.string().optional(),

  /** Telegram bot: login codes and notifications for users who linked the bot. */
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_BOT_NAME: z.string().optional(),
  TELEGRAM_WEBHOOK_SECRET: z.string().optional(),

  /** SMS gateway for login codes: none | mobizon | smsc */
  SMS_PROVIDER: z.enum(['none', 'mobizon', 'smsc']).default('none'),
  SMS_API_KEY: z.string().optional(),
  SMS_API_HOST: z.string().optional(),
  SMS_LOGIN: z.string().optional(),
  SMS_PASSWORD: z.string().optional(),
  SMS_SENDER: z.string().optional(),
  /** Development: return the login code in the API response so it can be shown on screen. Ignored in production. */
  OTP_DEV_ECHO: bool.default(true),

  /** AI assistant (Claude). Without a key every AI feature is hidden; admins can also switch it off in Settings. */
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_MODEL: z.string().default('claude-opus-5-5'),
  /** 32-byte AES key, encoded as base64/base64url or hex; separate from JWT secrets. */
  AI_SECRETS_ENCRYPTION_KEY: z.string().optional(),
  /** Development only: canned AI answers without a key, to try the screens. Ignored in production. */
  AI_DEMO: bool.default(false),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | null = null;

let dotenvLoaded = false;

/** Local dev convenience: read ./.env once if present (Node ≥ 20.12 built-in). Real env vars win. */
function loadDotenvOnce() {
  if (dotenvLoaded) return;
  dotenvLoaded = true;
  try {
    (process as unknown as { loadEnvFile?: (p?: string) => void }).loadEnvFile?.('.env');
  } catch {
    /* no .env file — fine */
  }
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  if (cached && source === process.env) return cached;
  if (source === process.env) loadDotenvOnce();
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  if (source === process.env) cached = parsed.data;
  return parsed.data;
}

export function resetEnvCache() {
  cached = null;
}
