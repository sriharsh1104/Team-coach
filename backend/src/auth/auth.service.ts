import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { OAuth2Client } from 'google-auth-library';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { MailerService } from '../mailer/mailer.service';
import { SignupDto } from './dto/signup.dto';
import { LoginDto } from './dto/login.dto';
import { GoogleLoginDto } from './dto/google-login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { TwoFactorSetupDto } from './dto/two-factor-setup.dto';
import { TwoFactorEnableDto } from './dto/two-factor-enable.dto';
import { TwoFactorDisableDto } from './dto/two-factor-disable.dto';
import { TwoFactorVerifyDto } from './dto/two-factor-verify.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { ResendEmailVerificationDto } from './dto/resend-email-verification.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { GuildRole, User } from '@prisma/client';
import {
  isProfileComplete,
  profileCompletionDeadline,
} from '../users/users.service';
import {
  generateBackupCodes,
  generateQrCodeDataUrl,
  generateTwoFactorSecret,
  verifyTwoFactorCode,
} from './two-factor.util';
import { generateEmailOtp } from './email-verification.util';
import { PASSWORD_REGEX, generateRandomPassword } from './password.util';

/** Optional client hints captured when minting a session (mobile headers + IP). */
export type AuthSessionClientMeta = {
  deviceName?: string;
  platform?: string;
  userAgent?: string;
  ip?: string;
  /** Stable per-install id — same phone re-login revokes prior sessions. */
  installationId?: string;
};

const BCRYPT_SALT_ROUNDS = 12;
// Mobile app sessions stay logged in much longer than the configured
// JWT_EXPIRES_IN default (which is tuned for the web app) — nobody wants to
// re-enter their password every few days on their phone. Requested
// explicitly as a floor regardless of whatever JWT_EXPIRES_IN is set to.
const MOBILE_ACCESS_TOKEN_EXPIRES_IN = '30d';
// A 6-digit OTP is short-lived (10 min), single-use, and already capped at
// MAX_EMAIL_OTP_ATTEMPTS guesses — it doesn't need the same bcrypt cost as a
// long-lived account password.
const EMAIL_OTP_BCRYPT_SALT_ROUNDS = 6;
const EMAIL_OTP_TTL_MINUTES = 10;
const MAX_EMAIL_OTP_ATTEMPTS = 5;
// Per-IP throttling (auth.controller.ts) only caps one attacker IP — it does
// nothing against a few requests spread across different IPs, each well
// under that limit, all targeting the SAME inbox. This cooldown caps the
// actual thing that matters (how often one address gets emailed) regardless
// of how many IPs ask for it.
const EMAIL_OTP_RESEND_COOLDOWN_SECONDS = 30;

// Same lifecycle as the signup OTP above, kept as separate constants since
// the two gates are independent and could diverge later.
const PASSWORD_RESET_TTL_MINUTES = 10;
const MAX_PASSWORD_RESET_ATTEMPTS = 5;
const PASSWORD_RESET_RESEND_COOLDOWN_SECONDS = 30;

interface TwoFactorChallengePayload {
  sub: string;
  purpose: '2fa-challenge';
}

