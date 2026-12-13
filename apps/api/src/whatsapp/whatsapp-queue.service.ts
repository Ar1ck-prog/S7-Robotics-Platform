import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { Queue } from 'bullmq';
import { loadEnv } from '../config/env';
import { QUEUE_WHATSAPP, WhatsAppJob } from '../queue/queues';

const OPTIONS = {
  event: { attempts: 8, backoff: { type: 'exponential', delay: 2_000 } },
  'ai-reply': { attempts: 3, backoff: { type: 'exponential', delay: 5_000 } },
  // Meta pair limit advice: back off 4^x seconds; 6 attempts ≈ up to ~17 min in total
  send: { attempts: 6, backoff: { type: 'exponential', delay: 4_000 } },
} as const;

/**
 * Producer side of the WhatsApp queue. PostgreSQL is the source of truth (webhook events, queued messages);
 * Redis only carries "work is waiting". If Redis loses a job, WhatsAppJobsService.recover() re-enqueues it.
 * With QUEUES_ENABLED=false (tests) jobs are buffered in memory and run by `drain()` in WhatsAppJobsService.
 */
@Injectable()
export class WhatsAppQueueService {
  private readonly log = new Logger('WhatsAppQueue');
  readonly buffer: WhatsAppJob[] = [];

  constructor(@InjectQueue(QUEUE_WHATSAPP) private readonly queue: Queue<WhatsAppJob>) {}

  /** `dedupe` becomes the BullMQ jobId: the same id is not queued twice while the job is kept. */
  async add(job: WhatsAppJob, dedupe: string, delayMs = 0) {
    if (!loadEnv().QUEUES_ENABLED) {
      this.buffer.push(job);
      return true;
    }
    try {
      await this.queue.add(job.kind, job, {
        ...OPTIONS[job.kind],
        jobId: dedupe.replace(/:/g, '-'),
        delay: delayMs,
        removeOnComplete: { age: 86_400, count: 5_000 },
        removeOnFail: { age: 7 * 86_400 },
      });
      return true;
    } catch (e) {
      // the row is already in PostgreSQL; recover() will pick it up — never fail the webhook because of Redis
      this.log.warn(`enqueue ${job.kind} failed, will be recovered: ${(e as Error).message}`);
      return false;
    }
  }

  async counts() {
    if (!loadEnv().QUEUES_ENABLED) return { waiting: this.buffer.length, active: 0, delayed: 0, failed: 0 };
    try {
      return await this.queue.getJobCounts('waiting', 'active', 'delayed', 'failed');
    } catch {
      return null;
    }
  }
}

export const isLastAttempt = (job: { attemptsMade: number; opts: { attempts?: number } }) => job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
