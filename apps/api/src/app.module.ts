import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccessModule } from './access/access.module';
import { AuditModule } from './audit/audit.module';
import { CenterModule } from './center/center.module';
import { AuthGuard } from './auth/auth.guard';
import { IdentityModule } from './auth/identity.module';
import { buildDataSourceOptions } from './database/data-source';
import { BootstrapAdminService } from './database/bootstrap-admin.service';
import { HealthController } from './health/health.controller';
import { MeController } from './me/me.controller';
import { QueueModule } from './queue/queue.module';
import { SettingsModule } from './settings/settings.module';
import { StorageModule } from './storage/storage.module';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({ useFactory: () => buildDataSourceOptions() }),
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }],
      // e2e tests fire hundreds of logins; brute force is still covered by account lockout
      skipIf: () => process.env.NODE_ENV === 'test',
    }),
    ScheduleModule.forRoot(),
    AuditModule,
    SettingsModule,
    IdentityModule,
    StorageModule,
    QueueModule,
    AccessModule,
    CenterModule,
  ],
  controllers: [HealthController, MeController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useExisting: AuthGuard },
    BootstrapAdminService,
  ],
})
export class AppModule {}