interface EmailVerificationChallengePayload {
  sub: string;
  purpose: 'email-verification';
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly googleClient: OAuth2Client;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly mailerService: MailerService,
  ) {
    this.googleClient = new OAuth2Client(
      this.configService.get<string>('GOOGLE_CLIENT_ID'),
    );
  }

  /** Web + optional Android/iOS OAuth client IDs accepted as idToken audience. */
  private googleTokenAudiences(): string[] {
    const ids = [
      this.configService.get<string>('GOOGLE_CLIENT_ID'),
      this.configService.get<string>('GOOGLE_ANDROID_CLIENT_ID'),
      this.configService.get<string>('GOOGLE_IOS_CLIENT_ID'),
    ]
      .map((v) => v?.trim())
      .filter((v): v is string => Boolean(v));
    return [...new Set(ids)];
  }

  private async emailGeneratedPasswordWithRetry(
    email: string,
    password: string,
  ): Promise<void> {
    const attempts = 3;
    let lastError: unknown;
    for (let i = 1; i <= attempts; i += 1) {
      try {
        await this.mailerService.sendGeneratedPassword(email, password);
        return;
      } catch (err) {
        lastError = err;
        this.logger.warn(
          `Google password email attempt ${i}/${attempts} failed for ${email}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error(String(lastError ?? 'password email failed'));
  }

  async signup(dto: SignupDto) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({
      where: { email },
    });
    if (existing?.emailVerified) {
      // A successful Google signup/login always leaves this account with a
      // real passwordHash (see googleLogin — it mails a generated password
      // and rolls the row back if that mail fails, so this is never null for
      // a Google account that actually exists). The account is the *same*
      // one, not a duplicate — point the user at Google sign-in or, since
      // they already have a password, Forgot Password, instead of a bare
      // "already exists" that looks like a dead end.
      if (existing.googleId) {
        throw new ConflictException(
          'This email is already signed up with Google. Sign in with Google, or use "Forgot password?" to set a direct password for the same account.',
        );
      }
      throw new ConflictException('An account with this email already exists');
    }

    // An existing-but-unverified record is left exactly as it is — only a
    // fresh OTP gets sent. Nobody has proven they own this email yet at this
    // point (that's the whole purpose of the OTP about to be sent), so
    // accepting dto.password/dto.name here would let anyone who merely knows
    // the address overwrite the real signer-upper's password before they
    // ever get to verify. A resubmitted signup is treated the same as
    // resend-verification — whoever verifies gets in with the password set
    // on the *first* signup call, never a later one.
    const user =
      existing ??
      (await this.prisma.user.create({
        data: {
          email,
          passwordHash: await bcrypt.hash(dto.password, BCRYPT_SALT_ROUNDS),
          name: dto.name,
        },
      }));

    // Signup never returns a session directly — the account isn't usable
    // until the emailed code is verified (see verifyEmailSignup). Letting a
    // failed send propagate here (rather than swallowing it) means the user
    // sees "signup failed, try again" instead of an account they have no way
    // to verify.
    await this.issueEmailVerificationCode(user.id, user.email);

    const payload: EmailVerificationChallengePayload = {
      sub: user.id,
      purpose: 'email-verification',
    };
    const challengeToken = await this.jwtService.signAsync(payload, {
      expiresIn: '15m',
    });
    return { requiresEmailVerification: true as const, challengeToken };
  }

  private async issueEmailVerificationCode(userId: string, email: string) {
    const existing = await this.prisma.emailVerificationCode.findUnique({
      where: { userId },
      select: { expiresAt: true },
    });
    if (existing) {
      // expiresAt is always (last-issued time + TTL) — back that out to get
      // when this address was last actually emailed, without needing a
      // dedicated column.
      const lastSentAt =
        existing.expiresAt.getTime() - EMAIL_OTP_TTL_MINUTES * 60 * 1000;
      const sinceLastSend = Date.now() - lastSentAt;
      if (sinceLastSend < EMAIL_OTP_RESEND_COOLDOWN_SECONDS * 1000) {
        throw new ConflictException(
          'A code was just sent to this email — please wait before requesting another.',
        );
      }
    }

    const code = generateEmailOtp();
    const codeHash = await bcrypt.hash(code, EMAIL_OTP_BCRYPT_SALT_ROUNDS);
    const expiresAt = new Date(Date.now() + EMAIL_OTP_TTL_MINUTES * 60 * 1000);

    await this.prisma.emailVerificationCode.upsert({
      where: { userId },
      create: { userId, codeHash, expiresAt },
      update: { codeHash, expiresAt, attempts: 0 },
    });

    await this.mailerService.sendSignupOtp(email, code);
  }

  private async resolveEmailVerificationChallenge(challengeToken: string) {
    let payload: EmailVerificationChallengePayload;
    try {
      payload =
        await this.jwtService.verifyAsync<EmailVerificationChallengePayload>(
          challengeToken,
        );
    } catch {
      throw new UnauthorizedException(
        'That verification link has expired — please sign up again',
      );
    }
    if (payload.purpose !== 'email-verification') {
      throw new UnauthorizedException('Invalid verification challenge');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });
    if (!user) {
      throw new UnauthorizedException('Invalid verification challenge');
    }
    return user;
  }

  async verifyEmailSignup(
    dto: VerifyEmailDto,
    mobile = false,
    meta: AuthSessionClientMeta = {},
  ) {
    const user = await this.resolveEmailVerificationChallenge(
      dto.challengeToken,
    );
    if (user.emailVerified) {
      // Minting a session here with no code check at all — on the strength
      // of nothing but holding a (possibly stale, leaked, or long-expired-
      // looking but still-valid-for-15-minutes) challengeToken — would let
      // mere possession of that token log in indefinitely once the account
      // happens to be verified by any means. A legitimate double-submit
      // (two tabs, a retried request) just needs to be told to log in
      // normally instead, not silently handed a free session.
      throw new ConflictException(
        'This email is already verified — please log in',
      );
    }

    const record = await this.prisma.emailVerificationCode.findUnique({
      where: { userId: user.id },
    });
    if (!record || record.expiresAt < new Date()) {
      throw new UnauthorizedException(
        'That code has expired — request a new one',
      );
    }
    if (record.attempts >= MAX_EMAIL_OTP_ATTEMPTS) {
      await this.prisma.emailVerificationCode.delete({
        where: { userId: user.id },
      });
      throw new UnauthorizedException(
        'Too many incorrect attempts — request a new code',
      );
    }

    const matches = await bcrypt.compare(dto.code, record.codeHash);
    if (!matches) {
      await this.prisma.emailVerificationCode.update({
        where: { userId: user.id },
        data: { attempts: { increment: 1 } },
      });
      throw new UnauthorizedException('Invalid code');
    }

    await this.prisma.emailVerificationCode.delete({
      where: { userId: user.id },
    });
    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerified: true,
        // Start the 5-minute profile gate only once the email is proven —
        // earlier would race the 10-minute OTP window.
        profileCompletionExpiresAt: isProfileComplete(user)
          ? null
          : profileCompletionDeadline(),
      },
    });
    return this.buildAuthResponse(updated, mobile, meta);
  }

  async resendEmailVerification(dto: ResendEmailVerificationDto) {
    const user = await this.resolveEmailVerificationChallenge(
      dto.challengeToken,
    );
    if (user.emailVerified) {
      throw new BadRequestException('This email is already verified');
    }

    await this.issueEmailVerificationCode(user.id, user.email);
    return { success: true };
  }

  // Always returns the same generic response whether or not the email has
  // an account — leaking that distinction would let anyone enumerate
  // registered addresses one request at a time.
  async forgotPassword(dto: ForgotPasswordDto) {
    const email = dto.email.trim().toLowerCase();
    // Primary inbox or a verified recovery address both work — the OTP is
    // always delivered to whichever address the caller typed so they can
    // finish the reset without needing the locked-out primary mailbox.
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [
          { email },
          {
            recoveryEmail: email,
            recoveryEmailVerifiedAt: { not: null },
          },
        ],
      },
    });
    if (user && user.passwordHash) {
      try {
        await this.issuePasswordResetCode(user.id, email);
      } catch (err) {
        // Don't let a mail/DB failure turn into a 500 for existing accounts
        // only — that would reveal which emails are registered. Log it so
        // the real cause is visible server-side.
        this.logger.error(
          `Password reset code could not be issued for user ${user.id}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }
    return { success: true as const };
  }

  private async issuePasswordResetCode(userId: string, email: string) {
    const existing = await this.prisma.passwordResetCode.findUnique({
      where: { userId },
      select: { expiresAt: true },
    });
    if (existing) {
      // Same back-out-the-last-send trick as issueEmailVerificationCode.
      const lastSentAt =
        existing.expiresAt.getTime() - PASSWORD_RESET_TTL_MINUTES * 60 * 1000;
      const sinceLastSend = Date.now() - lastSentAt;
      if (sinceLastSend < PASSWORD_RESET_RESEND_COOLDOWN_SECONDS * 1000) {
        // forgotPassword's response must stay generic regardless — a
        // cooldown hit just means no second email goes out this time.
        return;
      }
    }

    const code = generateEmailOtp();
    const codeHash = await bcrypt.hash(code, EMAIL_OTP_BCRYPT_SALT_ROUNDS);
    const expiresAt = new Date(
      Date.now() + PASSWORD_RESET_TTL_MINUTES * 60 * 1000,
    );

    await this.prisma.passwordResetCode.upsert({
      where: { userId },
      create: { userId, codeHash, expiresAt },
      update: { codeHash, expiresAt, attempts: 0 },
    });

    await this.mailerService.sendPasswordReset(email, code);
  }

  async resetPassword(dto: ResetPasswordDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [
          { email },
          {
            recoveryEmail: email,
            recoveryEmailVerifiedAt: { not: null },
          },
        ],
      },
    });
    if (!user) {
      throw new UnauthorizedException('Invalid or expired code');
    }

    const record = await this.prisma.passwordResetCode.findUnique({
      where: { userId: user.id },
    });
    if (!record || record.expiresAt < new Date()) {
      throw new UnauthorizedException(
        'That code has expired — request a new one',
      );
    }
    if (record.attempts >= MAX_PASSWORD_RESET_ATTEMPTS) {
      await this.prisma.passwordResetCode.delete({
        where: { userId: user.id },
      });
      throw new UnauthorizedException(
        'Too many incorrect attempts — request a new code',
      );
    }

    const matches = await bcrypt.compare(dto.code, record.codeHash);
    if (!matches) {
      await this.prisma.passwordResetCode.update({
        where: { userId: user.id },
        data: { attempts: { increment: 1 } },
      });
      throw new UnauthorizedException('Invalid code');
    }

    await this.prisma.passwordResetCode.delete({ where: { userId: user.id } });
    const passwordHash = await bcrypt.hash(dto.newPassword, BCRYPT_SALT_ROUNDS);
    // Bumping tokenVersion kills every existing session — same reasoning as
    // changePassword: whoever reset the password is the only one who should
    // stay (or rather start fresh and have to) sign back in.
    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });
    await this.markAllSessionsRevoked(user.id);

    return { success: true as const };
  }

  /**
   * Refuse a blocked account. JwtStrategy stops existing sessions on their
   * next request; this is what stops a fresh sign-in, with a message that
   * explains itself instead of a generic failure the user would just retry.
   */
  private assertNotBlocked(user: { blockedAt: Date | null; blockedReason: string | null }) {
    if (!user.blockedAt) return;
    throw new UnauthorizedException(
      user.blockedReason
        ? `This account has been blocked: ${user.blockedReason}`
        : 'This account has been blocked by an administrator',
    );
  }

  async login(
    dto: LoginDto,
    mobile = false,
    meta: AuthSessionClientMeta = {},
    adminPortal = false,
  ) {
    const portal = adminPortal || dto.adminPortal === true;
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
    });
    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const passwordMatches = await bcrypt.compare(
      dto.password,
      user.passwordHash,
    );
    if (!passwordMatches) {
      throw new UnauthorizedException('Invalid email or password');
    }

    // Checked after the password, on purpose: answering "you are blocked" to
    // a wrong password would tell a stranger that the account exists.
    this.assertNotBlocked(user);

    if (portal && !user.isPlatformAdmin) {
      throw new ForbiddenException('This account cannot sign in here');
    }

    if (!user.emailVerified) {
      await this.issueEmailVerificationCode(user.id, user.email);
      const challengeToken = await this.jwtService.signAsync(
        { sub: user.id, purpose: 'email-verification' },
        { expiresIn: '15m' },
      );
      return { requiresEmailVerification: true as const, challengeToken };
    }

    return this.completeLoginOrChallenge(user, mobile, meta);
  }

  async googleLogin(
    dto: GoogleLoginDto,
    mobile = false,
    meta: AuthSessionClientMeta = {},
    adminPortal = false,
  ) {
    const portal = adminPortal || dto.adminPortal === true;
    // Anything that goes wrong here — a malformed/garbage token, an expired
    // one, or even a transient failure fetching Google's verification certs —
    // is something the caller should see as "couldn't verify your Google
    // sign-in", not a raw 500 with internal error details leaked to the client.
    let payload: {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };
    try {
      const audiences = this.googleTokenAudiences();
      const ticket = await this.googleClient.verifyIdToken({
        idToken: dto.idToken,
        audience: audiences.length === 1 ? audiences[0] : audiences,
      });
      payload = ticket.getPayload() ?? {};
    } catch {
      throw new UnauthorizedException('Invalid Google token');
    }

    if (!payload.sub || !payload.email) {
      throw new UnauthorizedException('Invalid Google token');
    }
    const email = payload.email.trim().toLowerCase();

    // An unverified email on Google's side could belong to someone other
    // than the account holder — don't let it link to or create a Team Coach
    // account under that email.
    if (!payload.email_verified) {
      throw new UnauthorizedException('Your Google email is not verified');
    }

    let user = await this.prisma.user.findUnique({
      where: { googleId: payload.sub },
    });
    let passwordEmailSent = false;

    if (user) {
      if (portal && !user.isPlatformAdmin) {
        throw new ForbiddenException('This account cannot sign in here');
      }
      // Returning Google user — only email a password when this account still
      // has none (legacy Google-only rows created before we started mailing).
      this.logger.log(
        `Google login: existing googleId for ${email}${
          user.passwordHash
            ? ' — no password email'
            : ' — backfilling password email'
        }`,
      );
      if (!user.passwordHash) {
        user = await this.assignAndEmailGooglePassword(user);
        passwordEmailSent = true;
      }
    } else {
      const existingByEmail = await this.prisma.user.findUnique({
        where: { email },
      });

      if (existingByEmail) {
        if (portal && !existingByEmail.isPlatformAdmin) {
          throw new ForbiddenException('This account cannot sign in here');
        }
        user = await this.prisma.user.update({
          where: { id: existingByEmail.id },
          data: { googleId: payload.sub, emailVerified: true },
        });
        this.logger.log(
          `Google login: linked googleId onto existing email ${email}${
            existingByEmail.passwordHash
              ? ' — no password email'
              : ' — backfilling password email'
          }`,
        );
        // Linked an email-only account that somehow has no password — still
        // give them one so email login works without Google.
        if (!existingByEmail.passwordHash) {
          user = await this.assignAndEmailGooglePassword(user);
          passwordEmailSent = true;
        }
      } else if (portal) {
        throw new ForbiddenException('This account cannot sign in here');
      } else {
        // Google already required a verified email above, so this account
        // doesn't need the signup OTP gate — emailVerified is true from
        // creation. It does still get a real password (randomly generated,
        // emailed once) so the user has a way to log in directly later, not
        // just through Google.
        const generatedPassword = generateRandomPassword();
        if (!PASSWORD_REGEX.test(generatedPassword)) {
          throw new UnauthorizedException('Could not create the account');
        }
        const passwordHash = await bcrypt.hash(
          generatedPassword,
          BCRYPT_SALT_ROUNDS,
        );
        user = await this.prisma.user.create({
          data: {
            email,
            googleId: payload.sub,
            name: payload.name ?? email,
            avatarUrl: payload.picture,
            passwordHash,
            emailVerified: true,
            profileCompletionExpiresAt: profileCompletionDeadline(),
          },
        });
        this.logger.log(
          `Google login: created new user ${email} — sending password email`,
        );

        // Must succeed: if we keep the row after a failed send, every later
        // Google login hits "existing googleId" and never emails again — which
        // looks exactly like "login works, Resend shows nothing".
        try {
          await this.emailGeneratedPasswordWithRetry(
            user.email,
            generatedPassword,
          );
          this.logger.log(`Google login: password email accepted for ${email}`);
          passwordEmailSent = true;
        } catch (err) {
          this.logger.error(
            `Failed to email generated password to ${user.email} — rolling back user`,
            err instanceof Error ? err.stack : String(err),
          );
          await this.prisma.user
            .delete({ where: { id: user.id } })
            .catch((deleteErr) => {
              this.logger.error(
                `Failed to roll back Google user ${user.id} after mail failure`,
                deleteErr instanceof Error
                  ? deleteErr.stack
                  : String(deleteErr),
              );
            });
          throw new ServiceUnavailableException(
            'Could not email your account password. Please try Google sign-in again.',
          );
        }
      }
    }

    const auth = await this.completeLoginOrChallenge(user, mobile, meta);
    if (passwordEmailSent && 'accessToken' in auth) {
      return { ...auth, passwordEmailSent: true as const };
    }
    return auth;
  }

  /**
   * Generate + email a login password for a Google-linked user that still has
   * no passwordHash. Used for legacy Google-only accounts that never received
   * a mail. Returns the updated user row.
   */
  private async assignAndEmailGooglePassword(user: User): Promise<User> {
    const generatedPassword = generateRandomPassword();
    if (!PASSWORD_REGEX.test(generatedPassword)) {
      throw new ServiceUnavailableException('Could not generate a password');
    }
    try {
      await this.emailGeneratedPasswordWithRetry(user.email, generatedPassword);
    } catch (err) {
      this.logger.error(
        `Failed to email generated password to ${user.email}`,
        err instanceof Error ? err.stack : String(err),
      );
      throw new ServiceUnavailableException(
        'Could not email your account password. Please try Google sign-in again.',
      );
    }
    const passwordHash = await bcrypt.hash(
      generatedPassword,
      BCRYPT_SALT_ROUNDS,
    );
    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });
    this.logger.log(`Google login: password email accepted for ${user.email}`);
    return updated;
  }

  // 2FA is a property of the account, not the login method — applies the
  // same way whether credentials came from a password or Google.
  private async completeLoginOrChallenge(
    user: User,
    mobile = false,
    meta: AuthSessionClientMeta = {},
  ) {
    // Every sign-in funnels through here — password, Google, and the second
    // leg of 2FA — so this is the one place that cannot be bypassed by
    // reaching the app through a different door.
    this.assertNotBlocked(user);
    // Self-service deactivate is cleared on the next successful sign-in —
    // that is the reactivate path (no separate "reactivate" button).
    let active = user;
    if (user.deactivatedAt) {
      active = await this.prisma.user.update({
        where: { id: user.id },
        data: { deactivatedAt: null },
      });
    }
    if (!active.twoFactorEnabled) {
      return this.buildAuthResponse(active, mobile, meta);
    }
    const payload: TwoFactorChallengePayload = {
      sub: active.id,
      purpose: '2fa-challenge',
    };
    const challengeToken = await this.jwtService.signAsync(payload, {
      expiresIn: '5m',
    });
    return { requiresTwoFactor: true as const, challengeToken };
  }

  async verifyTwoFactorLogin(
    dto: TwoFactorVerifyDto,
    mobile = false,
    meta: AuthSessionClientMeta = {},
  ) {
    let payload: TwoFactorChallengePayload;
    try {
      payload = await this.jwtService.verifyAsync<TwoFactorChallengePayload>(
        dto.challengeToken,
      );
    } catch {
      throw new UnauthorizedException(
        'That login challenge has expired — please log in again',
      );
    }
    if (payload.purpose !== '2fa-challenge') {
      throw new UnauthorizedException('Invalid login challenge');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });
    if (!user || !user.twoFactorEnabled) {
      throw new UnauthorizedException('Invalid login challenge');
    }

    if (dto.code) {
      const result = user.twoFactorSecret
        ? verifyTwoFactorCode(user.twoFactorSecret, dto.code, user.lastTotpStep)
        : { valid: false };
      if (!result.valid) throw new UnauthorizedException('Invalid code');
      const updated = await this.prisma.user.update({
        where: { id: user.id },
        data: { lastTotpStep: result.step },
      });
      return this.buildAuthResponse(updated, mobile, meta);
    }

    if (dto.backupCode) {
      const remaining: string[] = [];
      let matched = false;
      for (const hash of user.twoFactorBackupCodeHashes) {
        if (!matched && (await bcrypt.compare(dto.backupCode, hash))) {
          matched = true; // consume exactly one — one-time use
          continue;
        }
        remaining.push(hash);
      }
      if (!matched) throw new UnauthorizedException('Invalid backup code');
      const updated = await this.prisma.user.update({
        where: { id: user.id },
        data: { twoFactorBackupCodeHashes: remaining },
      });
      return this.buildAuthResponse(updated, mobile, meta);
    }

    throw new BadRequestException('A code or backup code is required');
  }

  // Required before touching anything 2FA-related (setup/enable/disable) —
  // a valid access token alone must never be enough to plant, replace, or
  // remove a victim's 2FA, since a token can be stolen/leaked independently
  // of the account password.
  private async assertCurrentPassword(userId: string, password: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
    });
    if (!user.passwordHash) {
      throw new BadRequestException('This account has no password set');
    }
    const matches = await bcrypt.compare(password, user.passwordHash);
    if (!matches) {
      throw new UnauthorizedException('Incorrect password');
    }
    return user;
  }

  /**
   * For Google-linked accounts whose signup password mail was missed (or lost).
   * Rotates the hash and emails the new plaintext — requires an active session
   * so only the signed-in owner can trigger it.
   */
  async emailGeneratedPassword(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
    });
    if (!user.googleId) {
      throw new BadRequestException(
        'Only Google-linked accounts can request a generated password email',
      );
    }
    const generatedPassword = generateRandomPassword();
    if (!PASSWORD_REGEX.test(generatedPassword)) {
      throw new ServiceUnavailableException('Could not generate a password');
    }
    // Email first so a failed send doesn't leave an unknown hash on the account.
    await this.emailGeneratedPasswordWithRetry(user.email, generatedPassword);
    const passwordHash = await bcrypt.hash(
      generatedPassword,
      BCRYPT_SALT_ROUNDS,
    );
    // Keep tokenVersion — recovery while already signed in via Google; bumping
    // would kick out the session that requested the email.
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
    });
    this.logger.log(`Emailed rotated password to ${user.email}`);
    return { success: true as const, email: user.email };
  }

  async setupTwoFactor(userId: string, dto: TwoFactorSetupDto) {
    const user = await this.assertCurrentPassword(userId, dto.password);
    const { base32: secret, otpauthUrl } = generateTwoFactorSecret(user.email);
    await this.prisma.user.update({
      where: { id: userId },
      data: { twoFactorSecret: secret },
    });
    const qrCodeDataUrl = await generateQrCodeDataUrl(otpauthUrl);
    return { secret, qrCodeDataUrl };
  }

  async enableTwoFactor(userId: string, dto: TwoFactorEnableDto) {
    const user = await this.assertCurrentPassword(userId, dto.password);
    if (!user.twoFactorSecret) {
      throw new BadRequestException('Call /auth/2fa/setup first');
    }
    const result = verifyTwoFactorCode(
      user.twoFactorSecret,
      dto.code,
      user.lastTotpStep,
    );
    if (!result.valid) {
      throw new UnauthorizedException('Invalid code');
    }

    const backupCodes = generateBackupCodes();
    const hashes = await Promise.all(
      backupCodes.map((code) => bcrypt.hash(code, BCRYPT_SALT_ROUNDS)),
    );
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        twoFactorEnabled: true,
        twoFactorBackupCodeHashes: hashes,
        lastTotpStep: result.step,
      },
    });

    return { backupCodes };
  }

  async disableTwoFactor(userId: string, dto: TwoFactorDisableDto) {
    await this.assertCurrentPassword(userId, dto.password);

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        twoFactorSecret: null,
        twoFactorEnabled: false,
        twoFactorBackupCodeHashes: [],
      },
    });
    return { success: true };
  }

  async changePassword(
    userId: string,
    dto: ChangePasswordDto,
    mobile = false,
    meta: AuthSessionClientMeta = {},
  ) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
    });
    if (!user.passwordHash) {
      throw new BadRequestException(
        'This account signs in with Google and has no password to change',
      );
    }
    const matches = await bcrypt.compare(
      dto.currentPassword,
      user.passwordHash,
    );
    if (!matches) {
      throw new UnauthorizedException('Current password is incorrect');
    }

    const passwordHash = await bcrypt.hash(dto.newPassword, BCRYPT_SALT_ROUNDS);
    // Bumping tokenVersion invalidates every other session — same mechanism
    // logout() uses — but buildAuthResponse below mints a fresh token for
    // THIS session so the caller stays logged in.
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });
    await this.markAllSessionsRevoked(userId);

    return this.buildAuthResponse(updated, mobile, meta);
  }

  // `exp` is always present in practice — it comes from the verified JWT
  // itself (JwtStrategy.validate), not something the caller supplies — the
  // `| undefined` only reflects jsonwebtoken's own typing for a decoded
  // payload. Falls back to a 30-day TTL in that in-practice-unreachable case
  // so the revocation row still has a sane expiresAt rather than "now".
  async logout(jti: string, exp?: number) {
    // Revokes only THIS token/session — see JwtStrategy.validate and
    // RevokedToken's own doc comment for why this is no longer the
    // tokenVersion-bump used by changePassword (which should still kill
    // every other session; a plain logout shouldn't).
    const expiresAt = exp
      ? new Date(exp * 1000)
      : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await this.prisma.$transaction([
      this.prisma.revokedToken.upsert({
        where: { jti },
        create: { jti, expiresAt },
        update: {},
      }),
      this.prisma.authSession.updateMany({
        where: { jti, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
  }

  async listSessions(
    userId: string,
    currentJti: string,
    currentExp?: number,
    meta: AuthSessionClientMeta = {},
  ) {
    const now = new Date();
    let rows = await this.prisma.authSession.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: [{ trusted: 'desc' }, { lastSeenAt: 'desc' }],
    });

    // Tokens minted before AuthSession existed still need a row so "This
    // device" shows up the first time Account Settings opens Sessions.
    let current = rows.find((row) => row.jti === currentJti);
    const installationId =
      meta.installationId?.trim().slice(0, 80) || null;
    if (!current && currentJti) {
      const expiresAt = currentExp
        ? new Date(currentExp * 1000)
        : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      current = await this.prisma.authSession.create({
        data: {
          userId,
          jti: currentJti,
          deviceName: meta.deviceName?.trim().slice(0, 120) || null,
          platform: meta.platform?.trim().slice(0, 40) || null,
          userAgent: meta.userAgent?.trim().slice(0, 400) || null,
          ip: meta.ip?.trim().slice(0, 64) || null,
          installationId,
          expiresAt,
          lastSeenAt: now,
        },
      });
      rows = [current, ...rows];
    } else if (current) {
      // Touch current session so "last active" stays meaningful without a
      // per-request write on every API call. Also backfill installationId
      // once so later re-logins on this install can replace this row.
      await this.prisma.authSession.update({
        where: { id: current.id },
        data: {
          lastSeenAt: now,
          ...(installationId && !current.installationId
            ? { installationId }
            : {}),
        },
      });
      current.lastSeenAt = now;
      if (installationId && !current.installationId) {
        current.installationId = installationId;
      }
    }

    // This device first, then trusted, then most recently active.
    rows = [...rows].sort((a, b) => {
      const aCurrent = a.jti === currentJti ? 1 : 0;
      const bCurrent = b.jti === currentJti ? 1 : 0;
      if (aCurrent !== bCurrent) return bCurrent - aCurrent;
      if (a.trusted !== b.trusted) return Number(b.trusted) - Number(a.trusted);
      return b.lastSeenAt.getTime() - a.lastSeenAt.getTime();
    });

    return {
      sessions: rows.map((row) => ({
        id: row.id,
        deviceName: row.deviceName,
        platform: row.platform,
        ip: row.ip,
        trusted: row.trusted,
        current: row.jti === currentJti,
        createdAt: row.createdAt.toISOString(),
        lastSeenAt: row.lastSeenAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
      })),
    };
  }

  async revokeSession(userId: string, sessionId: string, currentJti: string) {
    const session = await this.prisma.authSession.findFirst({
      where: { id: sessionId, userId, revokedAt: null },
    });
    if (!session) {
      throw new BadRequestException('Session not found');
    }
    if (session.jti === currentJti) {
      throw new BadRequestException(
        'Use Log out to end the session on this device',
      );
    }

    await this.prisma.$transaction([
      this.prisma.revokedToken.upsert({
        where: { jti: session.jti },
        create: { jti: session.jti, expiresAt: session.expiresAt },
        update: {},
      }),
      this.prisma.authSession.update({
        where: { id: session.id },
        data: { revokedAt: new Date() },
      }),
    ]);

    return { success: true as const };
  }

  async revokeOtherSessions(userId: string, currentJti: string) {
    const others = await this.prisma.authSession.findMany({
      where: {
        userId,
        revokedAt: null,
        NOT: { jti: currentJti },
      },
    });
    if (others.length === 0) {
      return { success: true as const, revoked: 0 };
    }

    const now = new Date();
    await this.prisma.$transaction([
      ...others.map((session) =>
        this.prisma.revokedToken.upsert({
          where: { jti: session.jti },
          create: { jti: session.jti, expiresAt: session.expiresAt },
          update: {},
        }),
      ),
      this.prisma.authSession.updateMany({
        where: {
          userId,
          revokedAt: null,
          NOT: { jti: currentJti },
        },
        data: { revokedAt: now },
      }),
    ]);

    return { success: true as const, revoked: others.length };
  }

  async setSessionTrust(userId: string, sessionId: string, trusted: boolean) {
    const session = await this.prisma.authSession.findFirst({
      where: {
        id: sessionId,
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
    if (!session) {
      throw new BadRequestException('Session not found');
    }

    const updated = await this.prisma.authSession.update({
      where: { id: session.id },
      data: { trusted },
    });

    return {
      id: updated.id,
      trusted: updated.trusted,
    };
  }

  async getRecoveryEmail(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        recoveryEmail: true,
        recoveryEmailVerifiedAt: true,
      },
    });
    return {
      recoveryEmail: user.recoveryEmail,
      verified: !!user.recoveryEmailVerifiedAt,
      verifiedAt: user.recoveryEmailVerifiedAt?.toISOString() ?? null,
    };
  }

  async requestRecoveryEmail(userId: string, rawEmail: string) {
    const email = rawEmail.trim().toLowerCase();
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true },
    });
    if (email === user.email) {
      throw new BadRequestException(
        'Recovery email must be different from your sign-in email',
      );
    }

    const taken = await this.prisma.user.findFirst({
      where: {
        OR: [
          { email },
          {
            recoveryEmail: email,
            recoveryEmailVerifiedAt: { not: null },
            NOT: { id: userId },
          },
        ],
      },
      select: { id: true },
    });
    if (taken) {
      throw new ConflictException('That email is already in use');
    }

    await this.issueRecoveryEmailCode(userId, email);
    return { success: true as const, email };
  }

  async verifyRecoveryEmail(userId: string, code: string) {
    const record = await this.prisma.recoveryEmailCode.findUnique({
      where: { userId },
    });
    if (!record || record.expiresAt < new Date()) {
      throw new UnauthorizedException(
        'That code has expired — request a new one',
      );
    }
    if (record.attempts >= MAX_EMAIL_OTP_ATTEMPTS) {
      await this.prisma.recoveryEmailCode.delete({ where: { userId } });
      throw new UnauthorizedException(
        'Too many incorrect attempts — request a new code',
      );
    }

    const matches = await bcrypt.compare(code, record.codeHash);
    if (!matches) {
      await this.prisma.recoveryEmailCode.update({
        where: { userId },
        data: { attempts: { increment: 1 } },
      });
      throw new UnauthorizedException('Invalid code');
    }

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: {
          recoveryEmail: record.email,
          recoveryEmailVerifiedAt: new Date(),
        },
      }),
      this.prisma.recoveryEmailCode.delete({ where: { userId } }),
    ]);

    return {
      recoveryEmail: record.email,
      verified: true as const,
      verifiedAt: new Date().toISOString(),
    };
  }

  async clearRecoveryEmail(userId: string) {
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: {
          recoveryEmail: null,
          recoveryEmailVerifiedAt: null,
        },
      }),
      this.prisma.recoveryEmailCode.deleteMany({ where: { userId } }),
    ]);
    return { success: true as const };
  }

  private async issueRecoveryEmailCode(userId: string, email: string) {
    const existing = await this.prisma.recoveryEmailCode.findUnique({
      where: { userId },
      select: { expiresAt: true },
    });
    if (existing) {
      const lastSentAt =
        existing.expiresAt.getTime() - EMAIL_OTP_TTL_MINUTES * 60 * 1000;
      const sinceLastSend = Date.now() - lastSentAt;
      if (sinceLastSend < EMAIL_OTP_RESEND_COOLDOWN_SECONDS * 1000) {
        throw new ConflictException(
          'A code was just sent to this email — please wait before requesting another.',
        );
      }
    }

    const code = generateEmailOtp();
    const codeHash = await bcrypt.hash(code, EMAIL_OTP_BCRYPT_SALT_ROUNDS);
    const expiresAt = new Date(Date.now() + EMAIL_OTP_TTL_MINUTES * 60 * 1000);

    await this.prisma.recoveryEmailCode.upsert({
      where: { userId },
      create: { userId, email, codeHash, expiresAt },
      update: { email, codeHash, expiresAt, attempts: 0 },
    });

    await this.mailerService.sendRecoveryEmailOtp(email, code);
  }

  private async markAllSessionsRevoked(userId: string) {
    await this.prisma.authSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Soft-revoke every active session for this install and block those JTIs. */
  private async revokeSessionsForInstallation(
    userId: string,
    installationId: string,
  ) {
    const previous = await this.prisma.authSession.findMany({
      where: {
        userId,
        installationId,
        revokedAt: null,
      },
    });
    if (previous.length === 0) return;

    const now = new Date();
    await this.prisma.$transaction([
      ...previous.map((session) =>
        this.prisma.revokedToken.upsert({
          where: { jti: session.jti },
          create: { jti: session.jti, expiresAt: session.expiresAt },
          update: {},
        }),
      ),
      this.prisma.authSession.updateMany({
        where: {
          userId,
          installationId,
          revokedAt: null,
        },
        data: { revokedAt: now },
      }),
    ]);
  }

  async currentSession(userId: string) {
    const [membership, guild] = await Promise.all([
      this.prisma.membership.findFirst({
        where: { userId },
        include: { org: true },
      }),
      this.prisma.guildMembership.findFirst({
        where: { userId },
        include: { org: true },
      }),
    ]);

    return {
      org: membership
        ? {
            id: membership.org.id,
            name: membership.org.name,
            role: membership.role,
            isOwner: membership.isOwner,
          }
        : null,
      guild: guild
        ? {
            id: guild.org.id,
            name: guild.org.name,
            role: guild.role,
          }
        : membership
          ? {
              id: membership.org.id,
              name: membership.org.name,
              role: membership.isOwner ? GuildRole.LEADER : GuildRole.MEMBER,
            }
          : null,
    };
  }

  private async buildAuthResponse(
    user: User,
    mobile = false,
    meta: AuthSessionClientMeta = {},
  ) {
    const session = await this.currentSession(user.id);

    const payload = {
      sub: user.id,
      email: user.email,
      tokenVersion: user.tokenVersion,
      // Gives this specific token an identity RevokedToken can target —
      // without it, logout would have no way to revoke only this session.
      jti: randomUUID(),
    };
    // Mobile keeps people logged in for a month regardless of JWT_EXPIRES_IN
    // (tuned for the web app) — nobody wants to re-enter their password
    // every few days on their phone. Only overriding expiresIn when mobile
    // keeps the existing single-arg signAsync call (and its tests) intact
    // for every other login path.
    const accessToken = mobile
      ? await this.jwtService.signAsync(payload, {
          expiresIn: MOBILE_ACCESS_TOKEN_EXPIRES_IN,
        })
      : await this.jwtService.signAsync(payload);

    const decoded = this.jwtService.decode(accessToken) as {
      exp?: number;
    } | null;
    const expiresAt = decoded?.exp
      ? new Date(decoded.exp * 1000)
      : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    const installationId =
      meta.installationId?.trim().slice(0, 80) || null;
    // Same phone / browser install logging in again should replace its old
    // JWT(s) rather than stacking duplicate Active Sessions rows.
    if (installationId) {
      await this.revokeSessionsForInstallation(user.id, installationId);
    }

    await this.prisma.authSession.create({
      data: {
        userId: user.id,
        jti: payload.jti,
        deviceName: meta.deviceName?.trim().slice(0, 120) || null,
        platform: meta.platform?.trim().slice(0, 40) || null,
        userAgent: meta.userAgent?.trim().slice(0, 400) || null,
        ip: meta.ip?.trim().slice(0, 64) || null,
        installationId,
        expiresAt,
      },
    });

    return {
      accessToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
        phone: user.phone,
        profileComplete: isProfileComplete(user),
        hasPassword: !!user.passwordHash,
        hasGoogle: !!user.googleId,
        twoFactorEnabled: user.twoFactorEnabled,
        // Display only — it decides whether the clients show an Admin entry
        // point. Every /admin route re-checks the database for itself, so a
        // client that fakes this flag just gets a 403 on the first call.
        isPlatformAdmin: user.isPlatformAdmin,
        // Same rule: it only decides whether the 1-on-1 voice section is
        // drawn. The token for such a call re-checks the permission on BOTH
        // people server-side.
        canDirectVoice: user.canDirectVoice,
      },
      org: session.org,
      guild: session.guild,
    };
  }
}
