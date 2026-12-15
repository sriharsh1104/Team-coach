import { Allow, IsBoolean, IsEmail, IsOptional, IsString } from 'class-validator';

export class LoginDto {
  @IsEmail()
  email: string;

  @IsString()
  password: string;

  /**
   * Set only by the admin host. A correct password for any other account
   * is rejected and no session is issued.
   */
  @Allow()
  @IsOptional()
  @IsBoolean()
  adminPortal?: boolean;
}
