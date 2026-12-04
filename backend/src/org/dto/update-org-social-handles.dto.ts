import { IsEmail, IsOptional, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';
import {
  DISCORD_URL_REGEX,
  INSTAGRAM_URL_REGEX,
  KICK_URL_REGEX,
  SOCIAL_URL_MESSAGES,
  TELEGRAM_URL_REGEX,
  YOUTUBE_URL_REGEX,
} from '../../users/social-url.util';

/** Empty string clears the field; omit leaves it unchanged. */
function optionalUrl() {
  return ValidateIf((_, v) => v !== undefined && v !== null && String(v).trim() !== '');
}

export class UpdateOrgSocialHandlesDto {
  @IsOptional()
  @ValidateIf((_, v) => v !== undefined && v !== null && String(v).trim() !== '')
  @IsEmail({}, { message: 'Contact email must be a valid email' })
  @MaxLength(120)
  contactEmail?: string | null;

  @IsOptional()
  @optionalUrl()
  @IsString()
  @Matches(INSTAGRAM_URL_REGEX, { message: SOCIAL_URL_MESSAGES.instagramUrl })
  @MaxLength(300)
  instagramUrl?: string | null;

  @IsOptional()
  @optionalUrl()
  @IsString()
  @Matches(DISCORD_URL_REGEX, { message: SOCIAL_URL_MESSAGES.discordUrl })
  @MaxLength(300)
  discordUrl?: string | null;

  @IsOptional()
  @optionalUrl()
  @IsString()
  @Matches(YOUTUBE_URL_REGEX, { message: SOCIAL_URL_MESSAGES.youtubeUrl })
  @MaxLength(300)
  youtubeUrl?: string | null;

  @IsOptional()
  @optionalUrl()
  @IsString()
  @Matches(KICK_URL_REGEX, { message: SOCIAL_URL_MESSAGES.kickUrl })
  @MaxLength(300)
  kickUrl?: string | null;

  @IsOptional()
  @optionalUrl()
  @IsString()
  @Matches(TELEGRAM_URL_REGEX, { message: SOCIAL_URL_MESSAGES.telegramUrl })
  @MaxLength(300)
  telegramUrl?: string | null;
}
