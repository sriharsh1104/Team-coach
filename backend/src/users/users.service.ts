import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { JwtService } from '@nestjs/jwt';
import { MediaStorageService } from '../media/media-storage.service';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UpsertGameProfileDto } from './dto/upsert-game-profile.dto';
import { GameProfileVisibilityDto } from './dto/game-profile-visibility.dto';
import { ConfirmAccountActionDto } from './dto/confirm-account-action.dto';
import { CreateDeviceDto } from './dto/create-device.dto';
import { SetPushTokenDto } from './dto/set-push-token.dto';
import { UpsertPersonalLinkDto } from './dto/upsert-personal-link.dto';
import {
  encodePushToken,
  mergePushToken,
  removePushToken,
} from '../common/push-tokens';
import {
  GameId,
  isGameId,
  isRoleForGame,
  uidLooksValid,
} from './game-profiles';

const GAME_PROFILE_SELECT = {
  game: true,
  inGameName: true,
  inGameUid: true,
  role: true,
  showNameToMembers: true,
  showUidToMembers: true,
} as const;

const PROFILE_SELECT = {
  id: true,
  name: true,
  avatarUrl: true,
  roles: true,
  inGameName: true,
  inGameUid: true,
  primaryGame: true,
  phone: true,
  phoneVerifiedAt: true,
  whatsappUrl: true,
  instagramUrl: true,
  discordUrl: true,
  youtubeUrl: true,
  kickUrl: true,
  showPhoneToMembers: true,
  showWhatsappToMembers: true,
  showInstagramToMembers: true,
  showDiscordToMembers: true,
  showYoutubeToMembers: true,
  showKickToMembers: true,
  showCreatorBadge: true,
  showProBadge: true,
  showOwnerBadge: true,
  showManagerBadge: true,
  showEditorBadge: true,
  devices: {
    select: { id: true, name: true, model: true },
  },
  gameProfiles: {
    select: GAME_PROFILE_SELECT,
    orderBy: { game: 'asc' as const },
  },
} as const;

/**
 * Peer profiles: game + devices + social/phone gated by the owner's
 * show*ToMembers flags. Email / passwordHash are never selected.
 */
const PEER_PROFILE_SELECT = {
  id: true,
  name: true,
  avatarUrl: true,
  roles: true,
  inGameName: true,
  inGameUid: true,
  phone: true,
  phoneVerifiedAt: true,
  whatsappUrl: true,
  instagramUrl: true,
  discordUrl: true,
  youtubeUrl: true,
  kickUrl: true,
  showPhoneToMembers: true,
  showWhatsappToMembers: true,
  showInstagramToMembers: true,
  showDiscordToMembers: true,
  showYoutubeToMembers: true,
  showKickToMembers: true,
  showCreatorBadge: true,
  showProBadge: true,
  showOwnerBadge: true,
  showManagerBadge: true,
  showEditorBadge: true,
  devices: {
    select: { id: true, name: true, model: true },
  },
  gameProfiles: {
    select: GAME_PROFILE_SELECT,
    orderBy: { game: 'asc' as const },
  },
} as const;

// A profile counts as complete once the three compulsory fields are filled —
// everything else (social links) stays optional. Shared by the forced
// post-login gate (AuthService/AuthController) and anywhere else that needs
// to know whether a user still owes us this info.
export function isProfileComplete(user: {
  inGameName?: string | null;
  inGameUid?: string | null;
}): boolean {
  // Phone is optional: it can be added and verified later from the profile.
  return !!(user.inGameName && user.inGameUid);
}

/** New accounts must finish IGN+UID within this window or the row is deleted. */
export const PROFILE_COMPLETION_TTL_MINUTES = 5;

export function profileCompletionDeadline(
  from: Date = new Date(),
): Date {
  return new Date(from.getTime() + PROFILE_COMPLETION_TTL_MINUTES * 60 * 1000);
}

