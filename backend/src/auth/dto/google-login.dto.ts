import { Allow, IsBoolean, IsOptional, IsString } from 'class-validator';

export class GoogleLoginDto {
  // ID token obtained on the client from Google Sign-In (Expo AuthSession /
  // @react-native-google-signin), verified server-side before trusting it.
  @IsString()
  idToken: string;

  /**
   * Set only by the admin host. Unknown Google accounts are not created,
   * and a non-admin account is not linked or signed in.
   */
  @Allow()
  @IsOptional()
  @IsBoolean()
  adminPortal?: boolean;
}
