import { Transform } from 'class-transformer';
import { IsBoolean, IsString, MaxLength } from 'class-validator';

export class SetEncryptionDto {
  @IsString()
  @MaxLength(120)
  channelKey: string;

  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  enabled: boolean;
}
