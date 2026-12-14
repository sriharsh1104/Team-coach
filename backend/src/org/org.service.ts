import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { customAlphabet } from 'nanoid';
import {
  GuildJoinRequestStatus,
  GuildRole,
  MembershipRole,
  OrgCreationRequestStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  PushMessage,
  PushNotificationService,
} from '../common/push-notification.service';
import { RealtimeService } from '../realtime/realtime.service';
import { MediaStorageService } from '../media/media-storage.service';
import { CreateOrgDto } from './dto/create-org.dto';
import { CreateAchievementDto } from './dto/create-achievement.dto';
import { JoinOrgDto } from './dto/join-org.dto';
import { TransferOwnershipDto } from './dto/transfer-ownership.dto';
import { UpdateMemberRoleDto } from './dto/update-member-role.dto';
import { UpdateMemberGameDto } from './dto/update-member-game.dto';
import { RemoveMemberDto } from './dto/remove-member.dto';
import { AddRosterMemberDto } from './dto/add-roster-member.dto';
import { SetOwnRosterRoleDto } from './dto/set-own-roster-role.dto';
import { UpdateOrgSocialHandlesDto } from './dto/update-org-social-handles.dto';
import {
  ORGANIZATION_CHANNEL,
  guildChannelKeyFor,
  teamChannelKeyFor,
} from '../chat/chat.service';

const SOCIAL_HANDLE_KEYS = [
  'contactEmail',
  'instagramUrl',
  'discordUrl',
  'youtubeUrl',
  'kickUrl',
  'telegramUrl',
] as const;

type OrgSocialRow = {
  contactEmail: string | null;
  instagramUrl: string | null;
  discordUrl: string | null;
  youtubeUrl: string | null;
  kickUrl: string | null;
  telegramUrl: string | null;
};

