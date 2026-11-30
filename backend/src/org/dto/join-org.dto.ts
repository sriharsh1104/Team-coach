import { IsIn, IsOptional, IsString } from 'class-validator';
import { GAME_IDS, GameId } from '../../users/game-profiles';

export class JoinOrgDto {
  // Guild join: orgId (browse list) / orgCode / referralToken.
  // Roster join (joinOrg): rosterCode / referralToken (rosterReferralToken).
  @IsOptional()
  @IsString()
  orgId?: string;

  // Which game chapter of the org to join as. Omit for the original Free
  // Fire behavior (an org's existing members keep whatever game their seat
  // already carries — this only applies to the NEW seat being created).
  @IsOptional()
  @IsIn(GAME_IDS)
  game?: GameId;

  @IsOptional()
  @IsString()
  orgCode?: string;

  @IsOptional()
  @IsString()
  rosterCode?: string;

  @IsOptional()
  @IsString()
  referralToken?: string;

  /** Optional inviter attribution from `/join/<token>?ref=<userId>`. */
  @IsOptional()
  @IsString()
  invitedByUserId?: string;
}
