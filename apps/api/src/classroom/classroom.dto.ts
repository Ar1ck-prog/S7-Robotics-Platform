import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

export class TabletDto {
  @IsString() @MinLength(1) @MaxLength(80) name: string;
  @IsOptional() @ValidateIf((_o, v) => v !== null && v !== '') @IsUUID() branchId?: string | null;
}

export class UpdateTabletDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) name?: string;
  @IsOptional() @ValidateIf((_o, v) => v !== null && v !== '') @IsUUID() branchId?: string | null;
}

export class PairDto {
  @IsString() @MinLength(6) @MaxLength(12) code: string;
}

export class BroadcastDto {
  /** empty — every tablet the user can see */
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsUUID('all', { each: true }) tabletIds?: string[];
  @IsIn(['idle', 'message', 'link', 'app', 'material']) type: 'idle' | 'message' | 'link' | 'app' | 'material';
  @IsOptional() @IsString() @MaxLength(300) text?: string;
  @IsOptional() @IsString() @MaxLength(2048) url?: string;
  @IsOptional() @IsString() @MaxLength(120) title?: string;
  @IsOptional() @IsString() @MaxLength(20) app?: string;
  @IsOptional() @IsIn(['methodology', 'upload']) source?: 'methodology' | 'upload';
  @IsOptional() @IsUUID() id?: string;
  @IsOptional() @IsUUID() groupLessonId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(2000) page?: number;
}
