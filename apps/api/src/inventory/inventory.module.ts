import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { Actor } from '../common/actor';
import { CurrentUser, Roles } from '../common/decorators';
import { Role } from '../users/user.entity';
import { InventoryCategory, InventoryCondition, InventoryMoveKind } from './inventory.entities';
import { InventoryService } from './inventory.service';

const uuid = new ParseUUIDPipe();
const nullable = () => ValidateIf((_, v) => v !== null);

class ItemDto {
  @IsString() @MinLength(1) @MaxLength(160) name: string;
  @IsOptional() @IsEnum(InventoryCategory) category?: InventoryCategory;
  @IsOptional() @nullable() @IsString() @MaxLength(40) code?: string | null;
  @IsOptional() @nullable() @IsUUID() branchId?: string | null;
  @IsOptional() @nullable() @IsUUID() groupId?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(100_000) quantity?: number;
  @IsOptional() @nullable() @IsInt() @Min(0) @Max(100_000) minQuantity?: number | null;
  @IsOptional() @IsEnum(InventoryCondition) condition?: InventoryCondition;
  /** tiyn */
  @IsOptional() @nullable() @IsInt() @Min(0) price?: number | null;
  @IsOptional() @nullable() @IsString() @MaxLength(2000) notes?: string | null;
}

class ItemUpdateDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(160) name?: string;
  @IsOptional() @IsEnum(InventoryCategory) category?: InventoryCategory;
  @IsOptional() @nullable() @IsString() @MaxLength(40) code?: string | null;
  @IsOptional() @nullable() @IsUUID() branchId?: string | null;
  @IsOptional() @nullable() @IsUUID() groupId?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(100_000) quantity?: number;
  @IsOptional() @nullable() @IsInt() @Min(0) @Max(100_000) minQuantity?: number | null;
  @IsOptional() @IsEnum(InventoryCondition) condition?: InventoryCondition;
  @IsOptional() @nullable() @IsInt() @Min(0) price?: number | null;
  @IsOptional() @nullable() @IsString() @MaxLength(2000) notes?: string | null;
}

class MoveDto {
  @IsEnum(InventoryMoveKind) kind: InventoryMoveKind;
  @IsOptional() @nullable() @IsInt() @Min(0) @Max(100_000) quantity?: number | null;
  @IsOptional() @nullable() @IsUUID() toBranchId?: string | null;
  @IsOptional() @nullable() @IsUUID() toGroupId?: string | null;
  @IsOptional() @nullable() @IsString() @MaxLength(1000) comment?: string | null;
}

class ReportDto {
  @IsUUID() itemId: string;
  @IsString() @MinLength(3, { message: 'Опишите, что случилось' }) @MaxLength(1000) comment: string;
  /** the thing cannot be used until repaired */
  @IsOptional() @IsBoolean() broken?: boolean;
}

class ItemQueryDto {
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsEnum(InventoryCategory) category?: InventoryCategory;
  @IsOptional() @IsEnum(InventoryCondition) condition?: InventoryCondition;
  @IsOptional() @IsUUID() groupId?: string;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Transform(({ value }) => value === true || value === 'true' || value === '1') @IsBoolean() low?: boolean;
}

class SummaryQuery {
  @IsOptional() @IsUUID() branchId?: string;
}

class ReportsQuery {
  @IsOptional() @Transform(({ value }) => value === true || value === 'true' || value === '1') @IsBoolean() all?: boolean;
}

@ApiTags('inventory')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  /** Admin: everything (filters); mentor: what is in the branches of their groups. */
  @Roles(Role.ADMIN, Role.MENTOR) @Get() list(@Query() q: ItemQueryDto, @CurrentUser() a: Actor) {
    return this.inventory.list(a, q);
  }
  @Get('summary') summary(@Query() q: SummaryQuery) {
    return this.inventory.summary(q.branchId);
  }
  @Get('reports') reports(@Query() q: ReportsQuery) {
    return this.inventory.reports(!q.all);
  }
  @Roles(Role.ADMIN, Role.MENTOR) @Post('reports') report(@Body() dto: ReportDto, @CurrentUser() a: Actor) {
    return this.inventory.report(a, dto);
  }
  @Post('reports/:id/resolve') resolve(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.inventory.resolve(a, id);
  }
  @Roles(Role.ADMIN, Role.MENTOR) @Get(':id') get(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.inventory.get(a, id);
  }
  @Post() create(@Body() dto: ItemDto, @CurrentUser() a: Actor) {
    return this.inventory.create(a, dto);
  }
  @Patch(':id') update(@Param('id', uuid) id: string, @Body() dto: ItemUpdateDto, @CurrentUser() a: Actor) {
    return this.inventory.update(a, id, dto);
  }
  @Delete(':id') remove(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.inventory.remove(a, id);
  }
  @Roles(Role.ADMIN, Role.MENTOR) @Get(':id/moves') moves(@Param('id', uuid) id: string, @CurrentUser() a: Actor) {
    return this.inventory.moves(a, id);
  }
  @Post(':id/moves') move(@Param('id', uuid) id: string, @Body() dto: MoveDto, @CurrentUser() a: Actor) {
    return this.inventory.move(a, id, dto);
  }
}

@Module({
  controllers: [InventoryController],
  providers: [InventoryService],
  exports: [InventoryService],
})
export class InventoryModule {}
