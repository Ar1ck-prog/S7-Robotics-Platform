import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Post, Put, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Response } from 'express';
import { diskStorage } from 'multer';
import { tmpdir } from 'node:os';
import { AccessModule } from '../access/access.module';
import { CenterModule } from '../center/center.module';
import { Actor } from '../common/actor';
import { CurrentUser, Public, Roles } from '../common/decorators';
import { MethodologyModule } from '../methodology/methodology.module';
import { Role } from '../users/user.entity';
import { Attendance, LessonFeedback } from './classwork.entities';
import { AttendanceDto, DayQuery, FeedbackDto } from './classwork.dto';
import { ClassworkService, UploadedFile as Upload } from './classwork.service';

const uuid = new ParseUUIDPipe();

@ApiTags('classwork')
@ApiBearerAuth()
@Roles(Role.ADMIN, Role.MENTOR)
@Controller()
export class ClassworkController {
  constructor(private readonly classwork: ClassworkService) {}

  /** Lessons of a day: mentor — own (incl. substitutions), admin — all. */
  @Get('classwork/day')
  day(@CurrentUser() a: Actor, @Query() q: DayQuery) {
    return this.classwork.day(a, q.date);
  }

  /** Mentor: the current lesson of programs that open a new one every Saturday. */
  @Get('classwork/week')
  week(@CurrentUser() a: Actor) {
    return this.classwork.week(a);
  }

  /** Everything for the lesson screen in one request. */
  @Get('lessons/:id/workspace')
  workspace(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.classwork.workspace(a, id);
  }

  @Put('lessons/:id/attendance')
  attendance(@Param('id', uuid) id: string, @Body() dto: AttendanceDto, @CurrentUser() a: Actor) {
    return this.classwork.saveAttendance(a, id, dto.items);
  }

  @Put('lessons/:id/feedback')
  feedback(@Param('id', uuid) id: string, @Body() dto: FeedbackDto, @CurrentUser() a: Actor) {
    return this.classwork.saveFeedback(a, id, dto);
  }

  @Post('lessons/:id/feedback/send')
  send(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.classwork.sendFeedback(a, id);
  }

  @Post('lessons/:id/feedback/media')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { storage: diskStorage({ destination: tmpdir() }), limits: { fileSize: 210 * 1024 * 1024 } }))
  addMedia(@Param('id', uuid) id: string, @UploadedFile() file: Upload, @CurrentUser() a: Actor) {
    return this.classwork.addMedia(a, id, file);
  }

  @Delete('lessons/:id/feedback/media')
  removeMedia(@Param('id', uuid) id: string, @Query('key') key: string, @CurrentUser() a: Actor) {
    return this.classwork.removeMedia(a, id, key);
  }

  @Get('groups/:id/journal')
  journal(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.classwork.groupJournal(a, id);
  }
}

/** Feedback photos/videos by signed link (works in <img>/<video> without headers). */
@ApiTags('classwork')
@Controller('feedback-media')
export class FeedbackMediaController {
  constructor(private readonly classwork: ClassworkService) {}

  @Public()
  @Get(':token')
  async media(@Param('token') token: string, @Res() res: Response) {
    const obj = await this.classwork.mediaByToken(token);
    res.setHeader('Content-Type', obj.contentType ?? 'application/octet-stream');
    if (obj.size) res.setHeader('Content-Length', String(obj.size));
    res.setHeader('Cache-Control', 'private, max-age=3600');
    obj.body.pipe(res);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Attendance, LessonFeedback]), AccessModule, CenterModule, MethodologyModule],
  controllers: [ClassworkController, FeedbackMediaController],
  providers: [ClassworkService],
  exports: [ClassworkService],
})
export class ClassworkModule {}
