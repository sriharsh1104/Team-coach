import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { FREE_FIRE_ROLES } from '../../users/game-profiles';

function trim(value: unknown) {
  return typeof value === 'string' ? value.trim() : value;
}

export class CreateTryoutDto {
  @Transform(({ value }) => trim(value))
  @IsString()
  @MinLength(2)
  @MaxLength(32)
  ign!: string;

  @Transform(({ value }) => trim(value))
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  realName!: string;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(120)
  email!: string;

  @Transform(({ value }) => trim(value))
  @IsString()
  @Matches(/^\+?[0-9][0-9\s-]{6,18}[0-9]$/, {
    message: 'Contact must be a phone number',
  })
  contact!: string;

  @Transform(({ value }) => trim(value))
  @IsString()
  @Matches(/^\d{5,20}$/, { message: 'UID must be 5 to 20 digits' })
  uid!: string;

  @Transform(({ value }) => trim(value))
  @IsIn([...FREE_FIRE_ROLES])
  role!: (typeof FREE_FIRE_ROLES)[number];

  @Transform(({ value }) => trim(value))
  @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
  @MaxLength(500)
  clipsUrl!: string;
}