/** Digits only; strip IN trunk `0` / country `91` so +91-… and 10-digit match. */
export function normalizePhone(phone: string) {
  let digits = phone.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MediaStorageService,
    private readonly jwtService: JwtService,
  ) {}

  private async resolveAvatarUrl(
    avatarUrl: string | null | undefined,
    avatarFileKey: string | null | undefined,
    viewerId: string,
  ) {
    if (avatarFileKey) {
      const token = await this.jwtService.signAsync(
        { sub: viewerId, fileKey: avatarFileKey, purpose: 'media-file' },
        { expiresIn: '7d' },
      );
      return `/media/files/${encodeURIComponent(avatarFileKey)}?token=${token}`;
    }
    return avatarUrl ?? null;
  }

  /**
   * Upload a new profile photo and delete the previous stored file so the
   * DB / CDN never keep both the old and new avatar.
   */
  async setMyAvatar(userId: string, file: Express.Multer.File) {
    const existing = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { avatarFileKey: true },
    });
    const stored = await this.storage.storeUploadedFile(file);
    // Persist fileKey as source of truth; URL is reminted on read.
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        avatarFileKey: stored.fileKey,
        avatarUrl: stored.deliveryUrl,
      },
      select: { ...PROFILE_SELECT, avatarFileKey: true },
    });

    if (existing?.avatarFileKey && existing.avatarFileKey !== stored.fileKey) {
      await this.storage.deleteFile(existing.avatarFileKey);
    }

    const membership = await this.prisma.membership.findFirst({
      where: { userId },
    });
    const { avatarFileKey, ...rest } = updated;
    return {
      ...rest,
      avatarUrl: await this.resolveAvatarUrl(
        rest.avatarUrl,
        avatarFileKey,
        userId,
      ),
      role: membership?.role ?? null,
      isOwner: membership?.isOwner ?? false,
    };
  }

  async updateMyProfile(userId: string, dto: UpdateProfileDto) {
    const data: UpdateProfileDto = { ...dto };
    if (typeof data.phone === 'string') {
      // TODO(phone-verify): Phone is only ever set by Telegram verification
      // (PhoneVerifyService). Re-sending the number already on file is a
      // harmless no-op; anything else must go through the verify flow.
      const requested = normalizePhone(data.phone);
      if (requested) {
        const current = await this.prisma.user.findUniqueOrThrow({
          where: { id: userId },
          select: { phone: true },
        });
        if (requested !== current.phone) {
          throw new BadRequestException(
            'Phone verification is temporarily unavailable. Ask your team owner if you need it updated.',
          );
        }
      }
      delete data.phone;
    }
    if (typeof data.inGameName === 'string') {
      data.inGameName = data.inGameName.trim();
    }
    if (typeof data.inGameUid === 'string') {
      data.inGameUid = data.inGameUid.trim();
    }

    const touchingGameIdentity =
      data.inGameName !== undefined ||
      data.inGameUid !== undefined ||
      data.roles !== undefined;

    let existingPrimary: string | null = null;
    if (touchingGameIdentity) {
      const current = await this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { primaryGame: true },
      });
      existingPrimary = current.primaryGame;
      if (existingPrimary && existingPrimary !== 'FREE_FIRE') {
        throw new ForbiddenException(
          'Your primary game is locked. Ask your team owner to change it from Members.',
        );
      }
    }

    await this.assertUniqueProfileFields(userId, data);

    try {
      const updated = await this.prisma.user.update({
        where: { id: userId },
        data: {
          ...data,
          // First legacy IGN/UID save pins Free Fire as the primary game.
          ...(!existingPrimary &&
          (data.inGameName !== undefined || data.inGameUid !== undefined)
            ? { primaryGame: 'FREE_FIRE' }
            : {}),
        },
        select: PROFILE_SELECT,
      });

      // Keep the FREE_FIRE game-profile row aligned with the legacy columns
      // that chat / stats / the completion gate still read.
      if (touchingGameIdentity) {
        await this.mirrorFreeFireGameProfile(userId, {
          inGameName: updated.inGameName,
          inGameUid: updated.inGameUid,
          role: updated.roles[0] ?? null,
        });
      }

      if (isProfileComplete(updated)) {
        await this.clearProfileCompletionDeadline(userId);
      }

      return this.getMyProfile(userId);
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException(this.uniqueConflictMessage(err));
      }
      throw err;
    }
  }

  /**
   * Upsert the member's primary-game IGN / UID / role. The game is chosen
   * once (User.primaryGame); later saves must target that same title —
   * only the org owner can move someone via PATCH /orgs/members/game.
   * Always mirrors name/uid onto the legacy User columns so chat / stats /
   * isProfileComplete keep working for every title.
   */
  async upsertGameProfile(userId: string, dto: UpsertGameProfileDto) {
    if (!isGameId(dto.game)) {
      throw new BadRequestException('Unsupported game');
    }
    const game = dto.game as GameId;
    const inGameName =
      typeof dto.inGameName === 'string' ? dto.inGameName.trim() || null : null;
    const inGameUid =
      typeof dto.inGameUid === 'string' ? dto.inGameUid.trim() || null : null;
    const role =
      typeof dto.role === 'string' ? dto.role.trim() || null : null;

    if (!isRoleForGame(game, role)) {
      throw new BadRequestException(`Invalid role for ${game}`);
    }
    if (inGameUid && !uidLooksValid(game, inGameUid)) {
      throw new BadRequestException(
        game === 'LOL'
          ? 'Riot ID is too long'
          : 'UID must contain only numbers',
      );
    }

    const current = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { primaryGame: true },
    });
    if (current.primaryGame && current.primaryGame !== game) {
      throw new ForbiddenException(
        'Your primary game is locked. Ask your team owner to change it from Members.',
      );
    }

    if (!inGameName || !inGameUid) {
      throw new BadRequestException(
        `${game} needs both an in-game name and UID`,
      );
    }

    await this.assertUniqueProfileFields(userId, {
      inGameName,
      inGameUid,
    });
    await this.assertGameProfileUnique(userId, game, inGameName, inGameUid);

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: userId },
          data: {
            primaryGame: game,
            inGameName,
            inGameUid,
            roles: role ? [role] : [],
          },
        });
        await tx.userGameProfile.upsert({
          where: { userId_game: { userId, game } },
          create: { userId, game, inGameName, inGameUid, role },
          update: { inGameName, inGameUid, role },
        });
        // Drop leftover optional-title rows from the old multi-game UI so
        // the profile shows only the locked primary.
        await tx.userGameProfile.deleteMany({
          where: { userId, game: { not: game } },
        });
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException(this.uniqueConflictMessage(err));
      }
      throw err;
    }

    await this.clearProfileCompletionDeadline(userId);
    return this.getMyProfile(userId);
  }

  async removeGameProfile(userId: string, gameRaw: string) {
    if (!isGameId(gameRaw)) {
      throw new BadRequestException('Unsupported game');
    }
    const current = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { primaryGame: true },
    });
    if (!current.primaryGame || current.primaryGame === gameRaw) {
      throw new BadRequestException(
        'Your primary game cannot be cleared — ask your team owner to change it',
      );
    }
    await this.prisma.userGameProfile.deleteMany({
      where: { userId, game: gameRaw },
    });
    return this.getMyProfile(userId);
  }

  /**
   * Toggle whether teammates see this game's IGN and/or UID. Creates a
   * game-profile row if needed so the preference sticks even before the
   * owner fills in IGN/UID (except Free Fire, which copies from User).
   */
  async setGameProfileVisibility(
    userId: string,
    dto: GameProfileVisibilityDto,
  ) {
    if (!isGameId(dto.game)) {
      throw new BadRequestException('Unsupported game');
    }
    if (
      dto.showNameToMembers === undefined &&
      dto.showUidToMembers === undefined
    ) {
      throw new BadRequestException('Nothing to update');
    }

    const game = dto.game as GameId;
    const existing = await this.prisma.userGameProfile.findUnique({
      where: { userId_game: { userId, game } },
    });

    let seedName: string | null = existing?.inGameName ?? null;
    let seedUid: string | null = existing?.inGameUid ?? null;
    let seedRole: string | null = existing?.role ?? null;
    if (!existing && game === 'FREE_FIRE') {
      const user = await this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { inGameName: true, inGameUid: true, roles: true },
      });
      seedName = user.inGameName;
      seedUid = user.inGameUid;
      seedRole = user.roles[0] ?? null;
    }

    await this.prisma.userGameProfile.upsert({
      where: { userId_game: { userId, game } },
      create: {
        userId,
        game,
        inGameName: seedName,
        inGameUid: seedUid,
        role: seedRole,
        showNameToMembers: dto.showNameToMembers ?? true,
        showUidToMembers: dto.showUidToMembers ?? true,
      },
      update: {
        ...(dto.showNameToMembers !== undefined
          ? { showNameToMembers: dto.showNameToMembers }
          : {}),
        ...(dto.showUidToMembers !== undefined
          ? { showUidToMembers: dto.showUidToMembers }
          : {}),
      },
    });

    return this.getMyProfile(userId);
  }

  private async mirrorFreeFireGameProfile(
    userId: string,
    data: {
      inGameName: string | null;
      inGameUid: string | null;
      role: string | null;
    },
  ) {
    if (!data.inGameName && !data.inGameUid && !data.role) {
      // Keep a row if the owner already flipped privacy off — otherwise the
      // hide preference would be lost the next time they clear IGN/UID.
      const existing = await this.prisma.userGameProfile.findUnique({
        where: { userId_game: { userId, game: 'FREE_FIRE' } },
        select: { showNameToMembers: true, showUidToMembers: true },
      });
      if (
        existing &&
        (existing.showNameToMembers === false ||
          existing.showUidToMembers === false)
      ) {
        await this.prisma.userGameProfile.update({
          where: { userId_game: { userId, game: 'FREE_FIRE' } },
          data: { inGameName: null, inGameUid: null, role: null },
        });
        return;
      }
      await this.prisma.userGameProfile.deleteMany({
        where: { userId, game: 'FREE_FIRE' },
      });
      return;
    }
    await this.prisma.userGameProfile.upsert({
      where: { userId_game: { userId, game: 'FREE_FIRE' } },
      create: {
        userId,
        game: 'FREE_FIRE',
        inGameName: data.inGameName,
        inGameUid: data.inGameUid,
        role: data.role,
      },
      update: {
        inGameName: data.inGameName,
        inGameUid: data.inGameUid,
        role: data.role,
      },
    });
  }

  /**
   * Soft-pause the account. Sessions die via tokenVersion bump; the next
   * successful login clears deactivatedAt (reactivate).
   */
  async deactivateMyAccount(userId: string, dto: ConfirmAccountActionDto) {
    const user = await this.requireAccountConfirmation(userId, dto);
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        deactivatedAt: new Date(),
        tokenVersion: { increment: 1 },
      },
    });
    return { ok: true as const };
  }

  /**
   * Permanent delete. Owners must transfer/delete their team first — wiping
   * an org out from under teammates is not recoverable from the app.
   */
  async deleteMyAccount(userId: string, dto: ConfirmAccountActionDto) {
    const user = await this.requireAccountConfirmation(userId, dto);
    const owned = await this.prisma.membership.findFirst({
      where: { userId: user.id, isOwner: true },
      select: { orgId: true },
    });
    if (owned) {
      throw new BadRequestException(
        'You own a team — transfer ownership or delete the team before deleting your account',
      );
    }
    await this.prisma.user.delete({ where: { id: user.id } });
    return { ok: true as const };
  }

  private async requireAccountConfirmation(
    userId: string,
    dto: ConfirmAccountActionDto,
  ) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        passwordHash: true,
      },
    });
    if (dto.confirmEmail.trim().toLowerCase() !== user.email.toLowerCase()) {
      throw new BadRequestException(
        'Type your account email exactly to confirm',
      );
    }
    if (user.passwordHash) {
      if (!dto.password) {
        throw new BadRequestException('Password is required');
      }
      const ok = await bcrypt.compare(dto.password, user.passwordHash);
      if (!ok) {
        throw new UnauthorizedException('Incorrect password');
      }
    }
    return user;
  }

  /** Apply showName/showUid flags for teammate views; strip the flags themselves. */
  private redactGameProfilesForPeer(
    gameProfiles: Array<{
      game: string;
      inGameName: string | null;
      inGameUid: string | null;
      role: string | null;
      showNameToMembers: boolean;
      showUidToMembers: boolean;
    }>,
  ) {
    return gameProfiles
      .map((row) => {
        const inGameName = row.showNameToMembers ? row.inGameName : null;
        const inGameUid = row.showUidToMembers ? row.inGameUid : null;
        const role =
          row.showNameToMembers || row.showUidToMembers ? row.role : null;
        return {
          game: row.game,
          inGameName,
          inGameUid,
          role,
        };
      })
      .filter((row) => row.inGameName || row.inGameUid || row.role);
  }

  private async assertGameProfileUnique(
    userId: string,
    game: GameId,
    inGameName: string | null,
    inGameUid: string | null,
  ) {
    if (inGameName) {
      const taken = await this.prisma.userGameProfile.findFirst({
        where: {
          game,
          userId: { not: userId },
          inGameName: { equals: inGameName, mode: 'insensitive' },
        },
        select: { id: true },
      });
      if (taken) {
        throw new ConflictException('That in-game name is already in use');
      }
    }
    if (inGameUid) {
      const taken = await this.prisma.userGameProfile.findFirst({
        where: {
          game,
          userId: { not: userId },
          inGameUid: { equals: inGameUid, mode: 'insensitive' },
        },
        select: { id: true },
      });
      if (taken) {
        throw new ConflictException('That UID is already in use');
      }
    }
  }

  private async assertUniqueProfileFields(
    userId: string,
    data: UpdateProfileDto,
  ) {
    if (data.phone) {
      const taken = await this.prisma.user.findFirst({
        where: { phone: data.phone, id: { not: userId } },
        select: { id: true },
      });
      if (taken) {
        throw new ConflictException('That phone number is already in use');
      }
    }

    if (data.inGameName) {
      const taken = await this.prisma.user.findFirst({
        where: {
          inGameName: { equals: data.inGameName, mode: 'insensitive' },
          id: { not: userId },
        },
        select: { id: true },
      });
      if (taken) {
        throw new ConflictException('That in-game name is already in use');
      }
    }

    if (data.inGameUid) {
      const taken = await this.prisma.user.findFirst({
        where: {
          inGameUid: { equals: data.inGameUid, mode: 'insensitive' },
          id: { not: userId },
        },
        select: { id: true },
      });
      if (taken) {
        throw new ConflictException('That UID is already in use');
      }
    }
  }

  private uniqueConflictMessage(err: Prisma.PrismaClientKnownRequestError) {
    const target = err.meta?.target;
    const fields = Array.isArray(target)
      ? target.join(',')
      : String(target ?? '');
    if (fields.includes('phone')) return 'That phone number is already in use';
    if (fields.includes('inGameName')) {
      return 'That in-game name is already in use';
    }
    if (fields.includes('inGameUid')) return 'That UID is already in use';
    if (fields.includes('email')) return 'That email is already in use';
    return 'That value is already in use';
  }

  async getMyProfile(userId: string) {
    const [profile, membership, guild] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { ...PROFILE_SELECT, avatarFileKey: true },
      }),
      this.prisma.membership.findFirst({ where: { userId } }),
      this.prisma.guildMembership.findFirst({
        where: { userId },
        select: { orgId: true },
      }),
    ]);
    const orgId = membership?.orgId ?? guild?.orgId ?? null;
    const [creator, staff] = orgId
      ? await Promise.all([
          this.prisma.contentCreator.findFirst({
            where: { orgId, userId },
            select: { id: true },
          }),
          this.prisma.orgStaff.findFirst({
            where: { orgId, userId },
            select: { role: true },
          }),
        ])
      : [null, null];
    const { avatarFileKey, ...rest } = profile;
    return {
      ...rest,
      avatarUrl: await this.resolveAvatarUrl(
        rest.avatarUrl,
        avatarFileKey,
        userId,
      ),
      role: membership?.role ?? null,
      isOwner: membership?.isOwner ?? false,
      isContentCreator: !!creator,
      staffRole: staff?.role ?? null,
    };
  }

  async listMyDevices(userId: string) {
    return this.prisma.device.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async addDevice(userId: string, dto: CreateDeviceDto) {
    return this.prisma.device.create({
      data: { userId, name: dto.name, model: dto.model },
    });
  }

  async removeDevice(userId: string, deviceId: string) {
    const device = await this.prisma.device.findUnique({
      where: { id: deviceId },
    });
    if (!device || device.userId !== userId) {
      throw new NotFoundException('Device not found');
    }
    await this.prisma.device.delete({ where: { id: deviceId } });
  }

  // Personal Space — a private list of links each user keeps for themselves.
  // Never exposed on anyone else's profile.
  async listPersonalLinks(userId: string) {
    return this.prisma.personalLink.findMany({
      where: { userId },
      orderBy: { sortOrder: 'asc' },
    });
  }

  async addPersonalLink(userId: string, dto: UpsertPersonalLinkDto) {
    const last = await this.prisma.personalLink.findFirst({
      where: { userId },
      orderBy: { sortOrder: 'desc' },
      select: { sortOrder: true },
    });
    return this.prisma.personalLink.create({
      data: {
        userId,
        label: dto.label.trim(),
        url: dto.url.trim(),
        sortOrder: (last?.sortOrder ?? -1) + 1,
      },
    });
  }

  async updatePersonalLink(
    userId: string,
    linkId: string,
    dto: UpsertPersonalLinkDto,
  ) {
    const link = await this.prisma.personalLink.findUnique({
      where: { id: linkId },
    });
    if (!link || link.userId !== userId) {
      throw new NotFoundException('Link not found');
    }
    return this.prisma.personalLink.update({
      where: { id: linkId },
      data: { label: dto.label.trim(), url: dto.url.trim() },
    });
  }

  async removePersonalLink(userId: string, linkId: string) {
    const link = await this.prisma.personalLink.findUnique({
      where: { id: linkId },
    });
    if (!link || link.userId !== userId) {
      throw new NotFoundException('Link not found');
    }
    await this.prisma.personalLink.delete({ where: { id: linkId } });
  }

  async setPushToken(userId: string, dto: SetPushTokenDto) {
    // Expo tokens are per install/device. If another account still has this
    // token (e.g. logout never cleared it), strip it so the previous user
    // stops pushing to this phone after an account switch.
    await this.claimPushToken(userId, dto.token);

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { expoPushToken: true },
    });
    // Keep tokens from other devices so an old phone still gets pushes after
    // a new phone logs in (capped list — see mergePushToken).
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        expoPushToken: mergePushToken(
          user?.expoPushToken,
          encodePushToken(dto.token, dto.platform),
        ),
      },
    });
  }

  /**
   * Drop this device's Expo token from the signed-in user. Called on logout
   * so the next account on the same phone is not haunted by leftover pushes.
   */
  async clearPushToken(userId: string, dto: SetPushTokenDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { expoPushToken: true },
    });
    if (!user?.expoPushToken) return;
    await this.prisma.user.update({
      where: { id: userId },
      data: { expoPushToken: removePushToken(user.expoPushToken, dto.token) },
    });
  }

  /** Remove `token` from every user except `keepUserId`. */
  private async claimPushToken(keepUserId: string, token: string) {
    const others = await this.prisma.user.findMany({
      where: {
        id: { not: keepUserId },
        expoPushToken: { contains: token },
      },
      select: { id: true, expoPushToken: true },
    });
    for (const u of others) {
      await this.prisma.user.update({
        where: { id: u.id },
        data: { expoPushToken: removePushToken(u.expoPushToken, token) },
      });
    }
  }

  async getMemberProfile(requesterId: string, targetUserId: string) {
    if (requesterId === targetUserId) {
      return this.getMyProfile(requesterId);
    }

    const [requesterMembership, targetMembership, requesterGuild, targetGuild] =
      await Promise.all([
        this.prisma.membership.findFirst({ where: { userId: requesterId } }),
        this.prisma.membership.findFirst({ where: { userId: targetUserId } }),
        this.prisma.guildMembership.findFirst({
          where: { userId: requesterId },
        }),
        this.prisma.guildMembership.findFirst({
          where: { userId: targetUserId },
        }),
      ]);

    // Same org via either seat counts. A roster player may not have a
    // guildMembership row yet, and a guild-only joiner has no roster seat —
    // both still belong to the same org and can see each other.
    const requesterOrgId =
      requesterMembership?.orgId ?? requesterGuild?.orgId ?? null;
    const targetOrgId = targetMembership?.orgId ?? targetGuild?.orgId ?? null;
    if (!requesterOrgId || !targetOrgId || requesterOrgId !== targetOrgId) {
      throw new ForbiddenException(
        'You can only view profiles of members in your own org',
      );
    }

    const profile = await this.prisma.user.findUniqueOrThrow({
      where: { id: targetUserId },
      select: PEER_PROFILE_SELECT,
    });

    const {
      showPhoneToMembers,
      showWhatsappToMembers,
      showInstagramToMembers,
      showDiscordToMembers,
      showYoutubeToMembers,
      showKickToMembers,
      phone,
      phoneVerifiedAt,
      whatsappUrl,
      instagramUrl,
      discordUrl,
      youtubeUrl,
      kickUrl,
      gameProfiles,
      inGameName,
      inGameUid,
      roles,
      ...publicFields
    } = profile;

    const visibleGames = this.redactGameProfilesForPeer(gameProfiles);
    const freeFire = gameProfiles.find((g) => g.game === 'FREE_FIRE');
    const showFfName = freeFire?.showNameToMembers !== false;
    const showFfUid = freeFire?.showUidToMembers !== false;

    return {
      ...publicFields,
      // Strip the preference flags themselves — peers only need the filtered
      // values, not a map of what the owner chose to hide.
      phone: showPhoneToMembers ? phone : null,
      phoneVerifiedAt: showPhoneToMembers ? phoneVerifiedAt : null,
      whatsappUrl: showWhatsappToMembers ? whatsappUrl : null,
      instagramUrl: showInstagramToMembers ? instagramUrl : null,
      discordUrl: showDiscordToMembers ? discordUrl : null,
      youtubeUrl: showYoutubeToMembers ? youtubeUrl : null,
      kickUrl: showKickToMembers ? kickUrl : null,
      // Legacy Free Fire columns stay in sync with the FREE_FIRE visibility
      // flags so older clients that only read inGameName/Uid still respect hide.
      inGameName: showFfName ? inGameName : null,
      inGameUid: showFfUid ? inGameUid : null,
      roles: showFfName || showFfUid ? roles : [],
      gameProfiles: visibleGames,
      role: targetMembership?.role ?? null,
      isOwner: targetMembership?.isOwner ?? false,
      isContentCreator: !!(await this.prisma.contentCreator.findFirst({
        where: { orgId: targetOrgId, userId: targetUserId },
        select: { id: true },
      })),
      staffRole:
        (
          await this.prisma.orgStaff.findFirst({
            where: { orgId: targetOrgId, userId: targetUserId },
            select: { role: true },
          })
        )?.role ?? null,
    };
  }

  /** Drop the signup TTL once IGN+UID are both set. */
  private async clearProfileCompletionDeadline(userId: string) {
    await this.prisma.user.updateMany({
      where: {
        id: userId,
        profileCompletionExpiresAt: { not: null },
      },
      data: { profileCompletionExpiresAt: null },
    });
  }

  async blockUser(blockerId: string, blockedId: string) {
    if (blockerId === blockedId) {
      throw new BadRequestException('You cannot block yourself');
    }
    const target = await this.prisma.user.findUnique({
      where: { id: blockedId },
      select: { id: true },
    });
    if (!target) throw new NotFoundException('User not found');
    await this.prisma.userBlock.upsert({
      where: {
        blockerId_blockedId: { blockerId, blockedId },
      },
      create: { blockerId, blockedId },
      update: {},
    });
    return { blocked: true, blockedId };
  }

  async unblockUser(blockerId: string, blockedId: string) {
    await this.prisma.userBlock.deleteMany({
      where: { blockerId, blockedId },
    });
    return { blocked: false, blockedId };
  }

  async listBlockedUsers(blockerId: string) {
    const rows = await this.prisma.userBlock.findMany({
      where: { blockerId },
      orderBy: { createdAt: 'desc' },
      include: {
        blocked: { select: { id: true, name: true, avatarUrl: true } },
      },
    });
    return rows.map((r) => ({
      id: r.blocked.id,
      name: r.blocked.name,
      avatarUrl: r.blocked.avatarUrl,
      blockedAt: r.createdAt.toISOString(),
    }));
  }

  async getChatPublicKey(targetUserId: string, viewerId?: string) {
    if (viewerId && viewerId !== targetUserId) {
      const blocked = await this.isBlockedEitherWay(viewerId, targetUserId);
      if (blocked) {
        throw new ForbiddenException('You cannot message this user');
      }
    }
    const user = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, chatPublicKey: true },
    });
    if (!user) throw new NotFoundException('User not found');
    return { userId: user.id, publicKey: user.chatPublicKey };
  }

  async setChatPublicKey(userId: string, publicKey: string) {
    const cleaned = publicKey.trim();
    let bytes: Buffer;
    try {
      bytes = Buffer.from(cleaned, 'base64');
    } catch {
      throw new BadRequestException('Invalid chat public key');
    }
    if (bytes.length !== 32) {
      throw new BadRequestException('Chat public key must be 32 bytes');
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: { chatPublicKey: cleaned },
    });
    return { userId, publicKey: cleaned };
  }

  async isBlockedEitherWay(a: string, b: string): Promise<boolean> {
    const hit = await this.prisma.userBlock.findFirst({
      where: {
        OR: [
          { blockerId: a, blockedId: b },
          { blockerId: b, blockedId: a },
        ],
      },
      select: { id: true },
    });
    return !!hit;
  }

  async reportUser(
    reporterId: string,
    reportedId: string,
    reason: string,
    opts?: { channelKey?: string; messageId?: string },
  ) {
    if (reporterId === reportedId) {
      throw new BadRequestException('You cannot report yourself');
    }
    const cleaned = reason.trim();
    if (cleaned.length < 3) {
      throw new BadRequestException('Please describe why you are reporting');
    }
    const target = await this.prisma.user.findUnique({
      where: { id: reportedId },
      select: { id: true },
    });
    if (!target) throw new NotFoundException('User not found');
    const row = await this.prisma.userReport.create({
      data: {
        reporterId,
        reportedId,
        reason: cleaned.slice(0, 500),
        channelKey: opts?.channelKey?.slice(0, 120) ?? null,
        messageId: opts?.messageId ?? null,
      },
    });
    return { id: row.id, reported: true };
  }
}
