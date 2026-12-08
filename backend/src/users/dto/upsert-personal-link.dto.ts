import { IsString, IsUrl, MaxLength } from 'class-validator';

export class UpsertPersonalLinkDto {
  @IsString()
  @MaxLength(60)
  label!: string;

  @IsString()
  @IsUrl({ require_protocol: true })
  @MaxLength(2000)
  url!: string;
}