function blankToNull(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function orgSocialHandles(org: OrgSocialRow) {
  return {
    contactEmail: org.contactEmail ?? null,
    instagramUrl: org.instagramUrl ?? null,
    discordUrl: org.discordUrl ?? null,
    youtubeUrl: org.youtubeUrl ?? null,
    kickUrl: org.kickUrl ?? null,
    telegramUrl: org.telegramUrl ?? null,
  };
}

// Independent per-role caps. An owner with no roster role does not take a
// seat. If they later choose one, that seat counts here. Roster shape the
// product targets: 1 owner + up to 2 coaches + 1 analyst + 5 players.
// Joiners always enter as PLAYER; only the owner can promote/demote.
const ROLE_CAPS: Partial<Record<MembershipRole, number>> = {
  [MembershipRole.COACH]: 2,
  [MembershipRole.ANALYST]: 1,
  [MembershipRole.PLAYER]: 5,
};

// Unambiguous uppercase alphabet (no 0/O/1/I) for a code players type by hand.
// 8 chars (32^8 ≈ 1.1 trillion combinations) rather than 6 (≈1.07 billion) —
// the 5/min-per-IP join throttle (org.controller.ts) only resists a single
// attacker IP; a wider keyspace is what actually matters against a
// distributed guesser spread across many IPs.
// Mirrors ChatService.GUILD_CHANNEL — imported by value would drag the whole
// chat module into OrgModule for one string.
const GUILD_CHANNEL_KEY = 'guild';

const generateOrgCode = customAlphabet('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 8);
const generateReferralToken = customAlphabet(
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
  24,
);

/** Accept raw tokens or pasted invite URLs like https://app/join/TOKEN. */
export function normalizeReferralToken(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  try {
    if (trimmed.includes('://') || trimmed.startsWith('/join/')) {
      const url = trimmed.includes('://')
        ? new URL(trimmed)
        : new URL(trimmed, 'https://placeholder.local');
      const parts = url.pathname.split('/').filter(Boolean);
      const joinIdx = parts.indexOf('join');
      if (joinIdx >= 0 && parts[joinIdx + 1]) {
        return decodeURIComponent(parts[joinIdx + 1]);
      }
      const fromQuery = url.searchParams.get('token');
      if (fromQuery) return fromQuery.trim();
    }
  } catch {
    /* fall through */
  }

  const pathMatch = trimmed.match(/(?:^|\/)join\/([A-Za-z0-9_-]+)/);
  if (pathMatch) return pathMatch[1];
  return trimmed;
}

function referralLinkFor(
  token: string,
  opts?: { invitedByUserId?: string; seat?: 'guild' | 'roster' },
) {
  const base = (process.env.WEB_PUBLIC_URL || 'http://localhost:5173').replace(
    /\/$/,
    '',
  );
  const url = new URL(`${base}/join/${token}`);
  if (opts?.seat === 'roster') url.searchParams.set('seat', 'roster');
  if (opts?.invitedByUserId) {
    url.searchParams.set('ref', opts.invitedByUserId);
  }
  return url.toString();
}

/** Pull `ref` (inviter user id) from a pasted invite URL, if present. */
export function extractInviteRef(raw?: string): string | undefined {
  if (!raw?.trim()) return undefined;
  const trimmed = raw.trim();
  try {
    if (trimmed.includes('://') || trimmed.startsWith('/join/')) {
      const url = trimmed.includes('://')
        ? new URL(trimmed)
        : new URL(trimmed, 'http://localhost');
      const ref = url.searchParams.get('ref')?.trim();
      return ref || undefined;
    }
  } catch {
    /* fall through */
  }
  const match = trimmed.match(/[?&]ref=([^&]+)/);
  return match ? decodeURIComponent(match[1]) : undefined;
}

/** `seat=roster` on invite URLs → join guild + esports roster. */
export function extractInviteSeat(raw?: string): 'guild' | 'roster' {
  if (!raw?.trim()) return 'guild';
  const trimmed = raw.trim();
  try {
    if (
      trimmed.includes('://') ||
      trimmed.startsWith('/join/') ||
      trimmed.includes('?')
    ) {
      const url = trimmed.includes('://')
        ? new URL(trimmed)
        : new URL(
            trimmed.startsWith('/')
              ? trimmed
              : `/?${trimmed.replace(/^\?/, '')}`,
            'http://localhost',
          );
      if (url.searchParams.get('seat') === 'roster') return 'roster';
    }
  } catch {
    /* fall through */
  }
  return /[?&]seat=roster(?:&|$)/.test(trimmed) ? 'roster' : 'guild';
}

@Injectable()
export class OrgService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly pushNotifications: PushNotificationService,
    private readonly storage: MediaStorageService,
    private readonly jwtService: JwtService,
  ) {}

  private notifyMembersChanged(orgId: string) {
    this.realtime.publish(orgId, 'members.changed');
  }

  /**
   * Tell one person their own seat moved, on their personal channel.
   * The org channel is no good here: someone just accepted into a guild was
   * not listening to it a moment ago, and someone just removed is not
   * listening to it any more. Without this the app only caught up on the
   * next cold start — which is exactly what "band karke aane pe aaya" was.
   */
  private notifyMembershipChanged(userId: string, orgId?: string) {
    this.realtime.publishToUser(userId, 'membership.changed', orgId);
  }

  /**
   * Public create entry. Production queues a platform-admin approval request.
   * E2E keeps the old immediate create unless FORCE_ORG_CREATE_APPROVAL=1 so
   * the hundreds of suite fixtures don't each need an admin approve step.
   */
  async submitOrgCreate(userId: string, dto: CreateOrgDto) {
    const requireApproval =
      process.env.NODE_ENV !== 'test' ||
      process.env.FORCE_ORG_CREATE_APPROVAL === '1';
    if (requireApproval) {
      return this.requestOrgCreation(userId, dto);
    }
    return this.createOrg(userId, dto);
  }

  /** Queue a new org for platform-admin approval (does not create Org yet). */
  async requestOrgCreation(userId: string, dto: CreateOrgDto) {
    await this.assertUserHasNoOrg(userId);
    await this.assertNoPendingOrgCreation(userId);

    const name = dto.name.trim();
    await this.assertOrgNameAvailable(name);

    const freeFireGuildId = normalizeFreeFireGuildId(dto.freeFireGuildId);
    const game = dto.game ?? 'FREE_FIRE';

    const request = await this.prisma.orgCreationRequest.create({
      data: {
        userId,
        name,
        game,
        freeFireGuildId,
        role: dto.role ?? null,
        status: OrgCreationRequestStatus.PENDING,
      },
    });

    return this.toOrgCreationRequestResponse(request);
  }

  async getMyOrgCreationRequest(userId: string) {
    const request = await this.prisma.orgCreationRequest.findFirst({
      where: { userId, status: OrgCreationRequestStatus.PENDING },
      orderBy: { createdAt: 'desc' },
    });
    return request ? this.toOrgCreationRequestResponse(request) : null;
  }

  /**
   * Immediate create (owner + LEADER). Used by admin approve and by e2e when
   * the approval gate is off.
   *
   * `excludePendingRequestId` — when approving, skip the self-match on the
   * pending request that is becoming this org (otherwise name check 409s).
   */
  async createOrg(
    userId: string,
    dto: CreateOrgDto,
    opts?: { excludePendingRequestId?: string },
  ) {
    await this.assertUserHasNoOrg(userId);

    const name = dto.name.trim();
    await this.assertOrgNameAvailable(name, opts?.excludePendingRequestId);

    const freeFireGuildId = normalizeFreeFireGuildId(dto.freeFireGuildId);

    try {
      const org = await this.prisma.$transaction(async (tx) => {
        const createdOrg = await tx.org.create({
          data: {
            name,
            orgCode: generateOrgCode(),
            referralToken: generateReferralToken(),
            rosterCode: generateOrgCode(),
            rosterReferralToken: generateReferralToken(),
            freeFireGuildId,
          },
        });

        const game = dto.game ?? 'FREE_FIRE';
        await tx.membership.create({
          data: {
            userId,
            orgId: createdOrg.id,
            // The person creating the org is almost always the team's coach —
            // default them there instead of leaving the role unset.
            role: dto.role ?? MembershipRole.COACH,
            isOwner: true,
            game,
          },
        });
        await tx.guildMembership.create({
          data: {
            userId,
            orgId: createdOrg.id,
            role: GuildRole.LEADER,
            game,
          },
        });

        return createdOrg;
      });

      return this.toOrgResponse(org, dto.role ?? MembershipRole.COACH, true);
    } catch (err) {
      // Race on name, or vanishingly rare orgCode collision.
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const target = err.meta?.target;
        const fields = Array.isArray(target)
          ? target.join(',')
          : String(target ?? '');
        if (fields.includes('name')) {
          throw new ConflictException('An org with that name already exists');
        }
        if (
          fields.includes('orgCode') ||
          fields.includes('rosterCode') ||
          fields.includes('referralToken') ||
          fields.includes('rosterReferralToken')
        ) {
          throw new ConflictException(
            'Could not allocate a unique invite code — please try again',
          );
        }
        if (fields.includes('userId')) {
          this.rethrowAsConflictOnDuplicateMembership(err);
        }
        throw new ConflictException('That org value is already in use');
      }
      throw err;
    }
  }

  /**
   * Platform-admin approve: create the org from a pending request, mark the
   * request APPROVED, and ping the requester so the app picks up the seat.
   */
  async approveOrgCreationRequest(adminUserId: string, requestId: string) {
    const request = await this.prisma.orgCreationRequest.findUnique({
      where: { id: requestId },
    });
    if (!request) throw new NotFoundException('Org creation request not found');
    if (request.status !== OrgCreationRequestStatus.PENDING) {
      throw new ConflictException('That request has already been decided');
    }

    const org = await this.createOrg(
      request.userId,
      {
        name: request.name,
        game: request.game as CreateOrgDto['game'],
        role: request.role ?? MembershipRole.COACH,
        freeFireGuildId: request.freeFireGuildId ?? undefined,
      },
      { excludePendingRequestId: request.id },
    );

    await this.prisma.orgCreationRequest.update({
      where: { id: request.id },
      data: {
        status: OrgCreationRequestStatus.APPROVED,
        decidedAt: new Date(),
        decidedById: adminUserId,
        createdOrgId: org.id,
      },
    });

    if (request.logoFileKey) {
      await this.applyDefaultGroupLogos(org.id, request.userId, request.game, {
        fileKey: request.logoFileKey,
        deliveryUrl: request.logoUrl,
      });
    }

    this.notifyMembershipChanged(request.userId, org.id);
    return org;
  }

  /**
   * Pending create-org: attach a logo that will become Team + Guild +
   * Organization chat photos when an admin approves.
   */
  async attachPendingOrgLogo(
    userId: string,
    stored: { fileKey: string; deliveryUrl: string | null },
  ) {
    const request = await this.prisma.orgCreationRequest.findFirst({
      where: { userId, status: OrgCreationRequestStatus.PENDING },
    });
    if (!request) {
      throw new NotFoundException('No pending org creation request');
    }
    const oldKey = request.logoFileKey;
    const updated = await this.prisma.orgCreationRequest.update({
      where: { id: request.id },
      data: {
        logoFileKey: stored.fileKey,
        logoUrl: stored.deliveryUrl,
      },
    });
    if (oldKey && oldKey !== stored.fileKey) {
      await this.storage.deleteFile(oldKey);
    }
    return {
      requestId: updated.id,
      logoUrl: stored.deliveryUrl,
    };
  }

  /**
   * Owner just got an org (direct create / e2e): set the same logo on Team,
   * Guild, and Organization chats as the starting default.
   */
  async setOwnerDefaultLogo(
    userId: string,
    stored: { fileKey: string; deliveryUrl: string | null },
  ) {
    const membership = await this.prisma.membership.findFirst({
      where: { userId },
    });
    if (!membership) {
      throw new NotFoundException('You are not part of an org yet');
    }
    if (!membership.isOwner) {
      throw new ForbiddenException('Only the org owner can set the default logo');
    }
    await this.applyDefaultGroupLogos(
      membership.orgId,
      userId,
      membership.game,
      stored,
    );
    return { ok: true as const };
  }

  /** Same fileKey on Team + Guild + Organization for the founding game. */
  private async applyDefaultGroupLogos(
    orgId: string,
    userId: string,
    game: string,
    stored: { fileKey: string; deliveryUrl: string | null },
  ) {
    const keys = [
      teamChannelKeyFor(game),
      guildChannelKeyFor(game),
      ORGANIZATION_CHANNEL,
    ];
    await Promise.all(
      keys.map((channelKey) =>
        this.prisma.chatChannelMeta.upsert({
          where: { orgId_channelKey: { orgId, channelKey } },
          create: {
            orgId,
            channelKey,
            avatarUrl: stored.deliveryUrl,
            avatarFileKey: stored.fileKey,
            updatedById: userId,
          },
          update: {
            avatarUrl: stored.deliveryUrl,
            avatarFileKey: stored.fileKey,
            updatedById: userId,
          },
        }),
      ),
    );
  }

  /**
   * Platform-admin reject: mark REJECTED. Optionally also ban the requester
   * (`ban: true`). Ban-only (request stays pending) is handled via the
   * normal admin blockUser path from the client.
   */
  async rejectOrgCreationRequest(
    adminUserId: string,
    requestId: string,
    opts?: { reason?: string; ban?: boolean },
  ) {
    const request = await this.prisma.orgCreationRequest.findUnique({
      where: { id: requestId },
      include: {
        user: {
          select: { id: true, email: true, isPlatformAdmin: true },
        },
      },
    });
    if (!request) throw new NotFoundException('Org creation request not found');
    if (request.status !== OrgCreationRequestStatus.PENDING) {
      throw new ConflictException('That request has already been decided');
    }
    if (request.userId === adminUserId) {
      throw new BadRequestException('You cannot reject your own request');
    }
    if (request.user.isPlatformAdmin) {
      throw new ForbiddenException(
        'Cannot reject a request from another platform admin',
      );
    }

    // Default ban when `ban` omitted — older clients always banned on reject.
    // New UI sends ban: false for reject-only / ban: true for reject & ban.
    const ban = opts?.ban !== false;
    const rejectReason =
      opts?.reason?.trim() ||
      'Org creation request was rejected by an admin';

    await this.prisma.$transaction(async (tx) => {
      await tx.orgCreationRequest.update({
        where: { id: request.id },
        data: {
          status: OrgCreationRequestStatus.REJECTED,
          decidedAt: new Date(),
          decidedById: adminUserId,
          rejectReason,
        },
      });
      if (ban) {
        await tx.user.update({
          where: { id: request.userId },
          data: {
            blockedAt: new Date(),
            blockedReason: rejectReason,
            tokenVersion: { increment: 1 },
          },
        });
      }
    });

    return {
      id: request.id,
      status: OrgCreationRequestStatus.REJECTED,
      userId: request.userId,
      blocked: ban,
      rejectReason,
    };
  }

  private async assertOrgNameAvailable(
    name: string,
    excludePendingRequestId?: string,
  ) {
    const existingName = await this.prisma.org.findFirst({
      where: { name: { equals: name, mode: 'insensitive' } },
      select: { id: true },
    });
    if (existingName) {
      throw new ConflictException('An org with that name already exists');
    }

    const pendingName = await this.prisma.orgCreationRequest.findFirst({
      where: {
        status: OrgCreationRequestStatus.PENDING,
        name: { equals: name, mode: 'insensitive' },
        ...(excludePendingRequestId
          ? { id: { not: excludePendingRequestId } }
          : {}),
      },
      select: { id: true },
    });
    if (pendingName) {
      throw new ConflictException(
        'An org creation request with that name is already pending',
      );
    }
  }

  private async assertNoPendingOrgCreation(userId: string) {
    const pending = await this.prisma.orgCreationRequest.findFirst({
      where: { userId, status: OrgCreationRequestStatus.PENDING },
      select: { id: true },
    });
    if (pending) {
      throw new ConflictException(
        'You already have a pending org creation request awaiting admin approval',
      );
    }
  }

  /** Joining elsewhere withdraws a waiting create — no ban. */
  private async cancelPendingOrgCreation(userId: string) {
    await this.prisma.orgCreationRequest.updateMany({
      where: { userId, status: OrgCreationRequestStatus.PENDING },
      data: {
        status: OrgCreationRequestStatus.CANCELLED,
        decidedAt: new Date(),
        rejectReason: 'Cancelled — joined another org or guild',
      },
    });
  }

  private toOrgCreationRequestResponse(request: {
    id: string;
    name: string;
    game: string;
    freeFireGuildId: string | null;
    role: MembershipRole | null;
    status: OrgCreationRequestStatus;
    createdAt: Date;
    decidedAt: Date | null;
    rejectReason: string | null;
  }) {
    return {
      id: request.id,
      name: request.name,
      game: request.game,
      freeFireGuildId: request.freeFireGuildId,
      role: request.role,
      status: request.status,
      createdAt: request.createdAt,
      decidedAt: request.decidedAt,
      rejectReason: request.rejectReason,
      // Clients key off this to show the "waiting for admin" screen.
      pending: request.status === OrgCreationRequestStatus.PENDING,
    };
  }

  async setOwnRosterRole(userId: string, dto: SetOwnRosterRoleDto) {
    const membership = await this.prisma.membership.findFirst({
      where: { userId },
    });
    if (!membership) {
      throw new NotFoundException('You are not part of an org yet');
    }
    if (!membership.isOwner) {
      throw new ForbiddenException(
        'Only the owner can choose their roster role',
      );
    }

    const role = dto.role ?? null;
    if (membership.role === role) {
      return { role };
    }

    if (role) {
      await this.prisma.$transaction(async (tx) => {
        await this.lockOrgRoster(tx, membership.orgId);
        const cap = ROLE_CAPS[role];
        if (cap !== undefined) {
          const currentCount = await tx.membership.count({
            where: {
              orgId: membership.orgId,
              game: membership.game,
              role,
              userId: { not: userId },
            },
          });
          if (currentCount >= cap) {
            throw new ConflictException(
              `This org already has the maximum of ${cap} ${role.toLowerCase()}(s)`,
            );
          }
        }
        await tx.membership.update({
          where: { id: membership.id },
          data: { role },
        });
      });
    } else {
      await this.prisma.membership.update({
        where: { id: membership.id },
        data: { role: null },
      });
    }

    return { role };
  }

  /**
   * Esports roster invite. Looks up by rosterCode / rosterReferralToken
   * (never guild orgCode). Existing platform users with no other org/guild
   * can join; already-in-guild (same org) users get a roster seat only.
   */
  async joinOrg(userId: string, dto: JoinOrgDto) {
    const rosterCode = (dto.rosterCode || dto.orgCode)?.trim();
    if (!rosterCode && !dto.referralToken) {
      throw new BadRequestException(
        'Provide either a rosterCode or a roster invite link',
      );
    }

    const referralToken = normalizeReferralToken(dto.referralToken);
    const org = await this.prisma.org.findFirst({
      where: rosterCode
        ? { rosterCode: rosterCode.toUpperCase() }
        : { rosterReferralToken: referralToken },
    });
    if (!org) {
      throw new NotFoundException(
        'No roster invite found for that code or link',
      );
    }

    const [existingRoster, existingGuild] = await Promise.all([
      this.prisma.membership.findFirst({ where: { userId } }),
      this.prisma.guildMembership.findFirst({ where: { userId } }),
    ]);

    if (existingRoster) {
      throw new ConflictException(
        existingRoster.orgId === org.id
          ? 'You are already on this roster'
          : 'You already belong to another org roster',
      );
    }
    if (existingGuild && existingGuild.orgId !== org.id) {
      throw new ConflictException('You already belong to another guild');
    }

    // Joiners never pick their own elevated role — always PLAYER.
    const role = MembershipRole.PLAYER;
    // An existing guild seat (same org, confirmed above) pins the game — a
    // roster seat must match it, never a separately chosen dto.game, or the
    // two seats end up on different games for the same person. Otherwise the
    // profile primaryGame (set once at signup) wins over the client picker.
    const profile = existingGuild
      ? null
      : await this.prisma.user.findUnique({
          where: { id: userId },
          select: { primaryGame: true },
        });
    const game = existingGuild
      ? existingGuild.game
      : (profile?.primaryGame ?? dto.game ?? 'FREE_FIRE');

    try {
      await this.prisma.$transaction(async (tx) => {
        await this.lockOrgRoster(tx, org.id);
        const cap = ROLE_CAPS[role]!;
        const currentCount = await tx.membership.count({
          where: { orgId: org.id, game, role },
        });
        if (currentCount >= cap) {
          throw new ConflictException(
            `This org already has the maximum of ${cap} players`,
          );
        }

        await tx.membership.create({
          data: { userId, orgId: org.id, role, game },
        });
        if (!existingGuild) {
          await tx.guildMembership.create({
            data: { userId, orgId: org.id, role: GuildRole.MEMBER, game },
          });
        }
      });
    } catch (err) {
      this.rethrowAsConflictOnDuplicateMembership(err);
    }

    this.notifyMembersChanged(org.id);
    await this.cancelPendingOrgCreation(userId);
    return this.toOrgResponse(org, role, false);
  }

  async getMyOrgWithMembers(userId: string) {
    const membership = await this.prisma.membership.findFirst({
      where: { userId },
      include: { org: true },
    });
    if (!membership) {
      throw new NotFoundException('You are not part of an org yet');
    }
    // The owner coordinates across every game under their org and sees
    // everyone; everyone else only sees their own game's roster.
    const rosterMembers = await this.prisma.membership.findMany({
      where: {
        orgId: membership.orgId,
        ...(membership.isOwner ? {} : { game: membership.game }),
      },
      include: { user: true },
    });

    // Roster invites / codes are owner-only. Coaches manage day-to-day play;
    // joining still works via the code or invite link the owner shared.
    const canInviteRoster = membership.isOwner;

    return {
      id: membership.org.id,
      name: membership.org.name,
      orgCode: membership.org.orgCode,
      referralLink: referralLinkFor(membership.org.referralToken),
      rosterCode: canInviteRoster ? membership.org.rosterCode : null,
      // Distinct roster token — never the guild referralToken.
      rosterReferralLink: canInviteRoster
        ? referralLinkFor(membership.org.rosterReferralToken, {
            seat: 'roster',
            invitedByUserId: userId,
          })
        : null,
      canInviteRoster,
      myRole: membership.role,
      isOwner: membership.isOwner,
      game: membership.game,
      historyVisibleToNewMembers: membership.org.historyVisibleToNewMembers,
      freeFireGuildId: membership.org.freeFireGuildId ?? null,
      socialHandles: orgSocialHandles(membership.org),
      members: rosterMembers.map((m) => ({
        userId: m.user.id,
        name: m.user.name,
        email: m.user.email,
        avatarUrl: m.user.avatarUrl,
        role: m.role,
        isOwner: m.isOwner,
        game: m.game,
        // Used by scoreboard OCR to match Free Fire IGNs (e.g. SES-SRI).
        inGameName: m.user.inGameName,
        // In-game role tags (IGL/Sniper/...), separate from the org role above.
        inGameRoles: m.user.roles,
      })),
    };
  }

  async updateHistorySetting(
    currentUserId: string,
    historyVisibleToNewMembers: boolean,
  ) {
    const current = await this.prisma.membership.findFirst({
      where: { userId: currentUserId },
    });
    if (!current) {
      throw new NotFoundException('You are not part of an org yet');
    }
    if (!current.isOwner) {
      throw new ForbiddenException(
        'Only the org owner can change this setting',
      );
    }

    await this.prisma.org.update({
      where: { id: current.orgId },
      data: { historyVisibleToNewMembers },
    });

    return { historyVisibleToNewMembers };
  }

  /** Owner sets / clears the Free Fire in-game guild ID shown on Guild. */
  async updateFreeFireGuildId(
    currentUserId: string,
    freeFireGuildId: string | null | undefined,
  ) {
    const current = await this.prisma.membership.findFirst({
      where: { userId: currentUserId },
    });
    if (!current) {
      throw new NotFoundException('You are not part of an org yet');
    }
    if (!current.isOwner) {
      throw new ForbiddenException(
        'Only the org owner can set the Free Fire guild ID',
      );
    }
    const next = normalizeFreeFireGuildId(freeFireGuildId);
    await this.prisma.org.update({
      where: { id: current.orgId },
      data: { freeFireGuildId: next },
    });
    return { freeFireGuildId: next };
  }

  /** Owner sets this org's public Social Handles (no global Sacred fallback). */
  async updateSocialHandles(
    currentUserId: string,
    dto: UpdateOrgSocialHandlesDto,
  ) {
    const current = await this.prisma.membership.findFirst({
      where: { userId: currentUserId },
      include: { org: true },
    });
    if (!current) {
      throw new NotFoundException('You are not part of an org yet');
    }
    if (!current.isOwner) {
      throw new ForbiddenException(
        'Only the org owner can update social handles',
      );
    }

    const data: Record<string, string | null> = {};
    for (const key of SOCIAL_HANDLE_KEYS) {
      if (dto[key] === undefined) continue;
      data[key] = blankToNull(dto[key]);
    }

    const org = await this.prisma.org.update({
      where: { id: current.orgId },
      data,
    });
    return orgSocialHandles(org);
  }

  /**
   * Tournament schedule entries that finished with QUALIFIED on the last
   * round (grand-final path) and are not yet linked to an achievement —
   * for one-tap import on the Achievements screen.
   */
  async listAchievementCandidates(currentUserId: string) {
    const current = await this.prisma.membership.findFirst({
      where: { userId: currentUserId },
    });
    if (!current) {
      throw new NotFoundException('You are not part of an org yet');
    }

    const [events, used] = await Promise.all([
      this.prisma.scrimEvent.findMany({
        where: { orgId: current.orgId, type: 'TOURNAMENT' },
        include: { rounds: { orderBy: { roundNumber: 'asc' } } },
        orderBy: { scheduledAt: 'desc' },
      }),
      this.prisma.orgAchievement.findMany({
        where: {
          orgId: current.orgId,
          sourceScrimEventId: { not: null },
        },
        select: { sourceScrimEventId: true },
      }),
    ]);

    const usedIds = new Set(
      used
        .map((a) => a.sourceScrimEventId)
        .filter((id): id is string => !!id),
    );

    return events
      .map((event) => {
        const last = event.rounds[event.rounds.length - 1];
        if (!last || last.result !== 'QUALIFIED') return null;
        if (usedIds.has(event.id)) return null;
        const playedAt = last.scheduledAt;
        return {
          scrimEventId: event.id,
          name: event.title,
          date: playedAt.toISOString().slice(0, 10),
          standing: 'Champion',
          roundNumber: last.roundNumber,
          platform: event.platform,
        };
      })
      .filter((row): row is NonNullable<typeof row> => row != null);
  }

  async createAchievement(
    currentUserId: string,
    dto: CreateAchievementDto,
    pointsTable?: Express.Multer.File,
  ) {
    const current = await this.prisma.membership.findFirst({
      where: { userId: currentUserId },
    });
    if (!current) {
      throw new NotFoundException('You are not part of an org yet');
    }
    if (!current.isOwner) {
      throw new ForbiddenException(
        'Only the org owner can add guild achievements',
      );
    }

    let sourceScrimEventId: string | null = null;
    if (dto.sourceScrimEventId?.trim()) {
      const event = await this.prisma.scrimEvent.findFirst({
        where: {
          id: dto.sourceScrimEventId.trim(),
          orgId: current.orgId,
          type: 'TOURNAMENT',
        },
        include: { rounds: { orderBy: { roundNumber: 'asc' } } },
      });
      if (!event) {
        throw new BadRequestException('Tournament schedule entry not found');
      }
      const last = event.rounds[event.rounds.length - 1];
      if (!last || last.result !== 'QUALIFIED') {
        throw new BadRequestException(
          'Only tournaments that finished Qualified can be imported',
        );
      }
      const already = await this.prisma.orgAchievement.findFirst({
        where: { sourceScrimEventId: event.id },
      });
      if (already) {
        throw new BadRequestException(
          'That tournament is already on the achievements shelf',
        );
      }
      sourceScrimEventId = event.id;
    }

    let pointsTableFileKey: string | null = null;
    if (pointsTable) {
      if (!pointsTable.mimetype.startsWith('image/')) {
        throw new BadRequestException(
          'Points table must be an image (screenshot)',
        );
      }
      const stored = await this.storage.storeUploadedFile(pointsTable);
      pointsTableFileKey = stored.fileKey;
    }
    const playedAt = parseAchievementDate(dto.date);
    try {
      const row = await this.prisma.orgAchievement.create({
        data: {
          orgId: current.orgId,
          name: dto.name.trim(),
          playedAt,
          grandFinalLink: normalizeOptionalUrl(dto.grandFinalLink),
          standing: dto.standing.trim(),
          pointsTableFileKey,
          sourceScrimEventId,
        },
      });
      return this.serializeAchievement(row, currentUserId);
    } catch (err) {
      if (pointsTableFileKey) {
        await this.storage.deleteFile(pointsTableFileKey);
      }
      throw err;
    }
  }

  async deleteAchievement(currentUserId: string, achievementId: string) {
    const current = await this.prisma.membership.findFirst({
      where: { userId: currentUserId },
    });
    if (!current) {
      throw new NotFoundException('You are not part of an org yet');
    }
    if (!current.isOwner) {
      throw new ForbiddenException(
        'Only the org owner can remove guild achievements',
      );
    }
    const row = await this.prisma.orgAchievement.findFirst({
      where: { id: achievementId, orgId: current.orgId },
    });
    if (!row) {
      throw new NotFoundException('Achievement not found');
    }
    await this.prisma.orgAchievement.delete({ where: { id: row.id } });
    if (row.pointsTableFileKey) {
      await this.storage.deleteFile(row.pointsTableFileKey);
    }
    return { deleted: true };
  }

  /** Resolves the caller's org from whichever seat they hold — roster or guild. */
  private async resolveCallerOrgId(userId: string): Promise<string> {
    const [roster, guild] = await Promise.all([
      this.prisma.membership.findFirst({
        where: { userId },
        select: { orgId: true },
      }),
      this.prisma.guildMembership.findFirst({
        where: { userId },
        select: { orgId: true },
      }),
    ]);
    const orgId = roster?.orgId ?? guild?.orgId;
    if (!orgId) throw new NotFoundException('You are not part of an org yet');
    return orgId;
  }

  /** Total times live, minutes streamed, and an average-per-active-day figure. */
  private emptyPlatformStats() {
    return {
      youtube: { totalSessions: 0, totalMinutes: 0 },
      twitch: { totalSessions: 0, totalMinutes: 0 },
      kick: { totalSessions: 0, totalMinutes: 0 },
    };
  }

  private async liveStatsFor(userId: string) {
    const sessions = await this.prisma.liveSession.findMany({
      where: { userId },
      orderBy: { startedAt: 'desc' },
    });
    const ended = sessions.filter((s) => s.durationSec != null);
    const totalSeconds = ended.reduce((sum, s) => sum + (s.durationSec ?? 0), 0);
    // "Per day" means per day they actually went live — dividing by every
    // calendar day since their first stream would make an active creator's
    // average shrink the longer they've been inactive, which tells you
    // nothing about how long their streams actually run.
    const distinctDays = new Set(
      ended.map((s) => s.startedAt.toISOString().slice(0, 10)),
    ).size;
    const totalMinutes = Math.round(totalSeconds / 60);
    // Wall-clock (OR) time is totalMinutes once. Multi-platform streams
    // credit the full duration to each destination separately.
    const perPlatform = this.emptyPlatformStats();
    for (const s of ended) {
      const mins = Math.round((s.durationSec ?? 0) / 60);
      for (const raw of s.platforms ?? []) {
        const id = String(raw).toLowerCase();
        if (id !== 'youtube' && id !== 'twitch' && id !== 'kick') continue;
        perPlatform[id].totalSessions += 1;
        perPlatform[id].totalMinutes += mins;
      }
    }
    return {
      totalSessions: sessions.length,
      totalMinutes,
      avgMinutesPerDay: distinctDays > 0 ? Math.round(totalMinutes / distinctDays) : 0,
      perPlatform,
      history: sessions.map((s) => ({
        id: s.id,
        startedAt: s.startedAt.toISOString(),
        endedAt: s.endedAt?.toISOString() ?? null,
        durationSec: s.durationSec,
        platforms: s.platforms ?? [],
      })),
    };
  }

  /** Content creator roster — visible to anyone in the org, optionally narrowed to one game. */
  async listContentCreators(currentUserId: string, game?: string) {
    const orgId = await this.resolveCallerOrgId(currentUserId);
    const rows = await this.prisma.contentCreator.findMany({
      where: {
        orgId,
        ...(game ? { games: { has: game } } : {}),
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            avatarUrl: true,
            showCreatorBadge: true,
            showProBadge: true,
            showOwnerBadge: true,
            showManagerBadge: true,
            showEditorBadge: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    // Roster seat (= esports Pro). Guild-only creators stay onRoster: false.
    const userIds = rows.map((r) => r.userId);
    const [roster, staff] = await Promise.all([
      this.prisma.membership.findMany({
        where: { orgId, userId: { in: userIds } },
        select: { userId: true, isOwner: true },
      }),
      this.prisma.orgStaff.findMany({
        where: { orgId, userId: { in: userIds } },
        select: { userId: true, role: true },
      }),
    ]);
    const rosterByUser = new Map(roster.map((r) => [r.userId, r]));
    const staffByUser = new Map(staff.map((s) => [s.userId, s.role]));
    return Promise.all(
      rows.map(async (row) => {
        const { history: _history, ...stats } = await this.liveStatsFor(row.userId);
        const seat = rosterByUser.get(row.userId);
        return {
          id: row.id,
          userId: row.userId,
          name: row.user.name,
          avatarUrl: row.user.avatarUrl,
          games: row.games,
          addedAt: row.createdAt.toISOString(),
          onRoster: !!seat,
          isOwner: !!seat?.isOwner,
          showCreatorBadge: row.user.showCreatorBadge,
          showProBadge: row.user.showProBadge,
          showOwnerBadge: row.user.showOwnerBadge,
          showManagerBadge: row.user.showManagerBadge,
          showEditorBadge: row.user.showEditorBadge,
          staffRole: staffByUser.get(row.userId) ?? null,
          stats,
        };
      }),
    );
  }

  /** One content creator's full profile — stats and the complete live-session history. */
  async getContentCreatorProfile(currentUserId: string, targetUserId: string) {
    const orgId = await this.resolveCallerOrgId(currentUserId);
    const row = await this.prisma.contentCreator.findUnique({
      where: { orgId_userId: { orgId, userId: targetUserId } },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            avatarUrl: true,
            showCreatorBadge: true,
            showProBadge: true,
            showOwnerBadge: true,
            showManagerBadge: true,
            showEditorBadge: true,
          },
        },
      },
    });
    if (!row) throw new NotFoundException('Not a content creator here');
    const [{ history, ...stats }, rosterSeat, staffSeat] = await Promise.all([
      this.liveStatsFor(targetUserId),
      this.prisma.membership.findFirst({
        where: { orgId, userId: targetUserId },
        select: { userId: true, isOwner: true },
      }),
      this.prisma.orgStaff.findUnique({
        where: { orgId_userId: { orgId, userId: targetUserId } },
        select: { role: true },
      }),
    ]);
    return {
      userId: row.userId,
      name: row.user.name,
      avatarUrl: row.user.avatarUrl,
      games: row.games,
      addedAt: row.createdAt.toISOString(),
      onRoster: !!rosterSeat,
      isOwner: !!rosterSeat?.isOwner,
      showCreatorBadge: row.user.showCreatorBadge,
      showProBadge: row.user.showProBadge,
      showOwnerBadge: row.user.showOwnerBadge,
      showManagerBadge: row.user.showManagerBadge,
      showEditorBadge: row.user.showEditorBadge,
      staffRole: staffSeat?.role ?? null,
      stats,
      history,
    };
  }

  /** Owner-only: add (or update the game tags on) a content creator. */
  async addContentCreator(
    currentUserId: string,
    targetUserId: string,
    games: string[] = [],
  ) {
    const current = await this.prisma.membership.findFirst({
      where: { userId: currentUserId },
    });
    if (!current) throw new NotFoundException('You are not part of an org yet');
    if (!current.isOwner) {
      throw new ForbiddenException('Only the org owner can add content creators');
    }
    const [targetRoster, targetGuild] = await Promise.all([
      this.prisma.membership.findFirst({
        where: { userId: targetUserId, orgId: current.orgId },
      }),
      this.prisma.guildMembership.findFirst({
        where: { userId: targetUserId, orgId: current.orgId },
      }),
    ]);
    if (!targetRoster && !targetGuild) {
      throw new BadRequestException('That person is not part of your org');
    }
    const cleanGames = [...new Set(games.map((g) => g.trim()).filter(Boolean))];
    const row = await this.prisma.contentCreator.upsert({
      where: { orgId_userId: { orgId: current.orgId, userId: targetUserId } },
      create: {
        orgId: current.orgId,
        userId: targetUserId,
        games: cleanGames,
        addedById: currentUserId,
      },
      update: { games: cleanGames },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            avatarUrl: true,
            showCreatorBadge: true,
            showProBadge: true,
            showOwnerBadge: true,
            showManagerBadge: true,
            showEditorBadge: true,
          },
        },
      },
    });
    this.realtime.publish(current.orgId, 'members.changed');
    // Always return stats so the list can append without crashing on undefined.
    const [{ history: _history, ...stats }, staffSeat] = await Promise.all([
      this.liveStatsFor(targetUserId),
      this.prisma.orgStaff.findUnique({
        where: { orgId_userId: { orgId: current.orgId, userId: targetUserId } },
        select: { role: true },
      }),
    ]);
    return {
      id: row.id,
      userId: row.userId,
      name: row.user.name,
      avatarUrl: row.user.avatarUrl,
      games: row.games,
      addedAt: row.createdAt.toISOString(),
      onRoster: !!targetRoster,
      isOwner: !!targetRoster?.isOwner,
      showCreatorBadge: row.user.showCreatorBadge,
      showProBadge: row.user.showProBadge,
      showOwnerBadge: row.user.showOwnerBadge,
      showManagerBadge: row.user.showManagerBadge,
      showEditorBadge: row.user.showEditorBadge,
      staffRole: staffSeat?.role ?? null,
      stats,
    };
  }

  /** Owner-only: remove a content creator. */
  async removeContentCreator(currentUserId: string, targetUserId: string) {
    const current = await this.prisma.membership.findFirst({
      where: { userId: currentUserId },
    });
    if (!current) throw new NotFoundException('You are not part of an org yet');
    if (!current.isOwner) {
      throw new ForbiddenException('Only the org owner can remove content creators');
    }
    const row = await this.prisma.contentCreator.findUnique({
      where: { orgId_userId: { orgId: current.orgId, userId: targetUserId } },
    });
    if (!row) throw new NotFoundException('Content creator not found');
    await this.prisma.contentCreator.delete({ where: { id: row.id } });
    this.realtime.publish(current.orgId, 'members.changed');
    return { removed: true };
  }

  /** Everyone in the org can see who the owner assigned as manager or editor. */
  async listStaff(currentUserId: string) {
    const orgId = await this.resolveCallerOrgId(currentUserId);
    const rows = await this.prisma.orgStaff.findMany({
      where: { orgId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            avatarUrl: true,
            showManagerBadge: true,
            showEditorBadge: true,
          },
        },
      },
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      name: row.user.name,
      avatarUrl: row.user.avatarUrl,
      role: row.role,
      showManagerBadge: row.user.showManagerBadge,
      showEditorBadge: row.user.showEditorBadge,
      addedAt: row.createdAt.toISOString(),
    }));
  }

  /** Owner-only. Assigns or changes that person's staff role. */
  async assignStaff(
    currentUserId: string,
    targetUserId: string,
    role: 'MANAGER' | 'EDITOR',
  ) {
    const current = await this.prisma.membership.findFirst({
      where: { userId: currentUserId },
    });
    if (!current) throw new NotFoundException('You are not part of an org yet');
    if (!current.isOwner) {
      throw new ForbiddenException('Only the org owner can assign staff roles');
    }
    const [targetRoster, targetGuild] = await Promise.all([
      this.prisma.membership.findFirst({
        where: { userId: targetUserId, orgId: current.orgId },
      }),
      this.prisma.guildMembership.findFirst({
        where: { userId: targetUserId, orgId: current.orgId },
      }),
    ]);
    if (!targetRoster && !targetGuild) {
      throw new BadRequestException('That person is not part of your org');
    }
    const row = await this.prisma.orgStaff.upsert({
      where: { orgId_userId: { orgId: current.orgId, userId: targetUserId } },
      create: {
        orgId: current.orgId,
        userId: targetUserId,
        role,
        addedById: currentUserId,
      },
      update: { role },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            avatarUrl: true,
            showManagerBadge: true,
            showEditorBadge: true,
          },
        },
      },
    });
    this.realtime.publish(current.orgId, 'members.changed');
    return {
      id: row.id,
      userId: row.userId,
      name: row.user.name,
      avatarUrl: row.user.avatarUrl,
      role: row.role,
      showManagerBadge: row.user.showManagerBadge,
      showEditorBadge: row.user.showEditorBadge,
      addedAt: row.createdAt.toISOString(),
    };
  }

  /** Owner-only. */
  async removeStaff(currentUserId: string, targetUserId: string) {
    const current = await this.prisma.membership.findFirst({
      where: { userId: currentUserId },
    });
    if (!current) throw new NotFoundException('You are not part of an org yet');
    if (!current.isOwner) {
      throw new ForbiddenException('Only the org owner can remove staff roles');
    }
    const row = await this.prisma.orgStaff.findUnique({
      where: { orgId_userId: { orgId: current.orgId, userId: targetUserId } },
    });
    if (!row) throw new NotFoundException('Staff role not found');
    await this.prisma.orgStaff.delete({ where: { id: row.id } });
    this.realtime.publish(current.orgId, 'members.changed');
    return { removed: true };
  }

  private async serializeAchievement(
    row: {
      id: string;
      name: string;
      playedAt: Date;
      grandFinalLink: string | null;
      standing: string;
      pointsTableFileKey: string | null;
    },
    viewerId: string,
  ) {
    return {
      id: row.id,
      name: row.name,
      date: row.playedAt.toISOString().slice(0, 10),
      grandFinalLink: row.grandFinalLink,
      standing: row.standing,
      pointsTableUrl: await this.resolveAchievementImageUrl(
        row.pointsTableFileKey,
        viewerId,
      ),
    };
  }

  private async resolveAchievementImageUrl(
    fileKey: string | null | undefined,
    viewerId: string,
  ): Promise<string | null> {
    if (!fileKey) return null;
    const token = await this.jwtService.signAsync(
      { sub: viewerId, fileKey, purpose: 'media-file' },
      { expiresIn: '7d' },
    );
    return `/media/files/${encodeURIComponent(fileKey)}?token=${token}`;
  }

  async changeMemberRole(currentUserId: string, dto: UpdateMemberRoleDto) {
    const current = await this.prisma.membership.findFirst({
      where: { userId: currentUserId },
    });
    if (!current) {
      throw new NotFoundException('You are not part of an org yet');
    }
    if (!current.isOwner) {
      throw new ForbiddenException(
        'Only the org owner can change member roles',
      );
    }

    const target = await this.prisma.membership.findFirst({
      where: { userId: dto.targetUserId, orgId: current.orgId },
    });
    if (!target) {
      throw new NotFoundException('That user is not a member of your org');
    }
    if (target.role === dto.role) {
      return { userId: target.userId, role: target.role };
    }

    await this.prisma.$transaction(async (tx) => {
      await this.lockOrgRoster(tx, current.orgId);
      const cap = ROLE_CAPS[dto.role];
      if (cap !== undefined) {
        const currentCount = await tx.membership.count({
          where: {
            orgId: current.orgId,
            game: target.game,
            role: dto.role,
            // Don't count the target against the new role's cap — they're
            // leaving their old seat.
            userId: { not: target.userId },
          },
        });
        if (currentCount >= cap) {
          throw new ConflictException(
            `This org already has the maximum of ${cap} ${dto.role.toLowerCase()}(s)`,
          );
        }
      }

      await tx.membership.update({
        where: { id: target.id },
        data: { role: dto.role },
      });
    });

    this.notifyMembersChanged(current.orgId);
    return {
      userId: target.userId,
      role: dto.role,
    };
  }

  /**
   * Owner-only — moving someone to a different game. Members never choose
   * this themselves (set once at join time); only the org owner can move a
   * seat afterward, and it re-pins both the roster and guild seat together
   * so the two never drift onto different games for the same person.
   */
  async changeMemberGame(currentUserId: string, dto: UpdateMemberGameDto) {
    const current = await this.prisma.membership.findFirst({
      where: { userId: currentUserId },
    });
    if (!current) {
      throw new NotFoundException('You are not part of an org yet');
    }
    if (!current.isOwner) {
      throw new ForbiddenException(
        'Only the org owner can change a member’s game',
      );
    }

    const [target, targetGuild] = await Promise.all([
      this.prisma.membership.findFirst({
        where: { userId: dto.targetUserId, orgId: current.orgId },
      }),
      this.prisma.guildMembership.findFirst({
        where: { userId: dto.targetUserId, orgId: current.orgId },
      }),
    ]);
    if (!target && !targetGuild) {
      throw new NotFoundException('That user is not a member of your org');
    }
    if (target?.isOwner) {
      throw new ForbiddenException(
        'Transfer ownership before moving the owner to another game',
      );
    }
    if (
      (target?.game ?? targetGuild?.game) === dto.game &&
      (!target || !targetGuild || target.game === targetGuild.game)
    ) {
      return { userId: dto.targetUserId, game: dto.game };
    }

    await this.prisma.$transaction(async (tx) => {
      await this.lockOrgRoster(tx, current.orgId);
      if (target && target.role) {
        const cap = ROLE_CAPS[target.role];
        if (cap !== undefined) {
          const currentCount = await tx.membership.count({
            where: {
              orgId: current.orgId,
              game: dto.game,
              role: target.role,
              userId: { not: target.userId },
            },
          });
          if (currentCount >= cap) {
            throw new ConflictException(
              `That game's roster already has the maximum of ${cap} ${target.role.toLowerCase()}(s)`,
            );
          }
        }
      }

      if (target) {
        await tx.membership.update({
          where: { id: target.id },
          data: { game: dto.game },
        });
      }
      if (targetGuild) {
        await tx.guildMembership.update({
          where: { id: targetGuild.id },
          data: { game: dto.game },
        });
      }
      // Keep the locked personal primary in sync with the roster seat the
      // owner just moved — members cannot flip this themselves.
      await tx.user.update({
        where: { id: dto.targetUserId },
        data: { primaryGame: dto.game },
      });
    });

    this.notifyMembersChanged(current.orgId);
    this.notifyMembershipChanged(dto.targetUserId, current.orgId);
    return { userId: dto.targetUserId, game: dto.game };
  }

  async transferOwnership(currentUserId: string, dto: TransferOwnershipDto) {
    const current = await this.prisma.membership.findFirst({
      where: { userId: currentUserId },
    });
    if (!current) {
      throw new NotFoundException('You are not part of an org yet');
    }
    if (!current.isOwner) {
      throw new ForbiddenException(
        'Only the current owner can transfer ownership',
      );
    }
    if (current.userId === dto.targetUserId) {
      throw new BadRequestException('You already own this org');
    }

    const target = await this.prisma.membership.findFirst({
      where: { userId: dto.targetUserId, orgId: current.orgId },
    });
    if (!target) {
      throw new NotFoundException('That user is not a member of your org');
    }

    await this.prisma.$transaction([
      this.prisma.membership.update({
        where: { id: current.id },
        data: { isOwner: false },
      }),
      this.prisma.membership.update({
        where: { id: target.id },
        data: { isOwner: true },
      }),
    ]);
    this.notifyMembersChanged(current.orgId);
  }

  async removeMember(currentUserId: string, dto: RemoveMemberDto) {
    const current = await this.prisma.membership.findFirst({
      where: { userId: currentUserId },
    });
    if (!current) {
      throw new NotFoundException('You are not part of an org yet');
    }
    // Owner-only — a coach can promote/demote functional roles but cannot
    // remove a member from the org.
    if (!current.isOwner) {
      throw new ForbiddenException('Only the org owner can remove members');
    }
    if (current.userId === dto.targetUserId) {
      throw new BadRequestException(
        'You cannot remove yourself — transfer ownership first',
      );
    }

    const target = await this.prisma.membership.findFirst({
      where: { userId: dto.targetUserId, orgId: current.orgId },
    });
    if (!target) {
      throw new NotFoundException('That user is not a member of your org');
    }
    if (target.isOwner) {
      throw new ForbiddenException('The org owner cannot be removed');
    }

    // No soft-delete concept anywhere in this schema — a hard delete here
    // stays consistent with that. Chat/scrim/stat history referencing this
    // user stays intact (those rows key off User.id, not Membership).
    await this.prisma.membership.delete({ where: { id: target.id } });
    this.notifyMembersChanged(current.orgId);
    this.notifyMembershipChanged(dto.targetUserId, current.orgId);
  }

  /**
   * Discoverable guilds for someone who is not in one yet — searchable by name,
   * with basic counts so Join can show a list instead of only a code box.
   */
  async browseGuilds(userId: string, q?: string) {
    const [guild, roster] = await Promise.all([
      this.prisma.guildMembership.findFirst({ where: { userId } }),
      this.prisma.membership.findFirst({ where: { userId } }),
    ]);
    if (guild || roster) {
      throw new ConflictException(
        'Leave your current guild before browsing others',
      );
    }

    const query = q?.trim();
    const orgs = await this.prisma.org.findMany({
      where: query
        ? { name: { contains: query, mode: 'insensitive' } }
        : undefined,
      select: {
        id: true,
        name: true,
        createdAt: true,
        _count: {
          select: { guildMemberships: true, memberships: true },
        },
        // The guild chat's group photo doubles as the org's logo — set at
        // create time (or later from Guild Chat settings).
        chatChannelMetas: {
          where: { channelKey: GUILD_CHANNEL_KEY },
          select: { avatarUrl: true, avatarFileKey: true },
          take: 1,
        },
      },
      orderBy: [{ guildMemberships: { _count: 'desc' } }, { name: 'asc' }],
      take: 50,
    });

    // Which of these the user has already asked to join, so the list can show
    // "Requested" instead of offering the button again.
    const requests = await this.prisma.guildJoinRequest.findMany({
      where: { userId, orgId: { in: orgs.map((o) => o.id) } },
      select: { orgId: true, status: true },
    });
    const statusByOrg = new Map(requests.map((r) => [r.orgId, r.status]));

    return {
      guilds: orgs.map((o) => {
        const meta = o.chatChannelMetas[0];
        return {
          id: o.id,
          name: o.name,
          logoUrl: meta?.avatarFileKey ? `/orgs/guild/logo/${o.id}` : null,
          memberCount: o._count.guildMemberships,
          rosterCount: o._count.memberships,
          createdAt: o.createdAt.toISOString(),
          requestStatus: statusByOrg.get(o.id) ?? null,
        };
      }),
    };
  }

  /** Guild chat photo used as the org logo on the browse list. */
  async guildLogoFileKey(orgId: string): Promise<string | null> {
    const meta = await this.prisma.chatChannelMeta.findFirst({
      where: { orgId, channelKey: GUILD_CHANNEL_KEY },
      select: { avatarFileKey: true },
    });
    return meta?.avatarFileKey ?? null;
  }

  /**
   * Leave the current guild. Also drops the esports roster seat for that org.
   * Org owners must transfer ownership first.
   */
  async leaveGuild(userId: string) {
    const guild = await this.prisma.guildMembership.findFirst({
      where: { userId },
      include: { org: { select: { id: true, name: true } } },
    });
    if (!guild) {
      throw new NotFoundException('You are not part of a guild');
    }

    const roster = await this.prisma.membership.findFirst({
      where: { userId, orgId: guild.orgId },
    });
    if (roster?.isOwner) {
      throw new ForbiddenException(
        'Transfer ownership before leaving — you own this org’s roster',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      if (roster) {
        await tx.membership.delete({ where: { id: roster.id } });
      }
      await tx.guildMembership.delete({ where: { id: guild.id } });
    });
    this.notifyMembersChanged(guild.orgId);
    return { left: true, orgId: guild.org.id, name: guild.org.name };
  }

  // ── Guild join requests ────────────────────────────────────────────────
  // Browsing the public list and tapping "Join" used to drop the person
  // straight into the guild. Now it asks: the owner (and guild leadership)
  // decide. Having the org code or a personal invite link still joins
  // directly — the code IS the owner's permission.

  /** Everyone who should see this org's join-request inbox. */
  private async assertCanDecideJoinRequests(userId: string, orgId: string) {
    const [roster, guild] = await Promise.all([
      this.prisma.membership.findFirst({
        where: { userId, orgId },
        select: { isOwner: true, role: true },
      }),
      this.prisma.guildMembership.findFirst({
        where: { userId, orgId },
        select: { role: true },
      }),
    ]);
    const allowed =
      roster?.isOwner ||
      roster?.role === MembershipRole.COACH ||
      guild?.role === GuildRole.LEADER ||
      guild?.role === GuildRole.ACTIVE_LEADER;
    if (!allowed) {
      throw new ForbiddenException(
        'Only the owner or guild leadership can review join requests',
      );
    }
  }

  private async notifyJoinRequestReceived(
    orgId: string,
    orgName: string,
    requesterName: string,
  ) {
    const [owners, leaders] = await Promise.all([
      this.prisma.membership.findMany({
        where: {
          orgId,
          OR: [{ isOwner: true }, { role: MembershipRole.COACH }],
        },
        select: { user: { select: { id: true, expoPushToken: true } } },
      }),
      this.prisma.guildMembership.findMany({
        where: {
          orgId,
          role: { in: [GuildRole.LEADER, GuildRole.ACTIVE_LEADER] },
        },
        select: { user: { select: { id: true, expoPushToken: true } } },
      }),
    ]);
    const byId = new Map(
      [...owners, ...leaders].map((m) => [m.user.id, m.user.expoPushToken]),
    );

    const messages: PushMessage[] = [];
    for (const [id, token] of byId) {
      for (const to of this.pushNotifications.tokensFor(token)) {
        messages.push({
          to,
          title: 'New guild join request',
          body: `${requesterName} wants to join ${orgName}.`,
          data: { type: 'guild_join_request', orgId },
          // Several requests shouldn't stack up a tray full of near-identical
          // lines — one entry that keeps updating.
          collapseId: `guild-join-request:${orgId}:${id}`,
          channelId: 'default',
          priority: 'high',
        });
      }
    }
    await this.pushNotifications.send(messages);
  }

  private async notifyJoinRequestDecided(
    userId: string,
    orgName: string,
    accepted: boolean,
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { expoPushToken: true },
    });
    const messages: PushMessage[] = this.pushNotifications
      .tokensFor(user?.expoPushToken)
      .map((to) => ({
        to,
        title: accepted ? `You're in — ${orgName}` : `${orgName} declined`,
        body: accepted
          ? 'Your guild join request was accepted. Tap to open the app.'
          : 'Your guild join request was not accepted. You can try another guild.',
        data: { type: 'guild_join_decision', accepted },
        collapseId: `guild-join-decision:${userId}`,
        channelId: 'default',
        priority: 'high',
      }));
    await this.pushNotifications.send(messages);
  }

  /**
   * Creates (or reopens) one pending GuildJoinRequest row and notifies the
   * org. Shared by the browse-list ask (requestGuildJoin) and a code/invite
   * link (joinGuild) — the only difference between them is whether a
   * referrer gets attributed.
   */
  private async upsertGuildJoinRequest(
    userId: string,
    org: { id: string; name: string },
    game: string,
    invitedByUserId: string | undefined,
    user: { name: string; inGameName: string | null },
  ) {
    const existing = await this.prisma.guildJoinRequest.findUnique({
      where: { userId_orgId: { userId, orgId: org.id } },
      select: { id: true, status: true },
    });
    if (existing?.status === GuildJoinRequestStatus.PENDING) {
      // Re-tapping is not an error — just report where it stands.
      return { status: existing.status, orgId: org.id, orgName: org.name };
    }

    // A previous rejection is reopened rather than stacking a second row, so
    // the inbox never shows the same person twice.
    await this.prisma.guildJoinRequest.upsert({
      where: { userId_orgId: { userId, orgId: org.id } },
      create: {
        userId,
        orgId: org.id,
        status: GuildJoinRequestStatus.PENDING,
        game,
        invitedByUserId,
      },
      update: {
        status: GuildJoinRequestStatus.PENDING,
        decidedAt: null,
        decidedById: null,
        game,
        invitedByUserId,
      },
    });
    this.realtime.publish(org.id, 'members.changed');
    await this.notifyJoinRequestReceived(
      org.id,
      org.name,
      user.inGameName ?? user.name,
    );
    return {
      status: GuildJoinRequestStatus.PENDING,
      orgId: org.id,
      orgName: org.name,
    };
  }

  /** Ask an org's leadership to let you into their guild. */
  async requestGuildJoin(userId: string, orgId: string, game = 'FREE_FIRE') {
    const [guild, roster, org, user] = await Promise.all([
      this.prisma.guildMembership.findFirst({ where: { userId } }),
      this.prisma.membership.findFirst({ where: { userId } }),
      this.prisma.org.findUnique({
        where: { id: orgId },
        select: { id: true, name: true },
      }),
      this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { name: true, inGameName: true },
      }),
    ]);
    if (!org) throw new NotFoundException('No guild found');
    if (guild || roster) {
      throw new ConflictException(
        'Leave your current guild before requesting another',
      );
    }
    return this.upsertGuildJoinRequest(userId, org, game, undefined, user);
  }

  /** The requester's own view — drives the browse list's "Requested" chips. */
  async myGuildJoinRequests(userId: string) {
    const rows = await this.prisma.guildJoinRequest.findMany({
      where: { userId },
      select: {
        id: true,
        status: true,
        createdAt: true,
        org: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return {
      requests: rows.map((r) => ({
        id: r.id,
        orgId: r.org.id,
        orgName: r.org.name,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  /** Withdraw your own pending request. */
  async cancelGuildJoinRequest(userId: string, requestId: string) {
    const request = await this.prisma.guildJoinRequest.findUnique({
      where: { id: requestId },
      select: { id: true, userId: true, orgId: true, status: true },
    });
    if (!request || request.userId !== userId) {
      throw new NotFoundException('Request not found');
    }
    if (request.status !== GuildJoinRequestStatus.PENDING) {
      throw new BadRequestException('That request is no longer pending');
    }
    await this.prisma.guildJoinRequest.delete({ where: { id: requestId } });
    this.realtime.publish(request.orgId, 'members.changed');
    return { cancelled: true };
  }

  /** Pending requests for the caller's own org. */
  async listGuildJoinRequests(userId: string) {
    const guild = await this.prisma.guildMembership.findFirst({
      where: { userId },
      select: { orgId: true },
    });
    const roster = await this.prisma.membership.findFirst({
      where: { userId },
      select: { orgId: true },
    });
    const orgId = guild?.orgId ?? roster?.orgId;
    if (!orgId) throw new NotFoundException('You are not part of a guild yet');
    await this.assertCanDecideJoinRequests(userId, orgId);

    const rows = await this.prisma.guildJoinRequest.findMany({
      where: { orgId, status: GuildJoinRequestStatus.PENDING },
      select: {
        id: true,
        createdAt: true,
        user: {
          select: { id: true, name: true, inGameName: true, avatarUrl: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    return {
      requests: rows.map((r) => ({
        id: r.id,
        userId: r.user.id,
        name: r.user.name,
        inGameName: r.user.inGameName,
        avatarUrl: r.user.avatarUrl,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  /** Accept or reject one request. Accepting creates the guild seat. */
  async decideGuildJoinRequest(
    userId: string,
    requestId: string,
    accept: boolean,
  ) {
    const request = await this.prisma.guildJoinRequest.findUnique({
      where: { id: requestId },
      select: {
        id: true,
        userId: true,
        orgId: true,
        status: true,
        game: true,
        invitedByUserId: true,
        org: { select: { name: true } },
      },
    });
    if (!request) throw new NotFoundException('Request not found');
    await this.assertCanDecideJoinRequests(userId, request.orgId);
    if (request.status !== GuildJoinRequestStatus.PENDING) {
      throw new BadRequestException('That request was already decided');
    }

    if (!accept) {
      await this.prisma.guildJoinRequest.update({
        where: { id: requestId },
        data: {
          status: GuildJoinRequestStatus.REJECTED,
          decidedAt: new Date(),
          decidedById: userId,
        },
      });
      this.realtime.publish(request.orgId, 'members.changed');
      this.notifyMembershipChanged(request.userId, request.orgId);
      await this.notifyJoinRequestDecided(
        request.userId,
        request.org.name,
        false,
      );
      return { status: GuildJoinRequestStatus.REJECTED };
    }

    // They may have been accepted into another guild between the request
    // and this tap.
    const alreadySeated = await this.prisma.guildMembership.findFirst({
      where: { userId: request.userId },
      select: { orgId: true },
    });
    if (alreadySeated) {
      await this.prisma.guildJoinRequest.update({
        where: { id: requestId },
        data: {
          status:
            alreadySeated.orgId === request.orgId
              ? GuildJoinRequestStatus.ACCEPTED
              : GuildJoinRequestStatus.SUPERSEDED,
          decidedAt: new Date(),
          decidedById: userId,
        },
      });
      this.realtime.publish(request.orgId, 'members.changed');
      throw new ConflictException(
        alreadySeated.orgId === request.orgId
          ? 'They are already in your guild'
          : 'They already joined another guild',
      );
    }

    // Seat + decision + withdrawal of their other asks in one transaction, so
    // a half-applied accept can never leave them seated with live requests
    // still sitting in other owners' inboxes.
    await this.prisma.$transaction([
      this.prisma.guildMembership.create({
        data: {
          userId: request.userId,
          orgId: request.orgId,
          role: GuildRole.MEMBER,
          game: request.game,
          invitedByUserId: request.invitedByUserId,
        },
      }),
      this.prisma.guildJoinRequest.update({
        where: { id: requestId },
        data: {
          status: GuildJoinRequestStatus.ACCEPTED,
          decidedAt: new Date(),
          decidedById: userId,
        },
      }),
      this.prisma.guildJoinRequest.updateMany({
        where: {
          userId: request.userId,
          status: GuildJoinRequestStatus.PENDING,
          orgId: { not: request.orgId },
        },
        data: {
          status: GuildJoinRequestStatus.SUPERSEDED,
          decidedAt: new Date(),
        },
      }),
    ]);

    this.notifyMembersChanged(request.orgId);
    this.notifyMembershipChanged(request.userId, request.orgId);
    await this.cancelPendingOrgCreation(request.userId);
    await this.notifyJoinRequestDecided(request.userId, request.org.name, true);
    return { status: GuildJoinRequestStatus.ACCEPTED, orgId: request.orgId };
  }

  /**
   * Guild code / invite-link "find". A code or invite link only locates the
   * right org directly — it is no longer itself the owner's permission to
   * seat someone. It submits the same pending GuildJoinRequest a browse-list
   * ask does, which the owner still has to accept (see
   * decideGuildJoinRequest). The esports roster is untouched either way,
   * until an owner or coach adds this person. Optional invitedByUserId
   * attributes the eventual seat to a referrer once accepted.
   */
  async joinGuild(userId: string, dto: JoinOrgDto) {
    if (!dto.orgCode && !dto.referralToken) {
      // An orgId alone is just "I saw you in the public list" — that already
      // goes through requestGuildJoin, same as this does.
      throw new BadRequestException(
        dto.orgId
          ? 'Joining from the guild list needs the owner’s approval — send a request, or use the guild code / invite link.'
          : 'Provide an orgCode or referralToken',
      );
    }

    const referralToken = normalizeReferralToken(dto.referralToken);
    const org = await this.prisma.org.findFirst({
      where: dto.orgCode
        ? { orgCode: dto.orgCode.toUpperCase() }
        : { referralToken },
    });
    if (!org) {
      throw new NotFoundException('No org found for that code or link');
    }

    const [guild, roster] = await Promise.all([
      this.prisma.guildMembership.findFirst({ where: { userId } }),
      this.prisma.membership.findFirst({ where: { userId } }),
    ]);

    if (guild && guild.orgId !== org.id) {
      throw new ConflictException('You already belong to a guild');
    }
    if (roster && roster.orgId !== org.id) {
      throw new ConflictException('You already belong to another org roster');
    }
    if (guild) {
      return {
        status: 'ALREADY_MEMBER' as const,
        id: org.id,
        name: org.name,
        role: guild.role,
      };
    }

    const invitedByUserId = await this.resolveInviter(
      org.id,
      dto.invitedByUserId || extractInviteRef(dto.referralToken),
      userId,
    );

    // An existing roster seat (same org, confirmed above) pins the game —
    // the eventual guild seat must match it, never a separately chosen
    // dto.game, or the two seats end up on different games for one person.
    // Otherwise the locked profile primaryGame wins over the client picker.
    const profile = roster
      ? null
      : await this.prisma.user.findUnique({
          where: { id: userId },
          select: { primaryGame: true },
        });
    const game = roster
      ? roster.game
      : (profile?.primaryGame ?? dto.game ?? 'FREE_FIRE');

    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { name: true, inGameName: true },
    });
    await this.upsertGuildJoinRequest(userId, org, game, invitedByUserId, user);
    return { status: 'PENDING' as const, id: org.id, name: org.name };
  }

  /** Inviter must already belong to this org (guild and/or roster). */
  private async resolveInviter(
    orgId: string,
    candidateId: string | undefined,
    joiningUserId: string,
  ): Promise<string | undefined> {
    if (!candidateId || candidateId === joiningUserId) return undefined;
    const [guildSeat, rosterSeat] = await Promise.all([
      this.prisma.guildMembership.findFirst({
        where: { userId: candidateId, orgId },
        select: { userId: true },
      }),
      this.prisma.membership.findFirst({
        where: { userId: candidateId, orgId },
        select: { userId: true },
      }),
    ]);
    return guildSeat || rosterSeat ? candidateId : undefined;
  }

  async getMyGuild(userId: string) {
    const roster = await this.prisma.membership.findFirst({
      where: { userId },
    });
    let guild = await this.prisma.guildMembership.findFirst({
      where: { userId },
      include: { org: true },
    });

    if (!guild && roster) {
      guild = await this.prisma.guildMembership.create({
        data: {
          userId,
          orgId: roster.orgId,
          role: roster.isOwner ? GuildRole.LEADER : GuildRole.MEMBER,
          game: roster.game,
        },
        include: { org: true },
      });
    }
    if (!guild) {
      throw new NotFoundException('You are not part of a guild yet');
    }
    if (roster && roster.orgId !== guild.orgId) {
      throw new ConflictException(
        'Your guild and roster are in different orgs',
      );
    }

    const orgId = guild.orgId;
    // The owner coordinates across every game under their org and sees
    // everyone; everyone else only sees their own game's members.
    const viewerGame = roster?.game ?? guild.game;
    const gameScope = roster?.isOwner ? {} : { game: viewerGame };
    const [rosterMembers, guildMembers, achievements] = await Promise.all([
      this.prisma.membership.findMany({
        where: { orgId, ...gameScope },
        include: {
          user: {
            select: { id: true, name: true, email: true, inGameName: true },
          },
        },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.guildMembership.findMany({
        where: { orgId, ...gameScope },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              avatarUrl: true,
              inGameName: true,
            },
          },
        },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.orgAchievement.findMany({
        where: { orgId },
        orderBy: [{ playedAt: 'desc' }, { createdAt: 'desc' }],
      }),
    ]);

    const rosterByUser = new Map(rosterMembers.map((m) => [m.userId, m]));
    // Add/remove roster seats from Guild is owner-only (same as roster invites).
    const canManage = !!roster && roster.isOwner;
    const leadership =
      guild.role === GuildRole.LEADER ||
      guild.role === GuildRole.ELDER ||
      guild.role === GuildRole.ACTIVE_LEADER;

    // Code is for managers/leadership; every guild member gets a personal
    // referral link (`?ref=`) so invite totals can be attributed.
    const canShareCode = canManage || leadership;
    const myInviteCount = await this.prisma.guildMembership.count({
      where: { orgId, invitedByUserId: userId },
    });

    return {
      id: guild.org.id,
      name: guild.org.name,
      orgCode: canShareCode ? guild.org.orgCode : null,
      freeFireGuildId: guild.org.freeFireGuildId ?? null,
      socialHandles: orgSocialHandles(guild.org),
      isOwner: !!roster?.isOwner,
      referralLink: referralLinkFor(guild.org.referralToken, {
        invitedByUserId: userId,
      }),
      myInviteCount,
      myGuildRole: guild.role,
      game: viewerGame,
      onRoster: !!roster,
      canManageRoster: canManage,
      achievements: await Promise.all(
        achievements.map((a) => this.serializeAchievement(a, userId)),
      ),
      roster: rosterMembers.map((m) => ({
        userId: m.user.id,
        name: m.user.name,
        email: m.user.email,
        inGameName: m.user.inGameName,
        role: m.role,
        isOwner: m.isOwner,
      })),
      members: guildMembers.map((m) => {
        const seat = rosterByUser.get(m.userId);
        return {
          userId: m.user.id,
          name: m.user.name,
          email: m.user.email,
          avatarUrl: m.user.avatarUrl,
          inGameName: m.user.inGameName,
          guildRole: m.role,
          onRoster: !!seat,
          rosterRole: seat?.role ?? null,
          isOwner: seat?.isOwner ?? false,
        };
      }),
    };
  }

  async addGuildMemberToRoster(currentUserId: string, dto: AddRosterMemberDto) {
    const actor = await this.assertRosterManager(currentUserId);
    const guildSeat = await this.prisma.guildMembership.findFirst({
      where: { userId: dto.targetUserId, orgId: actor.orgId },
    });
    if (!guildSeat) {
      throw new NotFoundException('That person is not in your guild');
    }

    const existing = await this.prisma.membership.findFirst({
      where: { userId: dto.targetUserId, orgId: actor.orgId },
    });
    if (existing) {
      throw new ConflictException('That person is already on the roster');
    }

    const otherOrg = await this.prisma.membership.findFirst({
      where: { userId: dto.targetUserId, orgId: { not: actor.orgId } },
    });
    if (otherOrg) {
      throw new ConflictException('That person is already on another roster');
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await this.lockOrgRoster(tx, actor.orgId);
        const cap = ROLE_CAPS[dto.role];
        if (cap !== undefined) {
          const currentCount = await tx.membership.count({
            where: {
              orgId: actor.orgId,
              game: guildSeat.game,
              role: dto.role,
            },
          });
          if (currentCount >= cap) {
            throw new ConflictException(
              `This roster already has the maximum of ${cap} ${dto.role.toLowerCase()}(s)`,
            );
          }
        }

        await tx.membership.create({
          data: {
            userId: dto.targetUserId,
            orgId: actor.orgId,
            role: dto.role,
            game: guildSeat.game,
          },
        });
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException('That person is already on a roster');
      }
      throw err;
    }

    this.notifyMembersChanged(actor.orgId);
    // The new roster member moves guild → main stack; they only ever found
    // out on a restart before this.
    this.notifyMembershipChanged(dto.targetUserId, actor.orgId);
    return { userId: dto.targetUserId, role: dto.role };
  }

  async removeFromRoster(currentUserId: string, dto: RemoveMemberDto) {
    const actor = await this.assertRosterManager(currentUserId);
    if (actor.userId === dto.targetUserId) {
      throw new BadRequestException(
        'You cannot remove yourself from the roster',
      );
    }

    const target = await this.prisma.membership.findFirst({
      where: { userId: dto.targetUserId, orgId: actor.orgId },
    });
    if (!target) {
      throw new NotFoundException('That person is not on the roster');
    }
    if (target.isOwner) {
      throw new ForbiddenException(
        'Transfer ownership before removing the owner',
      );
    }

    await this.prisma.membership.delete({ where: { id: target.id } });
    this.notifyMembersChanged(actor.orgId);
    this.notifyMembershipChanged(dto.targetUserId, actor.orgId);
    return { success: true };
  }

  // Every ROLE_CAPS check below is a count-then-insert inside a single
  // $transaction — Postgres's default READ COMMITTED isolation does NOT
  // stop two concurrent transactions from both reading the same
  // under-the-cap count and both committing, exceeding it (e.g. a 6th
  // PLAYER squeezing in via two simultaneous joinOrg calls). A transaction-
  // scoped advisory lock keyed by orgId serializes every roster-modifying
  // transaction for the SAME org (released automatically at commit/
  // rollback) without needing SERIALIZABLE isolation + retry logic, and
  // without blocking unrelated orgs against each other.
  private async lockOrgRoster(tx: Prisma.TransactionClient, orgId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${orgId}), 0)`;
  }

  private async assertRosterManager(userId: string) {
    const roster = await this.prisma.membership.findFirst({
      where: { userId },
    });
    if (!roster?.isOwner) {
      throw new ForbiddenException(
        'Only the org owner can change the roster',
      );
    }
    return roster;
  }

  private async assertUserHasNoOrg(userId: string) {
    const [existing, guild] = await Promise.all([
      this.prisma.membership.findFirst({ where: { userId } }),
      this.prisma.guildMembership.findFirst({ where: { userId } }),
    ]);
    if (existing || guild) {
      throw new ConflictException(
        'You already belong to an org — leave it before creating or joining another',
      );
    }
  }

  // assertUserHasNoOrg (and joinGuild's equivalent check) are check-then-act,
  // not atomic — Membership/GuildMembership's @@unique([userId]) is the real
  // guarantee against two concurrent requests both slipping past that check
  // into two different orgs. Convert the resulting P2002 into the same clean
  // 409 assertUserHasNoOrg would have given, instead of a raw 500.
  private rethrowAsConflictOnDuplicateMembership(err: unknown): never {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === 'P2002'
    ) {
      throw new ConflictException(
        'You already belong to an org — leave it before creating or joining another',
      );
    }
    throw err;
  }

  private toOrgResponse(
    org: {
      id: string;
      name: string;
      orgCode: string;
      referralToken: string;
      rosterCode?: string;
      rosterReferralToken?: string;
    },
    role: MembershipRole | null,
    isOwner: boolean,
  ) {
    return {
      id: org.id,
      name: org.name,
      orgCode: org.orgCode,
      referralLink: referralLinkFor(org.referralToken),
      rosterCode: org.rosterCode ?? null,
      rosterReferralLink: org.rosterReferralToken
        ? referralLinkFor(org.rosterReferralToken, { seat: 'roster' })
        : null,
      myRole: role,
      isOwner,
    };
  }
}

/** Blank / whitespace → null; otherwise trimmed digits string. */
function normalizeFreeFireGuildId(
  value: string | null | undefined,
): string | null {
  if (value == null) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeOptionalUrl(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Parse YYYY-MM-DD into a UTC midnight Date; reject impossible calendar days. */
function parseAchievementDate(isoDate: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) {
    throw new BadRequestException('Date must be YYYY-MM-DD');
  }
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== mo - 1 ||
    dt.getUTCDate() !== d
  ) {
    throw new BadRequestException('Invalid date');
  }
  return dt;
}

