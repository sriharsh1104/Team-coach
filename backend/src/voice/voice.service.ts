import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChatService } from '../chat/chat.service';
import {
  PushMessage,
  PushNotificationService,
} from '../common/push-notification.service';
import { MembershipService } from '../membership/membership.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { MediasoupSfuService } from './mediasoup-sfu.service';
import { VoiceGateway } from './voice.gateway';
import {
  VoiceBanDto,
  VoiceInviteDto,
  VoiceModerateDto,
  VoiceRoomName,
} from './dto';
import { resolveGuildAccess } from './guild-access';
import {
  isVoiceBanned,
  isVoiceBanRoom,
  VOICE_BANNED_MESSAGE,
  VoiceBanRoom,
} from './voice-ban';
import { resolveDirectRoomAccess } from './direct-access';
import {
  DIRECT_VOICE_MAX_PARTICIPANTS,
  GUILD_VOICE_MAX_PARTICIPANTS,
  TEAM_VOICE_MAX_PARTICIPANTS,
} from './hosted-room-state';

/** How long before the same person can be pinged by the same teammate again. */
const VOICE_INVITE_COOLDOWN_MS = 5 * 60 * 1000;

export type VoiceOccupant = {
  id: string;
  name: string;
  avatarUrl: string | null;
  /** mobile | desktop | web — present on self-hosted Contabo rooms. */
  platform?: 'mobile' | 'desktop' | 'web';
}

export type VoiceOccupancy = {
  room: VoiceRoomName;
  max: number;
  count: number;
  participants: VoiceOccupant[];
};

@Injectable()
export class VoiceService {
  private readonly logger = new Logger(VoiceService.name);
  /** `senderId>targetId` → when that pair was last pinged (ms). */
  private readonly inviteCooldowns = new Map<string, number>();

  constructor(
    private readonly configService: ConfigService,
    private readonly chatService: ChatService,
    private readonly prisma: PrismaService,
    private readonly sfu: MediasoupSfuService,
    private readonly membershipService: MembershipService,
    private readonly voiceGateway: VoiceGateway,
    private readonly pushNotifications: PushNotificationService,
    private readonly realtime: RealtimeService,
  ) {}

  /**
   * Which voice room + what the caller may do there. The room name is always
   * derived server-side — never taken from the request.
   */
  private async resolveRoom(
    userId: string,
    room: VoiceRoomName,
    peerId?: string,
  ) {
    if (room === 'direct') {
      return resolveDirectRoomAccess(this.prisma, userId, peerId);
    }
    if (room === 'organization') {
      // Organization voice is shared by every game under the org. A member
      // may belong to the Free Fire guild or the BGMI guild, through either
      // a roster seat or a guild-only seat.
      const [roster, guild] = await Promise.all([
        this.prisma.membership.findFirst({ where: { userId } }),
        this.prisma.guildMembership.findFirst({ where: { userId } }),
      ]);
      const orgId = roster?.orgId ?? guild?.orgId;
      if (!orgId) {
        throw new ForbiddenException('You are not part of an org yet');
      }
      return {
        kind: 'organization' as const,
        orgId,
        roomName: `organization:${orgId}`,
        canModerate: await this.membershipService.hasEditAccess(userId, orgId),
        isOwner: !!roster && roster.orgId === orgId && roster.isOwner,
      };
    }
    if (room === 'guild') {
      let access: { orgId: string; canModerate: boolean; isOwner: boolean };
      try {
        access = await resolveGuildAccess(this.prisma, userId);
      } catch (err) {
        throw new ForbiddenException((err as Error).message);
      }
      return {
        kind: 'guild' as const,
        orgId: access.orgId,
        roomName: `guild:${access.orgId}`,
        canModerate: access.canModerate,
        isOwner: access.isOwner,
      };
    }
    const orgId = await this.chatService.getOrgIdForUser(userId);
    const membership = await this.prisma.membership.findFirst({
      where: { userId, orgId },
      select: { isOwner: true },
    });
    return {
      kind: 'team' as const,
      orgId,
      roomName: orgId,
      // Individual host tools (if any) still use edit access; kick is owner-only.
      canModerate: await this.membershipService.hasEditAccess(userId, orgId),
      isOwner: !!membership?.isOwner,
    };
  }

