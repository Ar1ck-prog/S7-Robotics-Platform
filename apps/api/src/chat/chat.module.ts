import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IsDateString, IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { Response } from 'express';
import { diskStorage } from 'multer';
import { tmpdir } from 'node:os';
import { AccessModule } from '../access/access.module';
import { Actor } from '../common/actor';
import { CurrentUser, Public } from '../common/decorators';
import { ChatParticipant, ChatThread, Message, ThreadKind } from './chat.entities';
import { ChatService, ChatUpload } from './chat.service';

class OpenThreadDto {
  @IsEnum(ThreadKind) kind: ThreadKind;
  @IsOptional() @IsUUID() mentorId?: string;
  @IsOptional() @IsUUID() parentId?: string;
  @IsOptional() @IsUUID() studentId?: string;
}

class SendDto {
  @IsOptional() @IsString() @MaxLength(4000) text?: string;
}

class MessagesQuery {
  @IsOptional() @IsDateString() before?: string;
}

const uuid = new ParseUUIDPipe();

@ApiTags('chat')
@ApiBearerAuth()
@Controller('chats')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get() list(@CurrentUser() a: Actor) {
    return this.chat.list(a);
  }

  @Get('contacts') contacts(@CurrentUser() a: Actor) {
    return this.chat.contacts(a);
  }

  @Post('open') open(@Body() dto: OpenThreadDto, @CurrentUser() a: Actor) {
    return this.chat.open(a, dto);
  }

  @Get(':id/messages') messages(@Param('id', uuid) id: string, @Query() q: MessagesQuery, @CurrentUser() a: Actor) {
    return this.chat.messages(a, id, q.before);
  }

  /** Text and/or one attachment (photo or PDF, size limit in settings). */
  @Post(':id/messages')
  @ApiConsumes('multipart/form-data', 'application/json')
  @UseInterceptors(FileInterceptor('file', { storage: diskStorage({ destination: tmpdir() }), limits: { fileSize: 50 * 1024 * 1024 } }))
  send(@Param('id', uuid) id: string, @Body() dto: SendDto, @UploadedFile() file: ChatUpload | undefined, @CurrentUser() a: Actor) {
    return this.chat.send(a, id, dto.text ?? '', file);
  }

  @Post(':id/read') read(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.chat.read(a, id);
  }
}

/** Chat attachments by signed link (6 h), usable in <img> and as a download. */
@ApiTags('chat')
@Controller('chat-files')
export class ChatFilesController {
  constructor(private readonly chat: ChatService) {}

  @Public()
  @Get(':token')
  async file(@Param('token') token: string, @Res() res: Response) {
    const f = await this.chat.fileByToken(token);
    res.setHeader('Content-Type', f.contentType ?? 'application/octet-stream');
    if (f.size) res.setHeader('Content-Length', String(f.size));
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    f.body.pipe(res);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([ChatThread, ChatParticipant, Message]), AccessModule],
  controllers: [ChatController, ChatFilesController],
  providers: [ChatService],
  exports: [ChatService],
})
export class ChatModule {}
