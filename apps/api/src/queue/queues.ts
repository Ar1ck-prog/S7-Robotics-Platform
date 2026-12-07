/** Queue names shared with apps/worker. Keep in sync with apps/worker/src/queues.ts. */
export const QUEUE_CONVERSION = 'conversion';
export const QUEUE_NOTIFICATIONS = 'notifications';

export interface ConversionJob {
  materialId: string;
  sourceKey: string;
  mimeType: string;
  kind: 'document' | 'image' | 'video';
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
