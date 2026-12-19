import { Queue, Worker } from 'bullmq';
import { convert, ConversionJob } from './convert';
import { deliver } from './deliver';
import { env, redisConnection } from './env';
import { db } from './infra';

/** Queue names shared with apps/api/src/queue/queues.ts */
const QUEUE_CONVERSION = 'conversion';
const QUEUE_NOTIFICATIONS = 'notifications';

const connection = redisConnection(env.REDIS_URL);

const conversion = new Worker<ConversionJob>(
  QUEUE_CONVERSION,
  async (job) => {
    const started = Date.now();
    const r = await convert(job.data);
    console.log(`[worker] ${job.data.table ?? 'materials'} ${job.data.materialId} (${job.data.kind}) → ${r.pages} pages in ${Math.round((Date.now() - started) / 1000)}s`);
    return r;
  },
  { connection, concurrency: env.CONCURRENCY, lockDuration: 600_000 },
);

const notificationsQueue = new Queue(QUEUE_NOTIFICATIONS, { connection });
const notifications = new Worker<{ notificationId: string }>(
  QUEUE_NOTIFICATIONS,
  async (job) => {
    const r = await deliver(job.data.notificationId);
    if (r.delayed) {
      // quiet hours: put it back for the morning instead of waking people up
      await notificationsQueue.add('deliver', job.data, { delay: r.delayed, removeOnComplete: 1000, removeOnFail: 1000, attempts: 3 });
    }
    return r;
  },
  { connection, concurrency: 5 },
);

for (const w of [conversion, notifications]) {
  w.on('failed', (job, err) => console.error(`[worker] ${w.name} job ${job?.id} failed: ${err.message}`));
  w.on('error', (err) => console.error(`[worker] ${w.name}: ${err.message}`));
}

console.log(`[worker] started: queues ${QUEUE_CONVERSION}, ${QUEUE_NOTIFICATIONS}; concurrency ${env.CONCURRENCY}`);

async function shutdown() {
  console.log('[worker] shutting down');
  await Promise.allSettled([conversion.close(), notifications.close(), notificationsQueue.close()]);
  await db.end().catch(() => undefined);
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
