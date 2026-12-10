import { Queue, Worker } from 'bullmq';
import { loadEnv } from '../src/config/env';
import { redisConnection } from '../src/queue/queues';

/**
 * Real Redis + BullMQ with the WhatsApp queue options: jobs survive a stopped/crashed worker.
 * (The PostgreSQL outbox recovery for jobs Redis lost entirely is covered in whatsapp.e2e-spec.ts.)
 * Skips itself when Redis is not reachable.
 */
const name = `wa-restart-test-${process.pid}-${Date.now()}`;
const connection = redisConnection(loadEnv().REDIS_URL);

async function redisUp() {
  const q = new Queue(name, { connection: { ...connection, maxRetriesPerRequest: 1, retryStrategy: () => null } });
  try {
    await Promise.race([q.waitUntilReady(), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 2000))]);
    return true;
  } catch {
    return false;
  } finally {
    await q.close().catch(() => undefined);
  }
}

describe('WhatsApp queue survives worker restarts (Redis)', () => {
  let up = false;
  let queue: Queue;
  beforeAll(async () => {
    up = await redisUp();
    if (up) queue = new Queue(name, { connection });
  });
  afterAll(async () => {
    if (up) {
      await queue.obliterate({ force: true }).catch(() => undefined);
      await queue.close();
    }
  });

  it('jobs queued while no worker runs are processed after start; a crashed job is picked up again', async () => {
    if (!up) return console.warn('Redis not reachable — skipped');
    const done: string[] = [];
    // API/worker down: the webhook still queued work
    for (const id of ['a', 'b', 'c'])
      await queue.add('event', { kind: 'event', eventId: id }, { jobId: `evt-${id}`, attempts: 8, backoff: { type: 'exponential', delay: 100 } });
    // duplicate enqueue with the same jobId is ignored
    await queue.add('event', { kind: 'event', eventId: 'a' }, { jobId: 'evt-a' });
    expect(await queue.getJobCountByTypes('waiting')).toBe(3);

    // worker 1 takes a job and "crashes" in the middle of it
    let hang!: () => void;
    const w1 = new Worker(name, () => new Promise<void>((r) => (hang = r)), { connection, lockDuration: 1000, stalledInterval: 500, concurrency: 1 });
    await new Promise((r) => w1.once('active', r));
    await w1.close(true); // force: no clean completion, lock expires
    hang?.();

    // worker 2 starts later and finishes everything, including the stalled job
    let fails = 0;
    const w2 = new Worker(
      name,
      async (job) => {
        if (job.data.eventId === 'c' && fails++ === 0) throw new Error('transient'); // retried with backoff
        done.push(job.data.eventId);
      },
      { connection, lockDuration: 1000, stalledInterval: 500, concurrency: 4 },
    );
    const deadline = Date.now() + 15_000;
    while (done.length < 3 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
    await w2.close();
    expect(done.sort()).toEqual(['a', 'b', 'c']);
  }, 30_000);
});
