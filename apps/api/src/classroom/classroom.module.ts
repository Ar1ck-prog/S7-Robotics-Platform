import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Headers,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Response } from 'express';
import { diskStorage } from 'multer';
import { tmpdir } from 'node:os';
import { AccessModule } from '../access/access.module';
import { Actor } from '../common/actor';
import { CurrentUser, Public, Roles } from '../common/decorators';
import { UploadedFile as Upload } from '../methodology/materials.service';
import { MethodologyModule } from '../methodology/methodology.module';
import { Role, User } from '../users/user.entity';
import {
  BroadcastDto,
  CommandDto,
  HandDto,
  PairDto,
  ReleaseTabletsDto,
  TabletDto,
  TabletStatusDto,
  TakeTabletsDto,
  TimerDto,
  UpdateTabletDto,
} from './classroom.dto';
import { ClassFile, ClassTablet } from './classroom.entities';
import { ClassroomGateway } from './classroom.gateway';
import { ClassroomService } from './classroom.service';

const uuid = new ParseUUIDPipe();
const upload = { storage: diskStorage({ destination: tmpdir() }), limits: { fileSize: 500 * 1024 * 1024 } };
const STAFF = [Role.ADMIN, Role.BRANCH_ADMIN, Role.MENTOR];

/** Mentor / admin side of «Класс». */
@ApiTags('classroom')
@ApiBearerAuth()
@Roles(...STAFF)
@Controller('classroom')
export class ClassroomController {
  constructor(private readonly svc: ClassroomService) {}

  @Get('tablets') list(@CurrentUser() a: Actor) {
    return this.svc.list(a);
  }
  @Post('tablets') create(@Body() dto: TabletDto, @CurrentUser() a: Actor) {
    return this.svc.create(a, dto);
  }
  @Patch('tablets/:id') update(@Param('id', uuid) id: string, @Body() dto: UpdateTabletDto, @CurrentUser() a: Actor) {
    return this.svc.update(a, id, dto);
  }
  @Delete('tablets/:id') remove(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.svc.remove(a, id);
  }
  @Post('tablets/:id/pair-code') pairCode(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.svc.pairCode(a, id);
  }
  @Post('tablets/:id/unpair') unpair(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.svc.unpair(a, id);
  }

  @HttpCode(200)
  @Post('take')
  take(@Body() dto: TakeTabletsDto, @CurrentUser() a: Actor) {
    return this.svc.take(a, dto);
  }
  @HttpCode(200)
  @Post('release')
  release(@Body() dto: ReleaseTabletsDto, @CurrentUser() a: Actor) {
    return this.svc.release(a, dto);
  }

  @Post('show') show(@Body() dto: BroadcastDto, @CurrentUser() a: Actor) {
    return this.svc.broadcast(a, dto);
  }
  @HttpCode(200)
  @Post('timer')
  timer(@Body() dto: TimerDto, @CurrentUser() a: Actor) {
    return this.svc.setTimer(a, dto);
  }
  @HttpCode(200)
  @Post('command')
  command(@Body() dto: CommandDto, @CurrentUser() a: Actor) {
    return this.svc.command(a, dto);
  }
  @HttpCode(200)
  @Post('tablets/:id/hand-down')
  handDown(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.svc.lowerHand(a, id);
  }

  @Get('files') files(@CurrentUser() a: Actor) {
    return this.svc.listFiles(a);
  }
  @ApiConsumes('multipart/form-data')
  @Post('files')
  @UseInterceptors(FileInterceptor('file', upload))
  uploadFile(@UploadedFile() file: Upload | undefined, @Body() body: { title?: string }, @CurrentUser() a: Actor) {
    return this.svc.upload(a, file, body?.title);
  }
  @Delete('files/:id') removeFile(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.svc.removeFile(a, id);
  }
}

/**
 * Tablet side: no user account, a device token in the X-Tablet-Token header.
 * The whole classroom sits behind one public IP, so the per-IP limit would choke 9 tablets: only pairing is limited.
 */
@ApiTags('classroom')
@SkipThrottle()
@Controller('classroom/device')
export class ClassroomDeviceController {
  constructor(private readonly svc: ClassroomService) {}

  /** 6 digits, 15 minutes: throttled hard against guessing. */
  @Public()
  @SkipThrottle({ default: false })
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('pair')
  pair(@Body() dto: PairDto) {
    return this.svc.pair(dto.code);
  }

  @Public()
  @Get('me')
  me(@Headers('x-tablet-token') token: string | undefined) {
    return this.svc.me(token);
  }

  @Public()
  @HttpCode(200)
  @Post('status')
  status(@Headers('x-tablet-token') token: string | undefined, @Body() dto: TabletStatusDto) {
    return this.svc.report(token, dto);
  }

  @Public()
  @HttpCode(200)
  @Post('hand')
  hand(@Headers('x-tablet-token') token: string | undefined, @Body() dto: HandDto) {
    return this.svc.raiseHand(token, dto.up);
  }

  @Public()
  @Get('session')
  @Header('Cache-Control', 'no-store, private, max-age=0')
  session(@Headers('x-tablet-token') token: string | undefined) {
    return this.svc.session(token);
  }
}

@ApiTags('classroom')
@SkipThrottle()
@Controller('classroom/media')
export class ClassroomMediaController {
  constructor(private readonly svc: ClassroomService) {}

  @Public()
  @Get('p/:token')
  @Header('Cache-Control', 'no-store, private, max-age=0')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Disposition', 'inline')
  async page(@Param('token') token: string, @Res({ passthrough: true }) res: Response) {
    const buf = await this.svc.page(token);
    res.type('image/webp');
    return new StreamableFile(buf);
  }

  @Public()
  @Get('v/:token/index.m3u8')
  @Header('Cache-Control', 'no-store, private, max-age=0')
  async playlist(@Param('token') token: string, @Res({ passthrough: true }) res: Response) {
    res.type('application/vnd.apple.mpegurl');
    return this.svc.playlist(token);
  }

  @Public()
  @Get('s/:token')
  @Header('Cache-Control', 'no-store, private, max-age=0')
  async segment(@Param('token') token: string, @Res({ passthrough: true }) res: Response) {
    const obj = await this.svc.segment(token);
    res.type('video/mp2t');
    return new StreamableFile(obj.body);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([ClassTablet, ClassFile, User]), AccessModule, MethodologyModule],
  controllers: [ClassroomController, ClassroomDeviceController, ClassroomMediaController],
  providers: [ClassroomService, ClassroomGateway],
})
export class ClassroomModule {}
