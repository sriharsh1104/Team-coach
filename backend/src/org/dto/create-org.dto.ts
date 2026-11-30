import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { MembershipRole } from '@prisma/client';
import { GAME_IDS, GameId } from '../../users/game-profiles';

export class CreateOrgDto {
  @IsString()
  @MinLength(2)
  name: string;

  // Which game this org's founding roster/guild is for. Omit for the
  // original Free Fire behavior.
  @IsOptional()
  @IsIn(GAME_IDS)
  game?: GameId;

  // Optional override — org.service.ts defaults the owner to COACH when
  // this isn't sent.
  @IsOptional()
  @IsIn([MembershipRole.PLAYER, MembershipRole.COACH, MembershipRole.ANALYST])
  role?: MembershipRole;

  /** Free Fire guild ID — digits only; omit or blank to skip. */
  @IsOptional()
  @ValidateIf((_, v) => v !== '' && v != null)
  @IsString()
  @Matches(/^\d+$/, { message: 'Free Fire guild ID must contain only numbers' })
  @MaxLength(20)
  freeFireGuildId?: string;
}
