import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Module,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { diskStorage } from 'multer';
import { tmpdir } from 'node:os';
import { AccessModule } from '../access/access.module';
import { clientIp } from '../auth/auth.guard';
import { CenterModule } from '../center/center.module';
import { Actor } from '../common/actor';
import { CurrentUser, Public, Roles } from '../common/decorators';
import { Role } from '../users/user.entity';
import { MediaService } from './media.service';
import { MaterialsService, UploadedFile as Upload } from './materials.service';
import { MethodologyAccessService } from './methodology-access.service';
import {
  AssignProgramDto,
  DetachGroupsDto,
  DeleteProgramQuery,
  ImportQuizzesDto,
  MaterialUpdateDto,
  MediaSessionDto,
  MethodologyLessonDto,
  PickProgramLessonDto,
  PickStudentLessonDto,
  ProgramDto,
  SkillDto,
  UpdateProgramDto,
  ViewsQuery,
} from './methodology.dto';
import { ProgramsService } from './programs.service';

const uuid = new ParseUUIDPipe();
const upload = { storage: diskStorage({ destination: tmpdir() }), limits: { fileSize: 800 * 1024 * 1024 } };

@ApiTags('methodology')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller()
export class MethodologyAdminController {
  constructor(
    private readonly programs: ProgramsService,
    private readonly materials: MaterialsService,
    private readonly access: MethodologyAccessService,
  ) {}

  @Get('programs') list() {
    return this.programs.list();
  }
  @Post('programs') create(@Body() dto: ProgramDto, @CurrentUser() a: Actor) {
    return this.programs.create(dto, a);
  }
  @Get('programs/:id') get(@Param('id', uuid) id: string) {
    return this.programs.get(id);
  }
  @Patch('programs/:id') update(@Param('id', uuid) id: string, @Body() dto: UpdateProgramDto, @CurrentUser() a: Actor) {
    return this.programs.update(id, dto, a);
  }
  @Delete('programs/:id') remove(@Param('id', uuid) id: string, @Query() q: DeleteProgramQuery, @CurrentUser() a: Actor) {
    return this.programs.remove(id, a, { moveGroupsTo: q.moveGroupsTo ?? null, detachGroups: q.detachGroups === 'true' });
  }
  @Post('programs/:id/assign') assign(@Param('id', uuid) id: string, @Body() dto: AssignProgramDto, @CurrentUser() a: Actor) {
    return this.programs.assign(id, dto, a);
  }
  @Post('programs/:id/detach') detach(@Param('id', uuid) id: string, @Body() dto: DetachGroupsDto, @CurrentUser() a: Actor) {
    return this.programs.detach(id, dto, a);
  }
  @Post('programs/:id/quizzes/wedo') importQuizzes(@Param('id', uuid) id: string, @Body() dto: ImportQuizzesDto, @CurrentUser() a: Actor) {
    return this.programs.importWedoQuizzes(id, dto, a);
  }
  @Post('programs/:id/lessons') createLesson(@Param('id', uuid) id: string, @Body() dto: MethodologyLessonDto, @CurrentUser() a: Actor) {
    return this.programs.createLesson(id, dto, a);
  }

  @ApiConsumes('multipart/form-data')
  @Post('programs/:id/bulk-upload')
  @UseInterceptors(FilesInterceptor('files', 150, upload))
  bulk(@Param('id', uuid) id: string, @UploadedFiles() files: Upload[], @CurrentUser() a: Actor) {
    return this.materials.bulkUpload(id, files ?? [], a);
  }

