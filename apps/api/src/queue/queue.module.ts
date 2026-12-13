import { BullModule } from '@nestjs/bullmq';
import { Global, Module } from '@nestjs/common';
import { loadEnv } from '../config/env';
import { QUEUE_CONVERSION, QUEUE_NOTIFICATIONS, QUEUE_WHATSAPP, redisConnection } from './queues';

@Global()
@Module({
  imports: [
    BullModule.forRootAsync({ useFactory: () => ({ connection: redisConnection(loadEnv().REDIS_URL) }) }),
    BullModule.registerQueue({ name: QUEUE_CONVERSION }, { name: QUEUE_NOTIFICATIONS }, { name: QUEUE_WHATSAPP }),
  ],
  exports: [BullModule],
})
export class QueueModule {}
