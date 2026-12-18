import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreatePollDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  channelKey?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  question!: string;

  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(12)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(100, { each: true })
  options!: string[];

  @IsOptional()
  @IsBoolean()
  allowMultipleAnswers?: boolean;
}

export class VotePollDto {
  @IsString()
  @MinLength(1)
  optionId!: string;
}
