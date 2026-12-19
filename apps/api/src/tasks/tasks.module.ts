import { EventsController } from './events.controller';
import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IsDateString, IsEnum, IsOptional, IsString, IsUUID, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { Actor } from '../common/actor';
import { CurrentUser, Roles } from '../common/decorators';
import { Role } from '../users/user.entity';
import { Task, TaskComment, TaskPriority, TaskStatus } from './task.entities';
import { TasksService } from './tasks.service';

class CreateTaskDto {
  @IsString() @MinLength(1) @MaxLength(200) title: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string | null;
  @IsUUID() assigneeId: string;
  @IsOptional() @IsEnum(TaskPriority) priority?: TaskPriority;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsDateString() dueAt?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() groupId?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() studentId?: string | null;
}

class UpdateTaskDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(4000) description?: string | null;
  @IsOptional() @IsUUID() assigneeId?: string;
  @IsOptional() @IsEnum(TaskPriority) priority?: TaskPriority;
  @IsOptional() @IsEnum(TaskStatus) status?: TaskStatus;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsDateString() dueAt?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() groupId?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() studentId?: string | null;
}

class TaskQuery {
  @IsOptional() @IsUUID() assigneeId?: string;
  @IsOptional() @IsEnum(TaskStatus) status?: TaskStatus;
  @IsOptional() @IsString() q?: string;
}

class CommentDto {
  @IsString() @MinLength(1) @MaxLength(4000) text: string;
}

const uuid = new ParseUUIDPipe();

@ApiTags('tasks')
@ApiBearerAuth()
@Roles(Role.ADMIN, Role.MENTOR)
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  /** Admin — all (filters), mentor — assigned to them. */
  @Get() list(@Query() q: TaskQuery, @CurrentUser() a: Actor) {
    return this.tasks.list(a, q);
  }
  @Get(':id') get(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.tasks.get(a, id);
  }
  @Roles(Role.ADMIN) @Post() create(@Body() dto: CreateTaskDto, @CurrentUser() a: Actor) {
    return this.tasks.create(a, dto);
  }
  @Patch(':id') update(@Param('id', uuid) id: string, @Body() dto: UpdateTaskDto, @CurrentUser() a: Actor) {
    return this.tasks.update(a, id, dto);
  }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.tasks.remove(a, id);
  }
  @Post(':id/comments') comment(@Param('id', uuid) id: string, @Body() dto: CommentDto, @CurrentUser() a: Actor) {
    return this.tasks.comment(a, id, dto.text);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Task, TaskComment])],
  controllers: [TasksController, EventsController],
  providers: [TasksService],
  exports: [TasksService],
})
export class TasksModule {}
