import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

function toStringArray(value: unknown): string[] | undefined {
  if (value == null || value === '') return undefined;
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (Array.isArray(parsed)) {
          return parsed.map((v) => String(v).trim()).filter(Boolean);
        }
      } catch {
        return trimmed.split(',').map((v) => v.trim()).filter(Boolean);
      }
    }
    return trimmed.split(',').map((v) => v.trim()).filter(Boolean);
  }
  return undefined;
}

function toBool(value: unknown): boolean | undefined {
  if (value == null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  const raw = String(value).toLowerCase();
  if (raw === '1' || raw === 'true' || raw === 'yes') return true;
  if (raw === '0' || raw === 'false' || raw === 'no') return false;
  return undefined;
}

export class CreateStatusDto {
  @IsOptional()
  @IsString()
  @MaxLength(700)
  text?: string;

  @IsOptional()
  @IsString()
  @MaxLength(700)
  caption?: string;

  @IsOptional()
  @IsIn(['TEXT', 'IMAGE', 'VIDEO', 'GIF'])
  kind?: 'TEXT' | 'IMAGE' | 'VIDEO' | 'GIF';

  @IsOptional()
  @IsString()
  @MaxLength(16)
  backgroundColor?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  fontStyle?: string;

  @IsOptional()
  @IsIn(['left', 'center', 'right'])
  textAlign?: 'left' | 'center' | 'right';

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  overlaysJson?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  gifUrl?: string;

  @IsOptional()
  @IsIn(['CONTACTS', 'CONTACTS_EXCEPT', 'ONLY_SHARE_WITH'])
  audienceMode?: 'CONTACTS' | 'CONTACTS_EXCEPT' | 'ONLY_SHARE_WITH';

  @IsOptional()
  @Transform(({ value }) => toStringArray(value))
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  audienceUserIds?: string[];

  @IsOptional()
  @Transform(({ value }) => toStringArray(value))
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  mentionUserIds?: string[];

  @IsOptional()
  @Transform(({ value }) => toBool(value))
  @IsBoolean()
  allowReshare?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  sourceStatusId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  clientId?: string;

  /** Legacy PUT /status field — ignored for new creates. */
  @IsOptional()
  @IsString()
  keepImage?: string;
}

export class UpdateStatusPrivacyDto {
  @IsOptional()
  @IsIn(['CONTACTS', 'CONTACTS_EXCEPT', 'ONLY_SHARE_WITH'])
  mode?: 'CONTACTS' | 'CONTACTS_EXCEPT' | 'ONLY_SHARE_WITH';

  @IsOptional()
  @Transform(({ value }) => toStringArray(value) ?? [])
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  audienceUserIds?: string[];

  @IsOptional()
  @IsBoolean()
  hideReadReceipts?: boolean;

  @IsOptional()
  @IsBoolean()
  notifyNewStatus?: boolean;

  @IsOptional()
  @IsBoolean()
  notifyMentions?: boolean;

  @IsOptional()
  @IsBoolean()
  notifyReactions?: boolean;

  @IsOptional()
  @IsBoolean()
  notifyReplies?: boolean;
}

export class StatusReactionDto {
  @IsString()
  @MaxLength(16)
  emoji!: string;
}

export class StatusReplyDto {
  @IsString()
  @MaxLength(2000)
  text!: string;
}

export class StatusReportDto {
  @IsString()
  @MaxLength(500)
  reason!: string;
}