  /**
   * Who this person can place a 1-on-1 call to: other holders of the same
   * admin-granted permission **in their own guild**. Mirrors exactly what
   * resolveDirectRoom will allow, so nobody is ever shown a contact the call
   * would then refuse.
   *
   * Returns an empty list rather than an error in every failure case, so the
   * client can just render the state:
   *   enabled false              → no permission, hide the section
   *   enabled true, needsGuild   → granted, but they are in no guild yet
   *   enabled true, empty peers  → nobody else in their guild has it
   */
  async listDirectVoicePeers(userId: string) {
    const me = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        canDirectVoice: true,
        guildMemberships: { select: { orgId: true }, take: 1 },
      },
    });
    if (!me?.canDirectVoice) {
      return { enabled: false, needsGuild: false, peers: [] };
    }

    const guildId = me.guildMemberships[0]?.orgId ?? null;
    if (!guildId) return { enabled: true, needsGuild: true, peers: [] };

    const peers = await this.prisma.user.findMany({
      where: {
        canDirectVoice: true,
        id: { not: userId },
        guildMemberships: { some: { orgId: guildId } },
      },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, inGameName: true, avatarUrl: true },
    });
    return {
      enabled: true,
      needsGuild: false,
      peers: peers.map((p) => ({
        id: p.id,
        name: p.inGameName?.trim() || p.name,
        avatarUrl: p.avatarUrl,
      })),
    };
  }

  /** Seats per room kind. */
  private maxFor(room: VoiceRoomName): number {
    if (room === 'guild' || room === 'organization') {
      return GUILD_VOICE_MAX_PARTICIPANTS;
    }
    if (room === 'direct') return DIRECT_VOICE_MAX_PARTICIPANTS;
    return TEAM_VOICE_MAX_PARTICIPANTS;
  }

  /**
   * Who is already in the voice room — for lobby + chat indicators.
   * Does not join the caller; only lists current occupants.
   */
  async getOccupancy(
    userId: string,
    room: VoiceRoomName = 'team',
    peerId?: string,
  ): Promise<VoiceOccupancy> {
    const max = this.maxFor(room);
    const ctx = await this.resolveRoom(userId, room, peerId);

    // Occupancy is always the mediasoup gateway. Hosted LiveKit listing is retired.
    const participants = await this.voiceGateway.listOccupants(ctx.roomName);
    return { room: ctx.kind, max, count: participants.length, participants };
  }

  async getConfig(
    userId: string,
    room: VoiceRoomName = 'team',
    peerId?: string,
  ) {
    const max = this.maxFor(room);
    this.logger.log(`config start user=${userId} room=${room} mode=self`);

    // Mediasoup only. Hosted LiveKit tokens are never minted, even if
    // LIVEKIT_* secrets or VOICE_SELF_HOSTED=false are still in the env.
    const selfCtx = await this.resolveRoom(userId, room, peerId);
    await this.assertNotBanned(selfCtx, userId);
    return { mode: 'self' as const, max, room };
  }

  /** Owner-only gate shared by ban / unban / list. */
  private async resolveBanContext(userId: string, room: VoiceBanRoom) {
    if (!isVoiceBanRoom(room)) {
      throw new BadRequestException('Bans apply to team and guild voice only');
    }
    const ctx = await this.resolveRoom(userId, room);
    if (!ctx.isOwner) {
      throw new ForbiddenException('Only the org owner can ban from voice');
    }
    return { orgId: ctx.orgId, roomName: ctx.roomName };
  }

  /**
   * Ban someone from a voice room: stored so they cannot rejoin, and removed
   * from the call right now if they are in it. Owner only, enforced here.
   */
  async banUser(userId: string, dto: VoiceBanDto) {
    if (dto.userId === userId) {
      throw new BadRequestException('You cannot ban yourself');
    }
    const { orgId, roomName } = await this.resolveBanContext(userId, dto.room);
    const [roster, guild, owner] = await Promise.all([
      this.prisma.membership.findFirst({
        where: { userId: dto.userId, orgId },
        select: { isOwner: true },
      }),
      this.prisma.guildMembership.findFirst({
        where: { userId: dto.userId, orgId },
        select: { id: true },
      }),
      this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { name: true },
      }),
    ]);
    if (!roster && !guild) {
      throw new BadRequestException('That person is not in your org or guild');
    }
    if (roster?.isOwner) {
      throw new BadRequestException('Owners cannot be banned');
    }

    await this.prisma.voiceBan.upsert({
      where: {
        orgId_room_userId: { orgId, room: dto.room, userId: dto.userId },
      },
      create: { orgId, room: dto.room, userId: dto.userId, bannedById: userId },
      update: {},
    });

    const removed = await this.voiceGateway.removeUserFromRoom(
      roomName,
      dto.userId,
      owner.name,
      true,
    );
    return { banned: true, removed };
  }

  async unbanUser(userId: string, dto: VoiceBanDto) {
    const { orgId } = await this.resolveBanContext(userId, dto.room);
    const res = await this.prisma.voiceBan.deleteMany({
      where: { orgId, room: dto.room, userId: dto.userId },
    });
    return { unbanned: res.count };
  }

  async listBans(userId: string, room: VoiceBanRoom) {
    const { orgId } = await this.resolveBanContext(userId, room);
    const rows = await this.prisma.voiceBan.findMany({
      where: { orgId, room },
      orderBy: { createdAt: 'desc' },
      select: {
        createdAt: true,
        user: { select: { id: true, name: true, avatarUrl: true } },
      },
    });
    return {
      room,
      bans: rows.map((r) => ({
        userId: r.user.id,
        name: r.user.name,
        avatarUrl: r.user.avatarUrl,
        bannedAt: r.createdAt,
      })),
    };
  }

  /** Banned people never get a join config (LiveKit token or socket go-ahead). */
  private async assertNotBanned(
    ctx: { kind: string; orgId: string },
    userId: string,
  ) {
    if (!isVoiceBanRoom(ctx.kind)) return;
    if (await isVoiceBanned(this.prisma, ctx.orgId, ctx.kind, userId)) {
      throw new ForbiddenException(VOICE_BANNED_MESSAGE);
    }
  }

  /**
   * "Ping to join" — tell specific teammates you are waiting in team voice.
   *
   * Deliberately narrow so it stays a nudge between friends rather than a
   * broadcast: the caller must already be in the room, targets must be in the
   * caller's own org, anyone already in the call is skipped, and the same
   * pair cannot be pinged again for a few minutes.
   */
  async invite(userId: string, dto: VoiceInviteDto) {
    const ctx = await this.resolveRoom(userId, 'team');
    const occupancy = await this.getOccupancy(userId, 'team');
    const inRoom = new Set(occupancy.participants.map((p) => p.id));
    if (!inRoom.has(userId)) {
      throw new BadRequestException(
        'Join the voice channel first, then ping your team.',
      );
    }

    const wanted = [...new Set(dto.userIds)].filter(
      (id) => id !== userId && !inRoom.has(id),
    );
    if (wanted.length === 0) return { sent: 0, skipped: 0 };

    // Org membership is checked here, never trusted from the request: the
    // list the client shows could be stale or tampered with.
    const [sender, members] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { name: true, inGameName: true },
      }),
      this.prisma.membership.findMany({
        where: { orgId: ctx.orgId, userId: { in: wanted } },
        select: { userId: true },
      }),
    ]);
    const teammateIds = members.map((m) => m.userId);
    if (teammateIds.length === 0) return { sent: 0, skipped: wanted.length };

    const now = Date.now();
    this.pruneInviteCooldowns(now);
    const allowed = teammateIds.filter((id) => {
      const last = this.inviteCooldowns.get(`${userId}>${id}`);
      return last === undefined || now - last >= VOICE_INVITE_COOLDOWN_MS;
    });
    if (allowed.length === 0) {
      return { sent: 0, skipped: wanted.length };
    }

    const users = await this.prisma.user.findMany({
      where: { id: { in: allowed } },
      select: { id: true, expoPushToken: true },
    });
    const senderName = sender.inGameName ?? sender.name ?? 'A teammate';

    const messages: PushMessage[] = [];
    const pinged: string[] = [];
    for (const u of users) {
      const pushTokens = this.pushNotifications.tokensFor(u.expoPushToken);
      if (pushTokens.length === 0) continue;
      pinged.push(u.id);
      for (const to of pushTokens) {
        messages.push({
          to,
          title: `${senderName} is waiting in Team Voice`,
          body: 'Tap to join the voice channel.',
          data: { type: 'voice_invite', voiceRoom: 'team', senderId: userId },
          // One pending nudge per sender in the tray, not a stack of them.
          collapseId: `voice-invite:${ctx.orgId}:${userId}:${u.id}`,
          channelId: 'voice',
          priority: 'high',
        });
      }
    }

    // Only start the cooldown for people a push actually went to, so someone
    // without a registered device does not silently burn their window.
    for (const id of pinged) this.inviteCooldowns.set(`${userId}>${id}`, now);
    await this.pushNotifications.send(messages);
    return { sent: pinged.length, skipped: wanted.length - pinged.length };
  }

  private pruneInviteCooldowns(now: number) {
    for (const [key, at] of this.inviteCooldowns) {
      if (now - at >= VOICE_INVITE_COOLDOWN_MS)
        this.inviteCooldowns.delete(key);
    }
  }

  /**
   * Callee tapped Decline (or the ring timed out). Tell the caller so their
   * phone stops ringing instead of waiting out the 45s no-answer window.
   */
  async declineDirectCall(
    userId: string,
    peerId: string,
    missed = false,
  ) {
    const access = await resolveDirectRoomAccess(this.prisma, userId, peerId);
    this.realtime.publishToUser(peerId, 'direct.call.declined', access.orgId, {
      peerId: userId,
      missed,
    });
    const open = await this.prisma.directCall.findFirst({
      where: {
        callerId: peerId,
        calleeId: userId,
        status: 'ringing',
      },
      orderBy: { startedAt: 'desc' },
    });
    if (open) {
      await this.prisma.directCall.update({
        where: { id: open.id },
        data: {
          status: missed ? 'missed' : 'declined',
          endedAt: new Date(),
        },
      });
    }
    return { ok: true };
  }

  async listDirectCallHistory(userId: string) {
    const me = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { canDirectVoice: true },
    });
    if (!me?.canDirectVoice) return { calls: [] };

    const rows = await this.prisma.directCall.findMany({
      where: { OR: [{ callerId: userId }, { calleeId: userId }] },
      orderBy: { startedAt: 'desc' },
      take: 60,
      include: {
        caller: { select: { id: true, name: true, inGameName: true, avatarUrl: true } },
        callee: { select: { id: true, name: true, inGameName: true, avatarUrl: true } },
      },
    });

    return {
      calls: rows.map((row) => {
        const outgoing = row.callerId === userId;
        const peer = outgoing ? row.callee : row.caller;
        return {
          id: row.id,
          peerId: peer.id,
          peerName: peer.inGameName?.trim() || peer.name,
          peerAvatarUrl: peer.avatarUrl,
          video: row.video,
          outgoing,
          status: row.status,
          startedAt: row.startedAt.toISOString(),
          answeredAt: row.answeredAt?.toISOString() ?? null,
          endedAt: row.endedAt?.toISOString() ?? null,
          durationSec: row.durationSec,
        };
      }),
    };
  }

  /**
   * HTTP moderation is unused on mediasoup — mute / kick run on the voice socket.
   */
  async moderate(_userId: string, _dto: VoiceModerateDto) {
    // Hosted LiveKit HTTP moderation is retired. Mute / kick run on the mediasoup socket.
    throw new BadRequestException(
      'Moderation runs over the voice socket in self-hosted mode',
    );
  }

}
