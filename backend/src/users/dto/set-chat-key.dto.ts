import { IsString, MaxLength, MinLength } from 'class-validator';

export class SetChatKeyDto {
  @IsString()
  @MinLength(40)
  @MaxLength(64)
  publicKey: string;
}
