import { Body, Controller, Get, Global, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { Actor } from '../common/actor';
import { CurrentUser } from '../common/decorators';
import { PageQuery } from '../common/pagination';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { User } from '../users/user.entity';
import { Notification } from './notification.entity';
import { NotificationsService } from './notifications.service';

class NotificationQuery extends PageQuery {
  @IsOptional() @Transform(({ value }) => value === true || value === 'true') @IsBoolean() unread?: boolean;
}

@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly svc: NotificationsService) {}

  @Get() list(@Query() q: NotificationQuery, @CurrentUser() a: Actor) {
    return this.svc.list(a, q);
  }
  @Post('read-all') readAll(@CurrentUser() a: Actor, @Body() _b: unknown) {
    return this.svc.markAllRead(a);
  }
  @Post(':id/read') read(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() a: Actor) {
    return this.svc.markRead(a, id);
  }
}

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([Notification, User])],
  controllers: [NotificationsController],
  providers: [NotificationsService, RealtimeGateway],
  exports: [NotificationsService, RealtimeGateway],
})
export class NotificationsModule {}
