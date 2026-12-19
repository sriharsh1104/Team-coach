import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

function toBool(value: unknown): boolean | undefined {
  if (value === true || value === 'true' || value === 1 || value === '1') {
    return true;
  }
  if (value === false || value === 'false' || value === 0 || value === '0') {
    return false;
  }
  return undefined;
}

export class SendMessageDto {
  /** "org" for team chat, or "dm:{userA}:{userB}" with sorted ids. */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  channelKey?: string;

  @ValidateIf((o) => !o.mediaUrl)
  @IsString()
  @MinLength(1)
  @MaxLength(34000)
  text?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  mediaUrl?: string;

  @IsOptional()
  @IsIn(['IMAGE', 'VIDEO', 'AUDIO', 'FILE'])
  mediaType?: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE';

  /** Client-generated id so the sender can reconcile an optimistic bubble. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  clientId?: string;

  /** Optional parent message id for a reply. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  replyToId?: string;

  /** WhatsApp-style view-once photo. */
  @IsOptional()
  @Transform(({ value }) => toBool(value))
  @IsBoolean()
  viewOnce?: boolean;

  /** True when `text` is client-side NaCl ciphertext. */
  @IsOptional()
  @Transform(({ value }) => toBool(value))
  @IsBoolean()
  encrypted?: boolean;
}
