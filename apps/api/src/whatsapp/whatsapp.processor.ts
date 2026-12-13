import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { QUEUE_WHATSAPP, WhatsAppJob } from '../queue/queues';
import { RetryLater, WhatsAppJobsService } from './whatsapp-jobs.service';
import { isLastAttempt } from './whatsapp-queue.service';

/**
 * BullMQ consumer of the WhatsApp queue, running inside the API process (it reuses the encrypted secrets and the
 * services). Several conversations are processed in parallel; one conversation is serialised by a PostgreSQL
 * advisory lock in WhatsAppJobsService. Registered only when QUEUES_ENABLED.
 */
@Processor(QUEUE_WHATSAPP, { concurrency: 8 })
export class WhatsAppProcessor extends WorkerHost {
  private readonly log = new Logger('WhatsAppProcessor');

  constructor(private readonly jobs: WhatsAppJobsService) {
    super();
  }

  async process(job: Job<WhatsAppJob>) {
    try {
      await this.jobs.run(job.data, isLastAttempt(job));
    } catch (e) {
      // ids only: job data never contains message text or phone numbers
      if (!(e instanceof RetryLater)) this.log.error(`${job.data.kind} job ${job.id} failed: ${(e as Error).message}`);
      throw e;
    }
  }
}
