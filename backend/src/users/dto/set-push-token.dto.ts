import { IsIn, IsOptional, IsString, MinLength } from 'class-validator';

export class SetPushTokenDto {
  @IsString()
  @MinLength(1)
  token: string;

  @IsOptional()
  @IsIn(['ios', 'android'])
  platform?: 'ios' | 'android';
}
