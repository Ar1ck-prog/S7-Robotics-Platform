import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccessModule } from './access/access.module';
import { AiModule } from './ai/ai.module';
import { AuditModule } from './audit/audit.module';
import { CenterModule } from './center/center.module';
import { AuthGuard } from './auth/auth.guard';
import { IdentityModule } from './auth/identity.module';
import { buildDataSourceOptions } from './database/data-source';
import { BootstrapAdminService } from './database/bootstrap-admin.service';
import { HealthController } from './health/health.controller';
import { MeController } from './me/me.controller';
import { MethodologyModule } from './methodology/methodology.module';
import { ClassworkModule } from './classwork/classwork.module';
import { ParentModule } from './parent/parent.module';
import { TasksModule } from './tasks/tasks.module';
import { FinanceModule } from './finance/finance.module';
import { MoneyWatchModule } from './money-watch/money-watch.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { NotificationsModule } from './notifications/notifications.module';
import { QueueModule } from './queue/queue.module';
import { SettingsModule } from './settings/settings.module';
import { StorageModule } from './storage/storage.module';
import { WhatsAppModule } from './whatsapp/whatsapp.module';
import { AiAccessModule } from './ai-access/ai-access.module';
import { CamerasModule } from './cameras/cameras.module';
import { ClassroomModule } from './classroom/classroom.module';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({ useFactory: () => buildDataSourceOptions() }),
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }],
      // e2e tests fire hundreds of logins; brute force is still covered by account lockout
      skipIf: () => process.env.NODE_ENV === 'test',
    }),
    ScheduleModule.forRoot(),
    EventEmitterModule.forRoot(),
    AuditModule,
    SettingsModule,
    IdentityModule,
    StorageModule,
    QueueModule,
    AccessModule,
    CenterModule,
    NotificationsModule,
    MethodologyModule,
    ClassworkModule,
    ParentModule,
    TasksModule,
    FinanceModule,
    AnalyticsModule,
    MoneyWatchModule,
    AiModule,
    AiAccessModule,
    CamerasModule,
    ClassroomModule,
    WhatsAppModule,
  ],
  controllers: [HealthController, MeController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }, { provide: APP_GUARD, useExisting: AuthGuard }, BootstrapAdminService],
})
export class AppModule {}
