import { IsIn, IsString } from 'class-validator';
import { GAME_IDS, GameId } from '../../users/game-profiles';

/** Owner-only — moves a member's roster + guild seat to a different game. */
export class UpdateMemberGameDto {
  @IsString()
  targetUserId: string;

  @IsIn(GAME_IDS)
  game: GameId;
}
