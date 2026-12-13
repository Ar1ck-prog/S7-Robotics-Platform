import { Body, Controller, Get, Injectable, Module, Post } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { randomBytes, createHash } from 'node:crypto';
import { IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { Roles, CurrentUser, Public } from '../common/decorators';
import { Role } from '../users/user.entity';
import { Actor } from '../common/actor';
import { AccessService } from '../access/access.service';
import { AuditService } from '../audit/audit.service';
import { AiModule } from '../ai/ai.module';
import { AiSecretsService } from '../ai/ai-secrets.service';
import { Camera, CameraPairingToken, CameraStatus } from './camera.entity';
import { Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
class CreateCameraDto { @IsUUID() branchId: string; @IsString() @MinLength(2) @MaxLength(120) name: string; @IsString() @MinLength(8) @MaxLength(2048) rtspUrl: string; @IsOptional() @IsString() @MaxLength(20) protocol?: string; }
class PairTokenDto { @IsUUID() branchId: string; }
class CompletePairDto { @IsString() @MinLength(20) @MaxLength(128) token: string; @IsString() @MinLength(2) @MaxLength(120) name: string; @IsString() @MinLength(8) @MaxLength(2048) rtspUrl: string; @IsOptional() @IsString() @MaxLength(20) protocol?: string; }
@Injectable()
class CamerasService { constructor(@InjectRepository(Camera) private readonly cameras: Repository<Camera>, @InjectRepository(CameraPairingToken) private readonly tokens: Repository<CameraPairingToken>, private readonly access: AccessService, private readonly audit: AuditService, private readonly secrets: AiSecretsService) {} async list(a: Actor) { const rows = await this.cameras.find({ order: { name: 'ASC' } }); if (this.access.isGlobalAdmin(a)) return rows; const ids = await this.access.branchIds(a); return rows.filter((x) => ids.includes(x.branchId)); } async pairing(a: Actor, dto: PairTokenDto) { this.access.assertBranch(a, dto.branchId); const raw = randomBytes(24).toString('base64url'); const expiresAt = new Date(Date.now() + 10 * 60_000); await this.tokens.save(this.tokens.create({ tokenHash: createHash('sha256').update(raw).digest('hex'), branchId: dto.branchId, expiresAt })); await this.audit.log(a, 'camera.pairing_token.create', 'camera', dto.branchId, {}); return { token: raw, expiresAt: expiresAt.toISOString(), pairingUrl: `/camera-pair?token=${raw}` }; } async create(a: Actor, dto: CreateCameraDto) { this.access.assertBranch(a, dto.branchId); return this.saveCamera(dto.branchId, dto.name, dto.rtspUrl, dto.protocol, a); } async pair(dto: CompletePairDto) { const hash = createHash('sha256').update(dto.token).digest('hex'); const token = await this.tokens.findOne({ where: { tokenHash: hash } }); if (!token || token.usedAt || token.expiresAt.getTime() < Date.now()) throw new Error('QR-код недействителен или истёк'); token.usedAt = new Date(); await this.tokens.save(token); return this.saveCamera(token.branchId, dto.name, dto.rtspUrl, dto.protocol, null); } private async saveCamera(branchId: string, name: string, rtspUrl: string, protocol: string|undefined, a: Actor|null) { const enc = this.secrets.encrypt(rtspUrl); const row = await this.cameras.save(this.cameras.create({ branchId, name: name.trim(), protocol: protocol ?? 'rtsp', rtspCiphertext: enc.ciphertext, rtspIv: enc.iv, rtspTag: enc.tag, secretVersion: enc.version, status: CameraStatus.OFFLINE })); if (a) await this.audit.log(a, 'camera.create', 'camera', row.id, { branchId, name: row.name, protocol: row.protocol }); return row; } }
@Controller('cameras')
class CamerasController { constructor(private readonly service: CamerasService) {} @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN) @Get() list(@CurrentUser() a: Actor) { return this.service.list(a); } @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN) @Post('pairing-token') pairing(@Body() dto: PairTokenDto, @CurrentUser() a: Actor) { return this.service.pairing(a, dto); } @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN) @Post() create(@Body() dto: CreateCameraDto, @CurrentUser() a: Actor) { return this.service.create(a, dto); } @Public() @Post('pair') pair(@Body() dto: CompletePairDto) { return this.service.pair(dto); } }
@Module({ imports: [TypeOrmModule.forFeature([Camera, CameraPairingToken]), AiModule], controllers: [CamerasController], providers: [CamerasService] })
export class CamerasModule {}
