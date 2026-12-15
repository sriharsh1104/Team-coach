import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { OAuth2Client } from 'google-auth-library';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { PrismaService } from '../prisma/prisma.service';
import { MailerService } from '../mailer/mailer.service';

// googleLogin's email_verified check and logout's tokenVersion bump don't
// need a real Postgres + Google OAuth round trip to verify — mocked deps
// (same manual-instantiation style as voice.service.spec.ts) keep this fast
// and lets us simulate payloads the real e2e suite can't reach a Google
// token for in the first place.
describe('AuthService (unit)', () => {
  let verifyIdTokenSpy: jest.SpyInstance;

  afterEach(() => {
    verifyIdTokenSpy?.mockRestore();
  });

  function buildService(prismaOverrides: Record<string, unknown> = {}) {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
        findUniqueOrThrow: jest.fn().mockResolvedValue(null),
        create: jest
          .fn()
          .mockImplementation(
            ({ data }: { data: Record<string, unknown> }) => ({
              id: 'new-user-id',
              tokenVersion: 0,
              ...data,
            }),
          ),
        update: jest
          .fn()
          .mockImplementation(
            ({
              where,
              data,
            }: {
              where: { id: string };
              data: Record<string, unknown>;
            }) => ({
              id: where.id,
              tokenVersion: 0,
              ...data,
            }),
          ),
        delete: jest.fn().mockResolvedValue({}),
      },
      emailVerificationCode: {
        upsert: jest.fn().mockResolvedValue({}),
        findUnique: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockResolvedValue({}),
        delete: jest.fn().mockResolvedValue({}),
      },
      passwordResetCode: {
        upsert: jest.fn().mockResolvedValue({}),
        findUnique: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockResolvedValue({}),
        delete: jest.fn().mockResolvedValue({}),
      },
      membership: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      guildMembership: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      revokedToken: {
        upsert: jest.fn().mockResolvedValue({}),
      },
      authSession: {
        create: jest.fn().mockResolvedValue({}),
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      recoveryEmailCode: {
        upsert: jest.fn().mockResolvedValue({}),
        findUnique: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockResolvedValue({}),
        delete: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      $transaction: jest
        .fn()
        .mockImplementation(async (ops: unknown) => {
          if (Array.isArray(ops)) {
            return Promise.all(ops);
          }
          return undefined;
        }),
      ...prismaOverrides,
    } as unknown as PrismaService;

    const jwtService = {
      signAsync: jest.fn().mockResolvedValue('signed-jwt'),
      verifyAsync: jest.fn(),
      decode: jest.fn().mockReturnValue({
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    } as unknown as JwtService;

    const configService = {
      get: jest.fn().mockReturnValue('test-google-client-id'),
    } as unknown as ConfigService;

    const mailerService = {
      sendSignupOtp: jest.fn().mockResolvedValue(undefined),
      sendGeneratedPassword: jest.fn().mockResolvedValue(undefined),
      sendPasswordReset: jest.fn().mockResolvedValue(undefined),
      sendRecoveryEmailOtp: jest.fn().mockResolvedValue(undefined),
    } as unknown as MailerService;

    const service = new AuthService(
      prisma,
      jwtService,
      configService,
      mailerService,
    );
    return { service, prisma, jwtService, mailerService };
  }

  function mockGooglePayload(payload: Record<string, unknown> | null) {
    verifyIdTokenSpy = jest
      .spyOn(OAuth2Client.prototype, 'verifyIdToken')
      .mockResolvedValue({ getPayload: () => payload } as never);
  }

  const verifiedPayload = {
    sub: 'google-sub-123',
    email: 'player@example.com',
    email_verified: true,
    name: 'Player One',
    picture: 'https://example.com/pic.jpg',
  };

  describe('googleLogin', () => {
    it('SECURITY: rejects an unverified Google email instead of creating or linking an account', async () => {
      const { service, prisma } = buildService();
      mockGooglePayload({ ...verifiedPayload, email_verified: false });

      await expect(service.googleLogin({ idToken: 'fake' })).rejects.toThrow(
        UnauthorizedException,
      );
      expect(prisma.user.create).not.toHaveBeenCalled();
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('rejects when email_verified is missing from the payload entirely', async () => {
      const { service, prisma } = buildService();
      const { email_verified: _unused, ...withoutVerified } = verifiedPayload;
      mockGooglePayload(withoutVerified);

      await expect(service.googleLogin({ idToken: 'fake' })).rejects.toThrow(
        UnauthorizedException,
      );
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it('admin portal does not create an account for an unknown Google user', async () => {
      const { service, prisma } = buildService();
      mockGooglePayload(verifiedPayload);

      await expect(
        service.googleLogin({ idToken: 'fake', adminPortal: true }),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.user.create).not.toHaveBeenCalled();
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('creates a new user when the email is verified and no account exists yet, with a generated password emailed to them', async () => {
      const { service, prisma, mailerService } = buildService();
      mockGooglePayload(verifiedPayload);

      const result = await service.googleLogin({ idToken: 'fake' });

      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            email: 'player@example.com',
            googleId: 'google-sub-123',
            emailVerified: true,
            passwordHash: expect.any(String),
          }),
        }),
      );
      expect('accessToken' in result && result.accessToken).toBe('signed-jwt');
      expect('passwordEmailSent' in result && result.passwordEmailSent).toBe(
        true,
      );
      expect(mailerService.sendGeneratedPassword).toHaveBeenCalledWith(
        'player@example.com',
        expect.any(String),
      );
      // The emailed password must be the plaintext, not the stored hash.
      const [, emailedPassword] = (
        mailerService.sendGeneratedPassword as jest.Mock
      ).mock.calls[0];
      const createdData = (prisma.user.create as jest.Mock).mock.calls[0][0]
        .data;
      expect(createdData.passwordHash).not.toBe(emailedPassword);
      await expect(
        bcrypt.compare(emailedPassword, createdData.passwordHash),
      ).resolves.toBe(true);
    });

    it('rolls back the new user and fails the login when the password email cannot be sent', async () => {
      const { service, prisma, mailerService } = buildService();
      mockGooglePayload(verifiedPayload);
      (mailerService.sendGeneratedPassword as jest.Mock).mockRejectedValue(
        new Error('Resend down'),
      );

      await expect(service.googleLogin({ idToken: 'fake' })).rejects.toThrow(
        ServiceUnavailableException,
      );
      expect(prisma.user.create).toHaveBeenCalled();
      expect(prisma.user.delete).toHaveBeenCalledWith({
        where: { id: 'new-user-id' },
      });
      expect(mailerService.sendGeneratedPassword).toHaveBeenCalledTimes(3);
    });

    it('links googleId onto an existing password account with the same verified email, without creating a duplicate or generating a password', async () => {
      const existingUser = {
        id: 'existing-id',
        email: 'player@example.com',
        passwordHash: 'already-hashed',
        tokenVersion: 0,
      };
      const { service, prisma, mailerService } = buildService({
        user: {
          findUnique: jest
            .fn()
            .mockResolvedValueOnce(null) // lookup by googleId: no linked account yet
            .mockResolvedValueOnce(existingUser), // lookup by email: existing password account
          update: jest
            .fn()
            .mockResolvedValue({ ...existingUser, googleId: 'google-sub-123' }),
          create: jest.fn(),
        },
      });
      mockGooglePayload(verifiedPayload);

      await service.googleLogin({ idToken: 'fake' });

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'existing-id' },
        data: { googleId: 'google-sub-123', emailVerified: true },
      });
      expect(prisma.user.create).not.toHaveBeenCalled();
      expect(mailerService.sendGeneratedPassword).not.toHaveBeenCalled();
    });

    it('backfills and emails a password for a legacy Google user that still has no passwordHash', async () => {
      const legacyUser = {
        id: 'legacy-id',
        email: 'player@example.com',
        googleId: 'google-sub-123',
        passwordHash: null,
        tokenVersion: 0,
        twoFactorEnabled: false,
        name: 'Player',
      };
      const { service, prisma, mailerService } = buildService({
        user: {
          findUnique: jest.fn().mockResolvedValue(legacyUser),
          update: jest
            .fn()
            .mockImplementation(
              ({ data }: { data: Record<string, unknown> }) => ({
                ...legacyUser,
                ...data,
              }),
            ),
          create: jest.fn(),
        },
      });
      mockGooglePayload(verifiedPayload);

      const result = await service.googleLogin({ idToken: 'fake' });

      expect(mailerService.sendGeneratedPassword).toHaveBeenCalledWith(
        'player@example.com',
        expect.any(String),
      );
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'legacy-id' },
          data: expect.objectContaining({ passwordHash: expect.any(String) }),
        }),
      );
      expect('passwordEmailSent' in result && result.passwordEmailSent).toBe(
        true,
      );
    });
  });

  describe('signup', () => {
    it('creates the user and returns an email-verification challenge instead of a session', async () => {
      const { service, prisma, mailerService } = buildService();

      const result = await service.signup({
        email: 'a@b.com',
        password: 'Password123!',
        name: 'A',
      });

      expect(prisma.user.create).toHaveBeenCalled();
      expect(result).toEqual({
        requiresEmailVerification: true,
        challengeToken: 'signed-jwt',
      });
      expect(mailerService.sendSignupOtp).toHaveBeenCalledWith(
        'a@b.com',
        expect.stringMatching(/^\d{6}$/),
      );
    });
  });

  describe('verifyEmailSignup', () => {
    async function buildVerifiedChallenge({
      code = '123456',
      storedCode = '123456',
      attempts = 0,
      expiresAt = new Date(Date.now() + 60000),
    }: {
      code?: string;
      storedCode?: string;
      attempts?: number;
      expiresAt?: Date;
    } = {}) {
      const codeHash = await bcrypt.hash(storedCode, 4);
      const { service, prisma, jwtService } = buildService({
        user: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'u1',
            email: 'a@b.com',
            tokenVersion: 3,
            emailVerified: false,
          }),
          update: jest.fn().mockResolvedValue({
            id: 'u1',
            email: 'a@b.com',
            name: 'A',
            avatarUrl: null,
            tokenVersion: 3,
            emailVerified: true,
          }),
        },
        emailVerificationCode: {
          findUnique: jest.fn().mockResolvedValue({
            userId: 'u1',
            codeHash,
            expiresAt,
            attempts,
          }),
          update: jest.fn().mockResolvedValue({}),
          delete: jest.fn().mockResolvedValue({}),
        },
      });
      (jwtService.verifyAsync as jest.Mock).mockResolvedValue({
        sub: 'u1',
        purpose: 'email-verification',
      });
      return { service, prisma, jwtService, code };
    }

    it('logs the user in and embeds their tokenVersion in the access token on a correct code', async () => {
      const { service, prisma, jwtService } = await buildVerifiedChallenge();

      const result = await service.verifyEmailSignup({
        challengeToken: 'token',
        code: '123456',
      });

      expect(prisma.emailVerificationCode.delete).toHaveBeenCalledWith({
        where: { userId: 'u1' },
      });
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: { emailVerified: true },
      });
      expect(jwtService.signAsync).toHaveBeenCalledWith(
        expect.objectContaining({ sub: 'u1', tokenVersion: 3 }),
      );
      expect('accessToken' in result && result.accessToken).toBe('signed-jwt');
    });

    it('rejects an incorrect code and increments the attempt counter', async () => {
      const { service, prisma } = await buildVerifiedChallenge({
        storedCode: '654321',
      });

      await expect(
        service.verifyEmailSignup({ challengeToken: 'token', code: '123456' }),
      ).rejects.toThrow(UnauthorizedException);
      expect(prisma.emailVerificationCode.update).toHaveBeenCalledWith({
        where: { userId: 'u1' },
        data: { attempts: { increment: 1 } },
      });
    });

    it('rejects an expired code', async () => {
      const { service } = await buildVerifiedChallenge({
        expiresAt: new Date(Date.now() - 1000),
      });

      await expect(
        service.verifyEmailSignup({ challengeToken: 'token', code: '123456' }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('deletes the code and refuses further attempts once the attempt cap is hit', async () => {
      const { service, prisma } = await buildVerifiedChallenge({ attempts: 5 });

      await expect(
        service.verifyEmailSignup({ challengeToken: 'token', code: '123456' }),
      ).rejects.toThrow(UnauthorizedException);
      expect(prisma.emailVerificationCode.delete).toHaveBeenCalledWith({
        where: { userId: 'u1' },
      });
    });
  });

  describe('resendEmailVerification', () => {
    it('issues and emails a fresh code for an unverified user', async () => {
      const { service, prisma, jwtService, mailerService } = buildService({
        user: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'u1',
            email: 'a@b.com',
            emailVerified: false,
          }),
        },
      });
      (jwtService.verifyAsync as jest.Mock).mockResolvedValue({
        sub: 'u1',
        purpose: 'email-verification',
      });

      const result = await service.resendEmailVerification({
        challengeToken: 'token',
      });

      expect(result).toEqual({ success: true });
      expect(prisma.emailVerificationCode.upsert).toHaveBeenCalled();
      expect(mailerService.sendSignupOtp).toHaveBeenCalledWith(
        'a@b.com',
        expect.stringMatching(/^\d{6}$/),
      );
    });

    it('rejects resending for an already-verified account', async () => {
      const { service, jwtService, mailerService } = buildService({
        user: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'u1',
            email: 'a@b.com',
            emailVerified: true,
          }),
        },
      });
      (jwtService.verifyAsync as jest.Mock).mockResolvedValue({
        sub: 'u1',
        purpose: 'email-verification',
      });

      await expect(
        service.resendEmailVerification({ challengeToken: 'token' }),
      ).rejects.toThrow(BadRequestException);
      expect(mailerService.sendSignupOtp).not.toHaveBeenCalled();
    });
  });

  describe('forgotPassword', () => {
    it('issues and emails a reset code when the account exists', async () => {
      const { service, prisma, mailerService } = buildService({
        user: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'u1',
            email: 'a@b.com',
            passwordHash: 'hashed',
          }),
        },
      });

      const result = await service.forgotPassword({ email: 'a@b.com' });

      expect(result).toEqual({ success: true });
      expect(prisma.passwordResetCode.upsert).toHaveBeenCalled();
      expect(mailerService.sendPasswordReset).toHaveBeenCalledWith(
        'a@b.com',
        expect.stringMatching(/^\d{6}$/),
      );
    });

    it('SECURITY: returns the same generic success for an unknown email, without emailing anyone', async () => {
      const { service, mailerService } = buildService({
        user: { findFirst: jest.fn().mockResolvedValue(null) },
      });

      const result = await service.forgotPassword({ email: 'nobody@b.com' });

      expect(result).toEqual({ success: true });
      expect(mailerService.sendPasswordReset).not.toHaveBeenCalled();
    });
  });

  describe('resetPassword', () => {
    async function buildResetChallenge({
      code = '123456',
      storedCode = '123456',
      attempts = 0,
      expiresAt = new Date(Date.now() + 60000),
    }: {
      code?: string;
      storedCode?: string;
      attempts?: number;
      expiresAt?: Date;
    } = {}) {
      const codeHash = await bcrypt.hash(storedCode, 4);
      const { service, prisma } = buildService({
        user: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'u1',
            email: 'a@b.com',
            tokenVersion: 3,
          }),
          update: jest.fn().mockResolvedValue({}),
        },
        passwordResetCode: {
          findUnique: jest.fn().mockResolvedValue({
            userId: 'u1',
            codeHash,
            expiresAt,
            attempts,
          }),
          update: jest.fn().mockResolvedValue({}),
          delete: jest.fn().mockResolvedValue({}),
        },
      });
      return { service, prisma, code };
    }

    it('rotates the password hash and bumps tokenVersion on a correct code', async () => {
      const { service, prisma } = await buildResetChallenge();

      const result = await service.resetPassword({
        email: 'a@b.com',
        code: '123456',
        newPassword: 'NewPassword123!',
      });

      expect(prisma.passwordResetCode.delete).toHaveBeenCalledWith({
        where: { userId: 'u1' },
      });
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: {
          passwordHash: expect.any(String),
          tokenVersion: { increment: 1 },
        },
      });
      expect(result).toEqual({ success: true });
    });

    it('rejects an incorrect code and increments the attempt counter', async () => {
      const { service, prisma } = await buildResetChallenge({
        storedCode: '654321',
      });

      await expect(
        service.resetPassword({
          email: 'a@b.com',
          code: '123456',
          newPassword: 'NewPassword123!',
        }),
      ).rejects.toThrow(UnauthorizedException);
      expect(prisma.passwordResetCode.update).toHaveBeenCalledWith({
        where: { userId: 'u1' },
        data: { attempts: { increment: 1 } },
      });
    });

    it('rejects an expired code', async () => {
      const { service } = await buildResetChallenge({
        expiresAt: new Date(Date.now() - 1000),
      });

      await expect(
        service.resetPassword({
          email: 'a@b.com',
          code: '123456',
          newPassword: 'NewPassword123!',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('deletes the code and refuses further attempts once the attempt cap is hit', async () => {
      const { service, prisma } = await buildResetChallenge({ attempts: 5 });

      await expect(
        service.resetPassword({
          email: 'a@b.com',
          code: '123456',
          newPassword: 'NewPassword123!',
        }),
      ).rejects.toThrow(UnauthorizedException);
      expect(prisma.passwordResetCode.delete).toHaveBeenCalledWith({
        where: { userId: 'u1' },
      });
    });

    it('rejects an unknown email rather than revealing whether the account exists', async () => {
      const { service } = buildService({
        user: { findFirst: jest.fn().mockResolvedValue(null) },
      });

      await expect(
        service.resetPassword({
          email: 'nobody@b.com',
          code: '123456',
          newPassword: 'NewPassword123!',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('login', () => {
    async function buildLoginableUser() {
      const passwordHash = await bcrypt.hash('CorrectHorse1!', 4);
      return buildService({
        user: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'u1',
            email: 'a@b.com',
            passwordHash,
            emailVerified: true,
            twoFactorEnabled: false,
            tokenVersion: 2,
          }),
        },
      });
    }

    it('signs a normal (web) access token without an explicit expiry override', async () => {
      const { service, jwtService } = await buildLoginableUser();

      const result = await service.login({
        email: 'a@b.com',
        password: 'CorrectHorse1!',
      });

      // Called with just the payload — no second `options` argument — so the
      // token falls back to the server's configured JWT_EXPIRES_IN.
      expect(jwtService.signAsync).toHaveBeenCalledWith(
        expect.objectContaining({ sub: 'u1' }),
      );
      expect('accessToken' in result && result.accessToken).toBe('signed-jwt');
    });

    it('signs a 30-day access token when the request comes from the mobile app', async () => {
      const { service, jwtService } = await buildLoginableUser();

      await service.login(
        { email: 'a@b.com', password: 'CorrectHorse1!' },
        true,
      );

      expect(jwtService.signAsync).toHaveBeenCalledWith(
        expect.objectContaining({ sub: 'u1' }),
        { expiresIn: '30d' },
      );
    });

    it('refuses the admin portal when the password is right but the account is not a platform admin', async () => {
      const { service } = await buildLoginableUser();

      await expect(
        service.login({
          email: 'a@b.com',
          password: 'CorrectHorse1!',
          adminPortal: true,
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('signs in a platform admin on the admin portal', async () => {
      const passwordHash = await bcrypt.hash('CorrectHorse1!', 4);
      const { service } = buildService({
        user: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'admin-1',
            email: 'admin@b.com',
            passwordHash,
            emailVerified: true,
            twoFactorEnabled: false,
            tokenVersion: 2,
            isPlatformAdmin: true,
          }),
        },
      });

      const result = await service.login({
        email: 'admin@b.com',
        password: 'CorrectHorse1!',
        adminPortal: true,
      });

      expect('accessToken' in result && result.accessToken).toBe('signed-jwt');
    });
  });

  describe('logout', () => {
    it('revokes only the one token (by jti), not every session for the user', async () => {
      const { service, prisma } = buildService();
      const exp = Math.floor(Date.now() / 1000) + 3600;

      await service.logout('token-jti-1', exp);

      expect(prisma.$transaction).toHaveBeenCalled();
      expect(prisma.revokedToken.upsert).toHaveBeenCalledWith({
        where: { jti: 'token-jti-1' },
        create: { jti: 'token-jti-1', expiresAt: new Date(exp * 1000) },
        update: {},
      });
      expect(prisma.authSession.updateMany).toHaveBeenCalledWith({
        where: { jti: 'token-jti-1', revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
      expect(prisma.user.update).not.toHaveBeenCalled();
    });
  });
});
