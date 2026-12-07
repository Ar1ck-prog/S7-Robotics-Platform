import { Controller, Get, Module, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsOptional, Max, Min } from 'class-validator';
import { AccessModule } from '../access/access.module';
import { ClassworkModule } from '../classwork/classwork.module';
import { Actor } from '../common/actor';
import { CurrentUser, Roles } from '../common/decorators';
import { Role } from '../users/user.entity';
import { ParentService } from './parent.service';

class FeedQuery {
  @IsOptional() @IsDateString() before?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(30) limit?: number;
}

const uuid = new ParseUUIDPipe();

@ApiTags('parent')
@ApiBearerAuth()
@Controller('parent')
export class ParentController {
  constructor(private readonly parent: ParentService) {}

  /** Children of the signed-in parent with group, mentor, next lesson and attendance %. */
  @Roles(Role.PARENT)
  @Get('children')
  children(@CurrentUser() a: Actor) {
    return this.parent.children(a);
  }

  /** Also used by the mentor's student card (own students only, checked in the service). */
  @Roles(Role.PARENT, Role.ADMIN, Role.MENTOR)
  @Get('children/:id/feed')
  feed(@Param('id', uuid) id: string, @Query() q: FeedQuery, @CurrentUser() a: Actor) {
    return this.parent.feed(a, id, q.before, q.limit);
  }

  @Roles(Role.PARENT, Role.ADMIN)
  @Get('children/:id/lessons/:lessonId')
  lesson(@Param('id', uuid) id: string, @Param('lessonId', uuid) lessonId: string, @CurrentUser() a: Actor) {
    return this.parent.lesson(a, id, lessonId);
  }

  @Roles(Role.PARENT, Role.ADMIN, Role.MENTOR)
  @Get('children/:id/progress')
  progress(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.parent.progress(a, id);
  }
}

@Module({
  imports: [AccessModule, ClassworkModule],
  controllers: [ParentController],
  providers: [ParentService],
})
export class ParentModule {}
