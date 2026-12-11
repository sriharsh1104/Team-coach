import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export class UpdateHealthGoalsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1000)
  @Max(100000)
  stepGoal?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  heartGoal?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(20)
  @Max(400)
  weightKg?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(100)
  @Max(250)
  heightCm?: number;
}

export class HealthTodayQueryDto {
  @IsOptional()
  @IsString()
  @Matches(DAY_RE)
  day?: string;
}

export class HealthHistoryQueryDto {
  /** How many local calendar days to return (newest first). Default 30. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  days?: number;
}

export class RoutineHistoryQueryDto {
  /** How many local calendar days to summarize (newest first). Default 14. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(60)
  days?: number;
}

export class UpsertHealthDayDto {
  @IsString()
  @Matches(DAY_RE)
  day: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(500000)
  steps: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000)
  heartPoints?: number;

  /** Phone install id — enables multi-device merge when set. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  source?: string;
}

export class CreateRoutineDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  title: string;

  @IsString()
  @Matches(TIME_RE)
  timeLocal: string;

  @IsOptional()
  @IsBoolean()
  alarmEnabled?: boolean;

  /** 0=Sun .. 6=Sat. Omit for every day. */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  daysOfWeek?: number[];

  /** Local calendar day "YYYY-MM-DD" — omit to start immediately. */
  @IsOptional()
  @IsString()
  @Matches(DAY_RE)
  startDate?: string;
}

export class UpdateRoutineDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  title?: string;

  @IsOptional()
  @IsString()
  @Matches(TIME_RE)
  timeLocal?: string;

  @IsOptional()
  @IsBoolean()
  alarmEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  daysOfWeek?: number[];

  @IsOptional()
  @IsString()
  @Matches(DAY_RE)
  startDate?: string;
}

export class RoutinesQueryDto {
  @IsOptional()
  @IsString()
  @Matches(DAY_RE)
  day?: string;
}

export class CompleteRoutineDto {
  @IsString()
  @Matches(DAY_RE)
  day: string;

  /** DONE = did it, SKIPPED = did not. Defaults to DONE. */
  @IsOptional()
  @IsIn(['DONE', 'SKIPPED'])
  status?: 'DONE' | 'SKIPPED';
}
