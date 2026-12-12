// Runs in every test worker before modules load.
try {
  (process as unknown as { loadEnvFile?: (p?: string) => void }).loadEnvFile?.('.env');
} catch {
  /* CI provides env directly */
}
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL_TEST || 'postgresql://s7:s7_password@127.0.0.1:55432/s7_test';
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test_secret_0123456789abcdef';
process.env.TZ = 'Asia/Almaty';
process.env.QUEUES_ENABLED = 'false';
// test-only key so encrypted provider/WhatsApp secrets work without a local .env
process.env.AI_SECRETS_ENCRYPTION_KEY = process.env.AI_SECRETS_ENCRYPTION_KEY || '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
