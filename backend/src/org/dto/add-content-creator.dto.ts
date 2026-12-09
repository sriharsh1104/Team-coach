import { IsArray, IsOptional, IsString, MaxLength } from 'class-validator';

export class AddContentCreatorDto {
  @IsString()
  userId: string;

  /** Esports title(s) this person creates content for — see Membership.game. Empty = all games. */
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  games?: string[];
}
