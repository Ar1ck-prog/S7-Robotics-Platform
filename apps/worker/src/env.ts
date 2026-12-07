/** Worker configuration — same variable names as the API, so one .env serves both. */
function loadDotenv() {
  try {
    (process as unknown as { loadEnvFile?: (p?: string) => void }).loadEnvFile?.('.env');
  } catch {
    /* optional */
  }
  try {
    (process as unknown as { loadEnvFile?: (p?: string) => void }).loadEnvFile?.('../api/.env');
  } catch {
    /* optional */
  }
}
loadDotenv();

const bool = (v: string | undefined, d: boolean) => (v === undefined ? d : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase()));

export const env = {
  DATABASE_URL: process.env.DATABASE_URL ?? '',
  DATABASE_SSL: bool(process.env.DATABASE_SSL, false),
  REDIS_URL: process.env.REDIS_URL ?? 'redis://localhost:6379',
  STORAGE_ENDPOINT: process.env.STORAGE_ENDPOINT ?? 'http://localhost:9000',
  STORAGE_REGION: process.env.STORAGE_REGION ?? 'us-east-1',
  STORAGE_BUCKET: process.env.STORAGE_BUCKET ?? 's7-private',
  STORAGE_ACCESS_KEY: process.env.STORAGE_ACCESS_KEY ?? 's7minio',
  STORAGE_SECRET_KEY: process.env.STORAGE_SECRET_KEY ?? 's7minio-secret',
  STORAGE_FORCE_PATH_STYLE: bool(process.env.STORAGE_FORCE_PATH_STYLE, true),
  SOFFICE_BIN: process.env.SOFFICE_BIN ?? 'soffice',
  PDFTOPPM_BIN: process.env.PDFTOPPM_BIN ?? 'pdftoppm',
  FFMPEG_BIN: process.env.FFMPEG_BIN ?? 'ffmpeg',
  PAGE_DPI: Number(process.env.PAGE_DPI ?? 110),
  CONCURRENCY: Number(process.env.WORKER_CONCURRENCY ?? 2),
  TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN ?? '',
  SMS_PROVIDER: process.env.SMS_PROVIDER ?? '',
  SMS_API_KEY: process.env.SMS_API_KEY ?? '',
  SMS_SENDER: process.env.SMS_SENDER ?? '',
  APP_URL: process.env.APP_URL ?? 'http://localhost:5173',
};

if (!env.DATABASE_URL) {
  console.error('[worker] DATABASE_URL is required');
  process.exit(1);
}

export function redisConnection(url: string) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    password: u.password ? decodeURIComponent(u.password) : undefined,
    username: u.username ? decodeURIComponent(u.username) : undefined,
    db: u.pathname && u.pathname !== '/' ? Number(u.pathname.slice(1)) : undefined,
    tls: u.protocol === 'rediss:' ? {} : undefined,
    maxRetriesPerRequest: null,
  };
}