  @ApiConsumes('multipart/form-data')
  @Post('programs/:id/import-methodology')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 30 * 1024 * 1024 } }))
  importMethodology(@Param('id', uuid) id: string, @UploadedFile() file: { buffer?: Buffer } | undefined, @Query('force') force: string | undefined, @CurrentUser() a: Actor) {
    if (!file?.buffer) throw new BadRequestException('Прикрепите файл .docx');
    return this.programs.importMethodology(id, file.buffer, force === 'true' || force === '1', a);
  }

  @Get('methodology/lessons/:id') lesson(@Param('id', uuid) id: string) {
    return this.programs.getLesson(id);
  }
  @Patch('methodology/lessons/:id') updateLesson(@Param('id', uuid) id: string, @Body() dto: MethodologyLessonDto, @CurrentUser() a: Actor) {
    return this.programs.updateLesson(id, dto, a);
  }
  @Delete('methodology/lessons/:id') removeLesson(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.programs.removeLesson(id, a);
  }

  @ApiConsumes('multipart/form-data')
  @Post('methodology/lessons/:id/materials')
  @UseInterceptors(FileInterceptor('file', upload))
  uploadMaterial(@Param('id', uuid) id: string, @UploadedFile() file: Upload, @Body() body: { title?: string; replaceId?: string }, @CurrentUser() a: Actor) {
    return this.materials.upload(id, file, a, { title: body.title, replaceId: body.replaceId || undefined });
  }
  @Patch('materials/:id') updateMaterial(@Param('id', uuid) id: string, @Body() dto: MaterialUpdateDto, @CurrentUser() a: Actor) {
    return this.materials.update(id, dto, a);
  }
  @Delete('materials/:id') removeMaterial(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.materials.remove(id, a);
  }
  @Post('materials/:id/retry') retry(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.materials.retry(id, a);
  }

  /** Original file download — admins only, audited. Mentors never reach this route (role guard). */
  @Get('materials/:id/original')
  async original(@Param('id', uuid) id: string, @CurrentUser() a: Actor, @Res({ passthrough: true }) res: Response) {
    const { material, body, size } = await this.materials.original(id, a);
    res.set({
      'Content-Type': material.mimeType,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(material.originalName)}`,
      'Cache-Control': 'no-store',
      ...(size ? { 'Content-Length': String(size) } : {}),
    });
    return new StreamableFile(body);
  }

  @Get('methodology/views') views(@Query() q: ViewsQuery) {
    return this.access.views(q);
  }

  @Get('skills') @Roles(Role.ADMIN, Role.MENTOR) skills() {
    return this.programs.skills();
  }
  @Post('skills') createSkill(@Body() dto: SkillDto, @CurrentUser() a: Actor) {
    return this.programs.createSkill(dto, a);
  }
  @Delete('skills/:id') removeSkill(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.programs.removeSkill(id, a);
  }
}

@ApiTags('methodology')
@ApiBearerAuth()
@Controller()
export class MethodologyViewController {
  constructor(
    private readonly access: MethodologyAccessService,
    private readonly media: MediaService,
  ) {}

  /** Methodology of a group lesson for its mentor (locked until the release time). */
  @Roles(Role.ADMIN, Role.MENTOR)
  @Get('lessons/:id/methodology')
  forLesson(@Param('id', uuid) id: string, @Query('number') number: string | undefined, @CurrentUser() a: Actor) {
    const n = number ? Number(number) : undefined;
    if (n !== undefined && (!Number.isInteger(n) || n < 1 || n > 400)) throw new BadRequestException('Неверный номер урока');
    return this.access.forGroupLesson(a, id, n);
  }

  /** Every lesson of the group's program with the scheduled and the chosen one for this session. */
  @Roles(Role.ADMIN, Role.MENTOR)
  @Get('lessons/:id/program')
  program(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.access.programOverview(a, id);
  }

  @Roles(Role.ADMIN, Role.MENTOR)
  @Get('lessons/:id/program/:number')
  programLesson(@Param('id', uuid) id: string, @Param('number', ParseIntPipe) n: number, @CurrentUser() a: Actor) {
    return this.access.programLessonOutline(a, id, n);
  }

  /** «Today we teach lesson N instead» (number null — back to the schedule). */
  @Roles(Role.ADMIN, Role.MENTOR)
  @Post('lessons/:id/program-pick')
  pick(@Param('id', uuid) id: string, @Body() dto: PickProgramLessonDto, @CurrentUser() a: Actor) {
    return this.access.pickProgramLesson(a, id, dto.number ?? null);
  }

  /** A child (new or catching up) goes through another lesson than the group. */
  @Roles(Role.ADMIN, Role.MENTOR)
  @Post('lessons/:id/program-pick-student')
  pickStudent(@Param('id', uuid) id: string, @Body() dto: PickStudentLessonDto, @CurrentUser() a: Actor) {
    return this.access.pickStudentLesson(a, id, dto.studentId, dto.number ?? null);
  }

  @Roles(Role.ADMIN, Role.MENTOR)
  @Post('media/session')
  session(@Body() dto: MediaSessionDto, @CurrentUser() a: Actor) {
    return this.media.session(a, dto.materialId, dto.groupLessonId);
  }

  @Public()
  @Get('media/p/:token')
  @Header('Cache-Control', 'no-store, private, max-age=0')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Disposition', 'inline')
  async page(@Param('token') token: string, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const buf = await this.media.page(token, clientIp(req));
    res.type('image/webp');
    return new StreamableFile(buf);
  }

  @Public()
  @Get('media/v/:token/index.m3u8')
  @Header('Cache-Control', 'no-store, private, max-age=0')
  async playlist(@Param('token') token: string, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.type('application/vnd.apple.mpegurl');
    return this.media.playlist(token, clientIp(req));
  }

  @Public()
  @Get('media/s/:token')
  @Header('Cache-Control', 'no-store, private, max-age=0')
  async segment(@Param('token') token: string, @Res({ passthrough: true }) res: Response) {
    const obj = await this.media.segment(token);
    res.type('video/mp2t');
    return new StreamableFile(obj.body);
  }
}

@Module({
  imports: [AccessModule, CenterModule],
  controllers: [MethodologyAdminController, MethodologyViewController],
  providers: [ProgramsService, MaterialsService, MethodologyAccessService, MediaService],
  exports: [ProgramsService, MethodologyAccessService, MaterialsService, MediaService],
})
export class MethodologyModule {}
