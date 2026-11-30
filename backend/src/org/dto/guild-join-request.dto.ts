import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { GAME_IDS, GameId } from '../../users/game-profiles';

/** Ask an org's leadership to let you into their guild. */
export class RequestGuildJoinDto {
  @IsString()
  @MaxLength(64)
  orgId: string;

  // Which game chapter of the org to request. Omit for the original Free
  // Fire behavior.
  @IsOptional()
  @IsIn(GAME_IDS)
  game?: GameId;
}

/** Owner / guild leadership accepting or rejecting one request. */
export class DecideGuildJoinDto {
  @IsString()
  @MaxLength(64)
  requestId: string;

  @IsBoolean()
  accept: boolean;
}

export class CancelGuildJoinDto {
  @IsString()
  @MaxLength(64)
  requestId: string;
}
