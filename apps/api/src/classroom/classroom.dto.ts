import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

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

/** What the «S7 Планшет» app (1.2+) tells about its tablet. Kept in memory only. */
export class TabletStatusDto {
  @IsOptional() @IsInt() @Min(0) @Max(100) battery?: number;
  @IsOptional() @IsBoolean() charging?: boolean;
  /** version of the «S7 Планшет» app */
  @IsOptional() @IsString() @MaxLength(20) app?: string;
  /** what is in front: our screen, a LEGO app, something else, or the screen is off */
  @IsOptional() @IsIn(['s7', 'wedo', 'spike', 'ev3', 'other', 'off']) front?: 's7' | 'wedo' | 'spike' | 'ev3' | 'other' | 'off';
  /** kiosk mode is on now / the tablet was set up for it */
  @IsOptional() @IsBoolean() locked?: boolean;
  @IsOptional() @IsBoolean() owner?: boolean;
  @IsOptional() @IsBoolean() wedo?: boolean;
  @IsOptional() @IsBoolean() spike?: boolean;
  @IsOptional() @IsBoolean() ev3?: boolean;
  @IsOptional() @IsBoolean() bluetooth?: boolean;
  @IsOptional() @IsString() @MaxLength(60) model?: string;
}

export class HandDto {
  @IsBoolean() up: boolean;
}

/** «These tablets are for my group»: until the lesson ends nobody else can switch them. */
export class TakeTabletsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsUUID('all', { each: true }) tabletIds: string[];
  @IsOptional() @ValidateIf((_o, v) => v !== null && v !== '') @IsUUID() groupId?: string | null;
  /** tablets of another mentor that the user has agreed to take over */
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsUUID('all', { each: true }) takeOver?: string[];
}

export class ReleaseTabletsDto {
  /** empty — all tablets the user has taken */
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsUUID('all', { each: true }) tabletIds?: string[];
}

export class TimerDto {
  /** empty — every tablet the user has taken for the lesson */
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsUUID('all', { each: true }) tabletIds?: string[];
  /** 0 stops the timer */
  @IsInt() @Min(0) @Max(3 * 3600) seconds: number;
}

export const TABLET_COMMANDS = ['find', 'refresh', 'update', 'sleep', 'wake', 'volume'] as const;
export type TabletCommand = (typeof TABLET_COMMANDS)[number];

export class CommandDto {
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsUUID('all', { each: true }) tabletIds?: string[];
  @IsIn(TABLET_COMMANDS) command: TabletCommand;
  /** volume, percent */
  @IsOptional() @IsInt() @Min(0) @Max(100) value?: number;
}

export class BroadcastDto {
  /** empty — every tablet the user has taken for the lesson */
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
