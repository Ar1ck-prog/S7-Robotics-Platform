/** Queue names shared with apps/worker. Keep in sync with apps/worker/src/queues.ts. */
export const QUEUE_CONVERSION = 'conversion';
export const QUEUE_NOTIFICATIONS = 'notifications';
/** External WhatsApp: webhook events, AI replies, outgoing messages. Processed inside the API (WhatsAppProcessor). */
export const QUEUE_WHATSAPP = 'whatsapp';

export type WhatsAppJob =
  { kind: 'event'; eventId: string } | { kind: 'ai-reply'; conversationId: string; messageId: string } | { kind: 'send'; messageId: string };

export interface ConversionJob {
  /** row id in `table` */
  materialId: string;
  /** methodology materials (default) or files mentors show on classroom tablets */
  table?: 'materials' | 'class_files';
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
