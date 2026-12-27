import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { MembershipRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  PushNotificationService,
  PushMessage,
} from '../common/push-notification.service';
import { MediaStorageService } from '../media/media-storage.service';
import { MediaService } from '../media/media.service';
import { ChatPresenceTracker } from './chat-presence.tracker';
import {
  isLegacyE2eeChatText,
  isServerSealedChatText,
  revealStoredChatText,
  sealChatText,
} from './chat-at-rest';

// Matches the chat-file proxy URL chat.controller.ts mints at upload time
// (local disk or Cloudinary fileKey) — see rescopeMediaUrlForViewer below.
const LOCAL_CHAT_FILE_URL_RE = /^\/chat\/files\/([^?]+)\?token=/;
// Legacy messages that baked a Cloudinary delivery URL into mediaUrl.
const CLOUDINARY_DELIVERY_RE =
  /res\.cloudinary\.com\/[^/]+\/(image|video)\/authenticated\/(?:s--[^/]+--\/)?(?:v\d+\/)?([^?]+)/;

const HISTORY_LIMIT = 50;
const MAX_PINS_PER_CHANNEL = 3;
/** Forwarding to a pile of chats at once isn't a real use case — cap it. */
const MAX_FORWARD_TARGETS = 10;

export interface ReactionSummary {
  emoji: string;
  count: number;
  userIds: string[];
  /** Whether the viewer themself reacted with this emoji. */
  reactedByMe: boolean;
}
/** Allowed disappearing-message timers (seconds). 0 = off. */
export const DISAPPEAR_OPTIONS_SEC = [0, 3600, 86400, 604800] as const;
export const ORG_CHANNEL = 'org';
export const GUILD_CHANNEL = 'guild';
/** Cross-game common room — every org member can read/post regardless of
 * which game's roster/guild seat they hold. */
export const ORGANIZATION_CHANNEL = 'organization';

/** Free Fire keeps the original bare keys (zero chat-history migration).
 * Any other game gets its own `team:<GAME>` / `guild:<GAME>` room so, say,
 * BGMI chat never mixes with Free Fire's inside the same org. */
export function teamChannelKeyFor(game: string): string {
  return game === 'FREE_FIRE' ? ORG_CHANNEL : `team:${game}`;
}
export function guildChannelKeyFor(game: string): string {
  return game === 'FREE_FIRE' ? GUILD_CHANNEL : `guild:${game}`;
}
export function isTeamChannelKey(channelKey: string): boolean {
  return channelKey === ORG_CHANNEL || channelKey.startsWith('team:');
}
export function isGuildChannelKey(channelKey: string): boolean {
  return channelKey === GUILD_CHANNEL || channelKey.startsWith('guild:');
}
export function isGroupChannelKey(channelKey: string): boolean {
  return (
    isTeamChannelKey(channelKey) ||
    isGuildChannelKey(channelKey) ||
    channelKey === ORGANIZATION_CHANNEL
  );
}
/** Which game a team/guild channel belongs to — bare legacy keys = Free Fire. */
export function gameOfChannelKey(channelKey: string): string {
  if (channelKey === ORG_CHANNEL || channelKey === GUILD_CHANNEL) {
    return 'FREE_FIRE';
  }
  const match = /^(?:guild|team):(.+)$/.exec(channelKey);
  return match ? match[1] : 'FREE_FIRE';
}
/** Display label for a game's wide-community tier — Free Fire calls it a
 * Guild, BGMI calls the same concept a Clan. */
export function guildLabelFor(game: string): string {
  return game === 'BGMI' ? 'Clan' : 'Guild';
}
function pushGroupLabel(channelKey: string): string {
  if (channelKey === ORGANIZATION_CHANNEL) return 'Organization';
  if (isGuildChannelKey(channelKey)) {
    return guildLabelFor(gameOfChannelKey(channelKey));
  }
  return 'Team';
}

/** Tokens after `@` until whitespace — Free Fire IGNs like SES-SRI. */
const MENTION_TOKEN_RE = /@([^\s@]+)/g;
/** @all mentions everyone in a group chat, IGN or not — Discord/Slack style. */
const ALL_MENTION_KEY = 'all';

function normalizeIgnKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s~_\-.]+/g, '');
}

function truncatePushBody(
  text: string | null | undefined,
  max: number,
): string | null {
  const t = text?.trim();
  if (!t) return null;
  if (t.length <= max) return t;
  return `${t.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function extractMentionTokens(text: string): string[] {
  const tokens: string[] = [];
  for (const match of text.matchAll(MENTION_TOKEN_RE)) {
    if (match[1]) tokens.push(match[1]);
  }
  return [...new Set(tokens)];
}

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pushNotifications: PushNotificationService,
    private readonly jwtService: JwtService,
    private readonly storage: MediaStorageService,
    private readonly presence: ChatPresenceTracker,
    private readonly mediaService: MediaService,
  ) {}

  async getMembershipForUser(userId: string) {
    const membership = await this.prisma.membership.findFirst({
      where: { userId },
    });
    if (!membership) {
      throw new NotFoundException('You are not part of an org yet');
    }
    return membership;
  }

  async getOrgIdForUser(userId: string): Promise<string> {
    return (await this.getMembershipForUser(userId)).orgId;
  }

  /** Roster org, or the guild org when the user has no roster seat. */
  async getChatContext(userId: string) {
    const [roster, guild] = await Promise.all([
      this.prisma.membership.findFirst({ where: { userId } }),
      this.prisma.guildMembership.findFirst({ where: { userId } }),
    ]);
    const orgId = roster?.orgId ?? guild?.orgId;
    if (!orgId) {
      throw new NotFoundException('You are not part of an org yet');
    }
    const game = roster?.game ?? guild?.game ?? 'FREE_FIRE';
    return { orgId, roster: !!roster, game };
  }

  async resolveChannel(userId: string, channelKey: string) {
    if (isTeamChannelKey(channelKey)) {
      const membership = await this.getMembershipForUser(userId);
      await this.assertChannelAccess(userId, membership.orgId, channelKey);
      return { orgId: membership.orgId, joinedAt: membership.createdAt };
    }

    // Guild chat, Organization chat, and DMs are open to roster players and
    // guild-only members alike — same seat resolution as getChatContext
    // (roster preferred when both exist, never skip one seat).
    const [roster, guild] = await Promise.all([
      this.prisma.membership.findFirst({ where: { userId } }),
      this.prisma.guildMembership.findFirst({ where: { userId } }),
    ]);
    const orgId = roster?.orgId ?? guild?.orgId;
    if (!orgId) {
      throw new NotFoundException(
        channelKey === ORGANIZATION_CHANNEL
          ? 'You are not part of an org yet'
          : 'You are not part of a guild yet',
      );
    }
    await this.assertChannelAccess(userId, orgId, channelKey);
    return {
      orgId,
      joinedAt: roster?.createdAt ?? guild!.createdAt,
    };
  }

  /** Sorted DM channel key so either side resolves the same room. */
  dmChannelKey(userA: string, userB: string): string {
    const [a, b] = [userA, userB].sort();
    return `dm:${a}:${b}`;
  }

  parseDmPeer(channelKey: string, selfId: string): string | null {
    if (!channelKey.startsWith('dm:')) return null;
    const parts = channelKey.split(':');
    if (parts.length !== 3) return null;
    const [, a, b] = parts;
    if (a === selfId) return b;
    if (b === selfId) return a;
    return null;
  }

  async assertChannelAccess(userId: string, orgId: string, channelKey: string) {
    if (channelKey === ORGANIZATION_CHANNEL) {
      // Cross-game common room — any seat in this org, any game, qualifies.
      const [guild, roster] = await Promise.all([
        this.prisma.guildMembership.findFirst({ where: { userId, orgId } }),
        this.prisma.membership.findFirst({ where: { userId, orgId } }),
      ]);
      if (!guild && !roster) {
        throw new ForbiddenException('You are not in this organization');
      }
      return;
    }

    if (isGuildChannelKey(channelKey)) {
      const game = gameOfChannelKey(channelKey);
      const [guild, roster] = await Promise.all([
        this.prisma.guildMembership.findFirst({
          where: { userId, orgId, game },
        }),
        this.prisma.membership.findFirst({ where: { userId, orgId, game } }),
      ]);
      if (!guild && !roster) {
        throw new ForbiddenException('You are not in this guild');
      }
      return;
    }

    if (isTeamChannelKey(channelKey)) {
      const game = gameOfChannelKey(channelKey);
      const roster = await this.prisma.membership.findFirst({
        where: { userId, orgId, game },
      });
      if (!roster) {
        throw new ForbiddenException(
          'Roster chat is only for the esports roster',
        );
      }
      return;
    }

    // DM — 1:1 chat is for the whole guild, not just the roster. Either a
    // roster seat or a plain guild seat in this org qualifies both sides.
    const [guild, roster] = await Promise.all([
      this.prisma.guildMembership.findFirst({ where: { userId, orgId } }),
      this.prisma.membership.findFirst({ where: { userId, orgId } }),
    ]);
    if (!guild && !roster) {
      throw new ForbiddenException('You are not in this guild');
    }
    const peerId = this.parseDmPeer(channelKey, userId);
    if (!peerId) {
      throw new BadRequestException('Invalid channel');
    }
    if (this.dmChannelKey(userId, peerId) !== channelKey) {
      throw new ForbiddenException('Not a member of this DM');
    }
    const [peerGuild, peerRoster] = await Promise.all([
      this.prisma.guildMembership.findFirst({
        where: { userId: peerId, orgId },
      }),
      this.prisma.membership.findFirst({ where: { userId: peerId, orgId } }),
    ]);
    if (!peerGuild && !peerRoster) {
      throw new NotFoundException('That person is not in your guild');
    }

    // Cross-game DMs are blocked — BGMI and Free Fire members of the same
    // org can only reach each other through Organization Chat. The org
    // owner is exempt either way (they're expected to coordinate across
    // every game under their org).
    const selfGame = roster?.game ?? guild?.game ?? 'FREE_FIRE';
    const peerGame = peerRoster?.game ?? peerGuild?.game ?? 'FREE_FIRE';
    const selfIsOwner = roster?.isOwner ?? false;
    const peerIsOwner = peerRoster?.isOwner ?? false;
    if (selfGame !== peerGame && !selfIsOwner && !peerIsOwner) {
      throw new ForbiddenException(
        'Direct messages are only between members of the same game — use Organization Chat instead',
      );
    }
  }

  async listChannels(userId: string) {
    // Guild-only members (joined via guild code, no roster seat) still need
    // mentionables + unread for GuildHome — do not require Membership here.
    const [selfRoster, selfGuild] = await Promise.all([
      this.prisma.membership.findFirst({ where: { userId } }),
      this.prisma.guildMembership.findFirst({ where: { userId } }),
    ]);
    const orgId = selfRoster?.orgId ?? selfGuild?.orgId;
    if (!orgId) {
      throw new NotFoundException('You are not part of an org yet');
    }
    const roster = !!selfRoster;
    const isOwner = selfRoster?.isOwner ?? false;
    const viewerGame = selfRoster?.game ?? selfGuild?.game ?? 'FREE_FIRE';
    const teamKey = teamChannelKeyFor(viewerGame);
    const guildKey = guildChannelKeyFor(viewerGame);
    const guildLabel = `${guildLabelFor(viewerGame)} Chat`;
    // The org owner coordinates across every game under their org — DM/peer
    // pools stay org-wide for them; everyone else only sees their own game.
    const gameScope = isOwner ? {} : { game: viewerGame };

    const [rosterRows, guildSeats] = await Promise.all([
      roster
        ? this.prisma.membership.findMany({
            where: { orgId, userId: { not: userId }, ...gameScope },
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
            orderBy: { user: { name: 'asc' } },
          })
        : Promise.resolve([]),
      this.prisma.guildMembership.findMany({
        where: { orgId, userId: { not: userId }, ...gameScope },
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
      }),
    ]);
    const memberCount = rosterRows.length + (roster ? 1 : 0);

    // 1:1 chat is for the whole guild, not just the roster — union both
    // pools (a roster player is almost always also a guild member, so this
    // is usually just guildSeats, but either seat qualifies someone as a DM
    // candidate for everyone else here) de-duplicated by user.
    const peerById = new Map<
      string,
      {
        id: string;
        name: string;
        email: string;
        avatarUrl: string | null;
        inGameName: string | null;
      }
    >();
    for (const m of rosterRows) peerById.set(m.user.id, m.user);
    for (const g of guildSeats) peerById.set(g.user.id, g.user);
    // The org owner can DM across games (assertChannelAccess exempts them),
    // so every other game's members need the owner in their own DM pool too
    // — otherwise that reachability is one-directional and the owner's
    // messages land in a thread nobody else can see or reply from. Skip the
    // extra lookup when the owner's seat already came through gameScope
    // (the common case — same game as the viewer, e.g. a single-game org).
    const ownerAlreadyIncluded = rosterRows.some((m) => m.isOwner);
    if (!isOwner && !ownerAlreadyIncluded) {
      const ownerSeat = await this.prisma.membership.findFirst({
        where: { orgId, isOwner: true },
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
      });
      if (ownerSeat && ownerSeat.userId !== userId) {
        peerById.set(ownerSeat.user.id, ownerSeat.user);
      }
    }
    const peers = [...peerById.values()].sort((a, b) =>
      a.name.localeCompare(b.name),
    );

    const groupCutoff = selfRoster
      ? await this.historyCutoffFor(orgId, teamKey, selfRoster.createdAt)
      : undefined;
    const mutedRows = await this.prisma.chatMute.findMany({
      where: { userId, orgId },
      select: { channelKey: true },
    });
    const mutedKeys = new Set(mutedRows.map((r) => r.channelKey));
    const nickByTarget = await this.loadNicknames(userId, orgId);
    const channelMetas = await this.prisma.chatChannelMeta.findMany({
      where: {
        orgId,
        channelKey: { in: [teamKey, guildKey, ORGANIZATION_CHANNEL] },
      },
      select: { channelKey: true, avatarUrl: true, avatarFileKey: true },
    });
    const avatarByChannel = new Map<string, string | null>();
    for (const m of channelMetas) {
      avatarByChannel.set(
        m.channelKey,
        await this.resolveChannelAvatarUrl(
          m.avatarUrl,
          m.avatarFileKey,
          userId,
        ),
      );
    }

    // Clear-for-me cutoffs so a cleared/deleted chat hides history for
    // *this* user without wiping anyone else's copy.
    const clearRows = await this.prisma.chatClear.findMany({
      where: { userId, orgId },
      select: { channelKey: true, clearedAt: true },
    });
    const clearByChannel = new Map(
      clearRows.map((r) => [r.channelKey, r.clearedAt] as const),
    );

    const laterCutoff = (a?: Date, b?: Date) => {
      if (!a) return b;
      if (!b) return a;
      return a > b ? a : b;
    };

    const groupClear = clearByChannel.get(teamKey);
    const groupFloor = laterCutoff(groupCutoff, groupClear);
    const groupUnread = roster
      ? await this.countUnread(userId, orgId, teamKey, groupFloor)
      : 0;
    const groupLast = roster
      ? await this.lastMessage(orgId, teamKey, groupFloor)
      : null;

    const dms = await Promise.all(
      peers.map(async (u) => {
        const channelKey = this.dmChannelKey(userId, u.id);
        const clearAt = clearByChannel.get(channelKey);
        const unreadCount = await this.countUnread(
          userId,
          orgId,
          channelKey,
          clearAt,
        );
        const last = await this.lastMessage(orgId, channelKey, clearAt);
        const nickname = nickByTarget.get(u.id) ?? null;
        return {
          channelKey,
          type: 'DM' as const,
          title: nickname ?? u.name,
          peerUserId: u.id,
          peerName: u.name,
          peerAvatarUrl: u.avatarUrl,
          memberCount: null as number | null,
          unreadCount,
          lastMessageAt: last?.createdAt ?? null,
          lastPreview: last ? this.preview(last) : null,
          muted: mutedKeys.has(channelKey),
          nickname,
        };
      }),
    );

    // Only surface DMs that already have messages, plus always show group.
    const activeDms = dms.filter((d) => d.lastMessageAt || d.unreadCount > 0);

    const toMentionable = (u: {
      id: string;
      name: string;
      email: string;
      avatarUrl: string | null;
      inGameName: string | null;
    }) => ({
      userId: u.id,
      name: u.name,
      email: u.email,
      avatarUrl: u.avatarUrl,
      inGameName: u.inGameName,
      channelKey: this.dmChannelKey(userId, u.id),
    });

    const rosterMentionables = rosterRows.map((m) => toMentionable(m.user));
    const guildMentionables = guildSeats.map((g) => toMentionable(g.user));
    // "Start new chat" / DM candidate pool — every guild member, roster or not.
    const teammates = peers.map(toMentionable);

    const guildJoinedAt = selfGuild?.createdAt ?? selfRoster?.createdAt;
    const guildCutoff = guildJoinedAt
      ? await this.historyCutoffFor(orgId, guildKey, guildJoinedAt)
      : undefined;
    const guildFloor = laterCutoff(
      guildCutoff,
      clearByChannel.get(guildKey),
    );
    const guildUnread = await this.countUnread(
      userId,
      orgId,
      guildKey,
      guildFloor,
    );
    const guildLast = await this.lastMessage(orgId, guildKey, guildFloor);
    const guildSeatCount = await this.prisma.guildMembership.count({
      where: { orgId, game: viewerGame },
    });

    // Organization Chat — every seat in the org, any game, counts toward
    // membership and can read/post here; it's the one room that bridges
    // BGMI, Free Fire, etc. under the same org.
    const orgWideMemberCount = await this.prisma.guildMembership.count({
      where: { orgId },
    });
    const orgFloor = clearByChannel.get(ORGANIZATION_CHANNEL);
    const orgUnread = await this.countUnread(
      userId,
      orgId,
      ORGANIZATION_CHANNEL,
      orgFloor,
    );
    const orgLast = await this.lastMessage(
      orgId,
      ORGANIZATION_CHANNEL,
      orgFloor,
    );

    const channels = [
      ...(roster
        ? [
            {
              channelKey: teamKey,
              type: 'ORG' as const,
              title: 'Team Chat',
              peerUserId: null as string | null,
              peerAvatarUrl: avatarByChannel.get(teamKey) ?? null,
              memberCount,
              unreadCount: groupUnread,
              lastMessageAt: groupLast?.createdAt ?? null,
              lastPreview: groupLast ? this.preview(groupLast) : null,
              muted: mutedKeys.has(teamKey),
            },
          ]
        : []),
      {
        channelKey: guildKey,
        type: 'ORG' as const,
        title: guildLabel,
        peerUserId: null as string | null,
        peerAvatarUrl: avatarByChannel.get(guildKey) ?? null,
        memberCount: guildSeatCount,
        unreadCount: guildUnread,
        lastMessageAt: guildLast?.createdAt ?? null,
        lastPreview: guildLast ? this.preview(guildLast) : null,
        muted: mutedKeys.has(guildKey),
      },
      {
        channelKey: ORGANIZATION_CHANNEL,
        type: 'ORG' as const,
        title: 'Organization Chat',
        peerUserId: null as string | null,
        peerAvatarUrl: avatarByChannel.get(ORGANIZATION_CHANNEL) ?? null,
        memberCount: orgWideMemberCount,
        unreadCount: orgUnread,
        lastMessageAt: orgLast?.createdAt ?? null,
        lastPreview: orgLast ? this.preview(orgLast) : null,
        muted: mutedKeys.has(ORGANIZATION_CHANNEL),
      },
      ...activeDms.sort((a, b) => {
        const at = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
        const bt = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
        return bt - at;
      }),
    ];

    const nicknames: Record<string, string> = {};
    for (const [targetId, nick] of nickByTarget) {
      nicknames[targetId] = nick;
    }

    const [creatorIds, badgeSeats, staffRows] = await Promise.all([
      this.loadCreatorIds(orgId),
      this.prisma.membership.findMany({
        where: { orgId },
        select: {
          userId: true,
          role: true,
          isOwner: true,
          user: { select: { showProBadge: true, showOwnerBadge: true } },
        },
      }),
      this.prisma.orgStaff.findMany({
        where: { orgId },
        select: {
          userId: true,
          role: true,
          user: { select: { showManagerBadge: true, showEditorBadge: true } },
        },
      }),
    ]);

    return {
      channels,
      // Viewer-only aliases keyed by target user id.
      nicknames,
      // DM candidate pool — the whole guild, not just the roster.
      teammates,
      // Legacy alias = roster only (org / esports chat). Prefer the scoped
      // lists on clients that know the active channelKey.
      mentionables: rosterMentionables,
      rosterMentionables,
      guildMentionables,
      creatorUserIds: [...creatorIds],
      managerUserIds: staffRows
        .filter((row) => row.role === 'MANAGER' && row.user.showManagerBadge)
        .map((row) => row.userId),
      editorUserIds: staffRows
        .filter((row) => row.role === 'EDITOR' && row.user.showEditorBadge)
        .map((row) => row.userId),
      proUserIds: badgeSeats
        .filter((m) => !!m.role && m.user.showProBadge)
        .map((m) => m.userId),
      ownerUserIds: badgeSeats
        .filter((m) => m.isOwner && m.user.showOwnerBadge)
        .map((m) => m.userId),
      totalUnread:
        groupUnread +
        guildUnread +
        orgUnread +
        activeDms.reduce((sum, d) => sum + d.unreadCount, 0),
    };
  }

  /**
   * When the org hides pre-join history, group channels only show messages
   * at/after the viewer's join time. DMs are never cut off.
   * Unread badges / pushes must use the same floor or a late opener gets
   * notified for messages they can never load.
   */
  private async historyCutoffFor(
    orgId: string,
    channelKey: string,
    joinedAt: Date,
  ): Promise<Date | undefined> {
    if (!isGroupChannelKey(channelKey)) {
      return undefined;
    }
    const org = await this.prisma.org.findUnique({
      where: { id: orgId },
      select: { historyVisibleToNewMembers: true },
    });
    if (org && !org.historyVisibleToNewMembers) return joinedAt;
    return undefined;
  }

  // `before` is a message id cursor — pass the oldest message id currently
  // loaded on the client to fetch the next (older) page. Omit it for the
  // initial/most-recent page.
  // `after` (WhatsApp-style delta): when the client already has a local tip,
  // pass the newest cached id to receive only newer rows — not a full page.
  async listMessages(
    userId: string,
    channelKey = ORG_CHANNEL,
    before?: string,
    opts?: { starredOnly?: boolean; after?: string },
  ) {
    const place = await this.resolveChannel(userId, channelKey);
    const orgId = place.orgId;
    const historyCutoff = await this.historyCutoffFor(
      orgId,
      channelKey,
      place.joinedAt,
    );
    const clear = await this.prisma.chatClear.findUnique({
      where: {
        userId_orgId_channelKey: { userId, orgId, channelKey },
      },
      select: { clearedAt: true },
    });
    // Soft clear-for-me + join-date history floor — take the later of the two.
    let lowerBound = historyCutoff;
    if (clear?.clearedAt) {
      lowerBound =
        !lowerBound || clear.clearedAt > lowerBound
          ? clear.clearedAt
          : lowerBound;
    }

    const starredIds = opts?.starredOnly
      ? (
          await this.prisma.chatStar.findMany({
            where: { userId, orgId, channelKey },
            select: { messageId: true },
          })
        ).map((s) => s.messageId)
      : null;
    // A message the user explicitly starred stays visible in Starred
    // Messages even if it predates their join-date floor or a later
    // "clear chat for me" — the cutoffs exist to hide noise the user never
    // asked to see again, not something they deliberately bookmarked.
    if (starredIds) lowerBound = undefined;

    // Delta sync wins over tip-page when `after` is set and `before` is not
    // (pagination still uses `before` exclusively). Cursor is (createdAt, id)
    // so two messages in the same millisecond are not dropped.
    let afterCreatedAt: Date | undefined;
    let afterId: string | undefined;
    if (opts?.after && !before) {
      const afterRow = await this.prisma.chatMessage.findFirst({
        where: { id: opts.after, orgId, channelKey },
        select: { createdAt: true, id: true },
      });
      if (afterRow) {
        afterCreatedAt = afterRow.createdAt;
        afterId = afterRow.id;
      }
    }

    const messages = await this.prisma.chatMessage.findMany({
      where: {
        orgId,
        channelKey,
        ...(afterCreatedAt && afterId
          ? {
              AND: [
                {
                  OR: [
                    { createdAt: { gt: afterCreatedAt } },
                    { createdAt: afterCreatedAt, id: { gt: afterId } },
                  ],
                },
                ...(lowerBound ? [{ createdAt: { gte: lowerBound } }] : []),
              ],
            }
          : lowerBound
            ? { createdAt: { gte: lowerBound } }
            : {}),
        ...(starredIds
          ? { id: { in: starredIds.length ? starredIds : ['__none__'] } }
          : {}),
      },
      include: { sender: { select: { name: true } } },
      // Delta (`after`): oldest→newest so the client can append in order.
      // Tip / `before`: newest first, reversed below to chronological.
      orderBy: afterCreatedAt
        ? [{ createdAt: 'asc' }, { id: 'asc' }]
        : { createdAt: 'desc' },
      take: HISTORY_LIMIT,
      ...(before && !afterCreatedAt
        ? { cursor: { id: before }, skip: 1 }
        : {}),
    });

    // Role/ownership shown in chat always reflects the sender's *current*
    // standing in the org, not whatever it was when the message was sent —
    // one batched lookup for every distinct sender in this page, rather than
    // storing role on the message (which would go stale on a promotion).
    const senderIds = [...new Set(messages.map((m) => m.senderId))];
    const [roleByUserId, creatorIds, staffRoles] = await Promise.all([
      this.loadRoles(orgId, senderIds),
      this.loadCreatorIds(orgId, senderIds),
      this.loadStaffRoles(orgId, senderIds),
    ]);
    const gameByUserId =
      channelKey === ORGANIZATION_CHANNEL
        ? await this.loadSenderGames(orgId, senderIds)
        : null;
    const replyMap = await this.loadReplyPreviews(
      messages.map((m) => m.replyToId).filter((id): id is string => !!id),
    );
    const starSet = new Set(
      (
        await this.prisma.chatStar.findMany({
          where: {
            userId,
            messageId: { in: messages.map((m) => m.id) },
          },
          select: { messageId: true },
        })
      ).map((s) => s.messageId),
    );
    const pinSet = new Set(
      (
        await this.prisma.chatPin.findMany({
          where: {
            orgId,
            channelKey,
            messageId: { in: messages.map((m) => m.id) },
          },
          select: { messageId: true },
        })
      ).map((p) => p.messageId),
    );

    const reactionsByMessage = await this.loadReactions(
      messages.map((m) => m.id),
      userId,
    );
    const pollsByMessage = await this.loadPolls(
      messages.map((m) => m.id),
      userId,
    );
    const nickByTarget = await this.loadNicknames(userId, orgId);
    const viewOnceOpens = await this.loadViewOnceOpens(
      messages.filter((m) => m.viewOnce).map((m) => m.id),
    );

    const chronological = afterCreatedAt ? messages : messages.reverse();
    return this.rescopeForViewer(
      chronological.map((m) => {
        const reply = m.replyToId ? replyMap.get(m.replyToId) : undefined;
        return {
          ...this.toResponse(
            m,
            this.applyNickname(m.sender.name, m.senderId, nickByTarget),
            roleByUserId.get(m.senderId),
            reply
              ? {
                  ...reply,
                  senderName: this.applyNickname(
                    reply.senderName,
                    reply.senderId,
                    nickByTarget,
                  ),
                }
              : undefined,
            reactionsByMessage.get(m.id),
            gameByUserId?.get(m.senderId) ?? null,
            creatorIds.has(m.senderId),
          staffRoles.get(m.senderId) ?? null,
            userId,
            this.viewOnceOpenedFor(m, userId, viewOnceOpens),
          ),
          starred: starSet.has(m.id),
          pinned: pinSet.has(m.id),
          poll: pollsByMessage.get(m.id) ?? null,
        };
      }),
      userId,
    );
  }

  // WhatsApp-style "chat media" gallery — every image/video shared in this
  // one channel, newest first. Same `before` id-cursor convention as
  // listMessages; a page shorter than HISTORY_LIMIT means there's no more.
  async listMedia(userId: string, channelKey = ORG_CHANNEL, before?: string) {
    const { orgId } = await this.resolveChannel(userId, channelKey);

    const messages = await this.prisma.chatMessage.findMany({
      where: {
        orgId,
        channelKey,
        mediaUrl: { not: null },
        deletedAt: null,
        viewOnce: false,
      },
      include: { sender: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: HISTORY_LIMIT,
      ...(before ? { cursor: { id: before }, skip: 1 } : {}),
    });

    const senderIds = [...new Set(messages.map((m) => m.senderId))];
    const [roleByUserId, creatorIds, staffRoles] = await Promise.all([
      this.loadRoles(orgId, senderIds),
      this.loadCreatorIds(orgId, senderIds),
      this.loadStaffRoles(orgId, senderIds),
    ]);
    const nickByTarget = await this.loadNicknames(userId, orgId);
    return this.rescopeForViewer(
      messages.map((m) =>
        this.toResponse(
          m,
          this.applyNickname(m.sender.name, m.senderId, nickByTarget),
          roleByUserId.get(m.senderId),
          undefined,
          undefined,
          undefined,
          creatorIds.has(m.senderId),
          staffRoles.get(m.senderId) ?? null,
          userId,
        ),
      ),
      userId,
    );
  }

  /**
   * Case-insensitive substring search over message text in one channel.
   * Empty / whitespace-only `q` returns []. Respects the same org-history
   * cutoff as listMessages for the group channel.
   */
  async searchMessages(
    userId: string,
    channelKey = ORG_CHANNEL,
    q = '',
    before?: string,
  ) {
    const query = q.trim().slice(0, 100);
    if (!query) return [];

    const place = await this.resolveChannel(userId, channelKey);
    const orgId = place.orgId;
    const historyCutoff = await this.historyCutoffFor(
      orgId,
      channelKey,
      place.joinedAt,
    );

    const messages = channelKey.startsWith('dm:')
      ? await this.scanDecryptedChannelMessages({
          orgId,
          channelKey,
          historyCutoff,
          before,
          skipDeleted: true,
          match: (plain) =>
            !!plain && plain.toLowerCase().includes(query.toLowerCase()),
        })
      : await this.prisma.chatMessage.findMany({
          where: {
            orgId,
            channelKey,
            deletedAt: null,
            text: { contains: query, mode: 'insensitive' },
            encrypted: false,
            ...(historyCutoff ? { createdAt: { gte: historyCutoff } } : {}),
          },
          include: { sender: { select: { name: true } } },
          orderBy: { createdAt: 'desc' },
          take: HISTORY_LIMIT,
          ...(before ? { cursor: { id: before }, skip: 1 } : {}),
        });

    const senderIds = [...new Set(messages.map((m) => m.senderId))];
    const [roleByUserId, creatorIds, staffRoles] = await Promise.all([
      this.loadRoles(orgId, senderIds),
      this.loadCreatorIds(orgId, senderIds),
      this.loadStaffRoles(orgId, senderIds),
    ]);
    const nickByTarget = await this.loadNicknames(userId, orgId);
    return this.rescopeForViewer(
      messages.map((m) =>
        this.toResponse(
          m,
          this.applyNickname(m.sender.name, m.senderId, nickByTarget),
          roleByUserId.get(m.senderId),
          undefined,
          undefined,
          undefined,
          creatorIds.has(m.senderId),
          staffRoles.get(m.senderId) ?? null,
          userId,
        ),
      ),
      userId,
    );
  }

  // Every message in this channel whose text contains a link, newest first —
  // the backing data for the gallery's "Links" tab. `contains: 'http'` is a
  // simple, cheap filter (not a true URL validator); the client extracts and
  // renders the actual link(s) from each message's text.
  async listLinks(userId: string, channelKey = ORG_CHANNEL, before?: string) {
    const { orgId } = await this.resolveChannel(userId, channelKey);

    const messages = channelKey.startsWith('dm:')
      ? await this.scanDecryptedChannelMessages({
          orgId,
          channelKey,
          before,
          match: (plain) => !!plain && /http/i.test(plain),
        })
      : await this.prisma.chatMessage.findMany({
          where: {
            orgId,
            channelKey,
            text: { contains: 'http', mode: 'insensitive' },
            encrypted: false,
          },
          include: { sender: { select: { name: true } } },
          orderBy: { createdAt: 'desc' },
          take: HISTORY_LIMIT,
          ...(before ? { cursor: { id: before }, skip: 1 } : {}),
        });

    const senderIds = [...new Set(messages.map((m) => m.senderId))];
    const [roleByUserId, creatorIds, staffRoles] = await Promise.all([
      this.loadRoles(orgId, senderIds),
      this.loadCreatorIds(orgId, senderIds),
      this.loadStaffRoles(orgId, senderIds),
    ]);
    return this.rescopeForViewer(
      messages.map((m) =>
        this.toResponse(
          m,
          m.sender.name,
          roleByUserId.get(m.senderId),
          undefined,
          undefined,
          undefined,
          creatorIds.has(m.senderId),
          staffRoles.get(m.senderId) ?? null,
        ),
      ),
      userId,
    );
  }

  async createMessage(
    userId: string,
    senderName: string,
    input: {
      text?: string;
      channelKey?: string;
      mediaUrl?: string;
      mediaType?: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE';
      replyToId?: string;
      clientId?: string;
      /** Skip Expo push (e.g. scrim auto-post that already sent its own push). */
      skipPush?: boolean;
      /** Set by forwardMessage() — client renders a "Forwarded" label. */
      forwarded?: boolean;
      viewOnce?: boolean;
      encrypted?: boolean;
      /** Server-created DM rows (status reply / forward) cannot seal on device. */
      allowPlaintext?: boolean;
    },
  ) {
    const channelKey = input.channelKey?.trim() || ORG_CHANNEL;
    const { orgId } = await this.resolveChannel(userId, channelKey);

    const dmPeer = this.parseDmPeer(channelKey, userId);
    if (dmPeer) {
      const blocked = await this.prisma.userBlock.findFirst({
        where: {
          OR: [
            { blockerId: userId, blockedId: dmPeer },
            { blockerId: dmPeer, blockedId: userId },
          ],
        },
        select: { id: true },
      });
      if (blocked) {
        throw new ForbiddenException(
          'You cannot message this user (block in place)',
        );
      }
    }

    const text = input.text?.trim() || null;
    const clientId = input.clientId?.trim() || null;
    if (!text && !input.mediaUrl) {
      throw new BadRequestException('Message text or media is required');
    }
    const legacyE2ee = isLegacyE2eeChatText(text);
    const encrypted = !!input.encrypted || legacyE2ee;
    const textLimit = encrypted ? 34000 : 8000;
    if (text && text.length > textLimit) {
      throw new BadRequestException('Message too long');
    }

    const viewOnce = !!input.viewOnce;
    if (viewOnce) {
      if (input.forwarded) {
        throw new BadRequestException('View-once photos cannot be forwarded');
      }
      if (input.mediaType !== 'IMAGE' || !input.mediaUrl) {
        throw new BadRequestException('View once is only available for photos');
      }
    }

    if (legacyE2ee && !dmPeer) {
      throw new BadRequestException('Encryption is only available in direct chats');
    }
    if (encrypted && text && !legacyE2ee && !isServerSealedChatText(text)) {
      throw new BadRequestException('Encrypted messages must use a sealed payload');
    }

    // Direct chats are sealed on the server so every logged-in device of the
    // same account sees the same plaintext. Legacy `e2e.v1.` rows from older
    // apps are stored as-is.
    let storedText = text;
    let storedEncrypted = legacyE2ee;
    if (dmPeer && text && !legacyE2ee) {
      storedText = sealChatText(text);
      storedEncrypted = true;
    }

    if (clientId) {
      const existing = await this.prisma.chatMessage.findFirst({
        where: { senderId: userId, clientId },
      });
      if (existing) {
        return this.mapCreatedMessage(userId, senderName, existing);
      }
    }

    let replyToId: string | null = null;
    if (input.replyToId?.trim()) {
      // Same-channel reply, or WhatsApp-style "Reply privately": quote a
      // group message inside the DM with that sender.
      const parent = await this.prisma.chatMessage.findFirst({
        where: {
          id: input.replyToId.trim(),
          orgId,
        },
        select: { id: true, channelKey: true, senderId: true },
      });
      if (!parent) {
        throw new BadRequestException('Reply target not found');
      }
      if (parent.channelKey === channelKey) {
        replyToId = parent.id;
      } else {
        const dmPeer = this.parseDmPeer(channelKey, userId);
        const parentIsGroup = isGroupChannelKey(parent.channelKey);
        if (
          !dmPeer ||
          !parentIsGroup ||
          parent.senderId !== dmPeer
        ) {
          throw new BadRequestException(
            'Reply privately is only allowed on that member’s group message in their DM',
          );
        }
        replyToId = parent.id;
      }
    }

    let message;
    try {
      message = await this.prisma.chatMessage.create({
        data: {
          orgId,
          channelKey,
          senderId: userId,
          text: storedText,
          mediaUrl: input.mediaUrl ?? null,
          mediaType: input.mediaType ?? null,
          replyToId,
          forwarded: input.forwarded ?? false,
          clientId,
          viewOnce,
          encrypted: storedEncrypted,
        },
      });
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (clientId && code === 'P2002') {
        const existing = await this.prisma.chatMessage.findFirst({
          where: { senderId: userId, clientId },
        });
        if (existing) {
          return this.mapCreatedMessage(userId, senderName, existing);
        }
      }
      throw err;
    }

    if (input.mediaUrl) {
      this.logger.log(
        `[chat-media] message posted org=${orgId} channel=${channelKey} sender=${userId} mediaType=${input.mediaType ?? 'n/a'} messageId=${message.id}`,
      );
    }

    // Sender has obviously read up through this message.
    await this.markRead(userId, channelKey);

    const mentionedIds =
      text && !encrypted
        ? await this.resolveMentionedUserIds(orgId, channelKey, text, userId)
        : [];

    // @IGN mentions get a dedicated push; everyone else gets unread + preview.
    if (!input.skipPush) {
      if (mentionedIds.length > 0) {
        void this.notifyMentions(
          orgId,
          channelKey,
          userId,
          senderName,
          mentionedIds,
          text!,
        ).catch((err) =>
          this.logger.warn(
            `Chat mention push failed: ${(err as Error).message}`,
          ),
        );
      }
      void this.notifyUnreadCounts(
        orgId,
        channelKey,
        userId,
        mentionedIds,
        viewOnce
            ? 'View once photo'
            : text,
        viewOnce ? 'IMAGE' : input.mediaType,
        message.id,
      ).catch((err) =>
        this.logger.warn(`Chat push failed: ${(err as Error).message}`),
      );
    }

    return this.mapCreatedMessage(userId, senderName, message);
  }

  private async mapCreatedMessage(
    userId: string,
    senderName: string,
    message: {
      id: string;
      orgId: string;
      channelKey: string;
      senderId: string;
      text: string | null;
      mediaUrl: string | null;
      mediaType: string | null;
      createdAt: Date;
      editedAt?: Date | null;
      deletedAt?: Date | null;
      replyToId?: string | null;
      forwarded?: boolean;
      clientId?: string | null;
      viewOnce?: boolean;
      encrypted?: boolean;
    },
  ) {
    const orgId = message.orgId;
    const channelKey = message.channelKey;
    const replyToId = message.replyToId ?? null;
    const senderMembership = await this.prisma.membership.findFirst({
      where: { userId, orgId },
      include: {
        user: { select: { showProBadge: true, showOwnerBadge: true } },
      },
    });
    const senderGame =
      channelKey === ORGANIZATION_CHANNEL
        ? ((await this.loadSenderGames(orgId, [userId])).get(userId) ?? null)
        : null;

    const replyPreview = replyToId
      ? await this.loadReplyPreviews([replyToId]).then((m) => m.get(replyToId))
      : undefined;
    const [creatorIds, staffRoles] = await Promise.all([
      this.loadCreatorIds(orgId, [userId]),
      this.loadStaffRoles(orgId, [userId]),
    ]);
    const senderIsCreator = creatorIds.has(userId);
    const response = this.toResponse(
      message,
      senderName,
      senderMembership ?? undefined,
      replyPreview,
      undefined,
      senderGame,
      senderIsCreator,
      staffRoles.get(userId) ?? null,
      userId,
      message.viewOnce
        ? (await this.prisma.chatViewOnceOpen.count({
            where: { messageId: message.id },
          })) > 0
        : false,
    );
    response.mediaUrl = await this.rescopeMediaUrlForViewer(
      response.mediaUrl,
      userId,
    );

    return {
      orgId,
      channelKey,
      message: response,
    };
  }

  /**
   * Toggle a reaction: same emoji again removes it, a different emoji
   * replaces it — one reaction per user per message, same gesture WhatsApp
   * uses. Returns the channel to broadcast on plus the fresh summary.
   */
  async reactToMessage(userId: string, messageId: string, emoji: string) {
    const trimmedEmoji = emoji.trim();
    if (!trimmedEmoji || trimmedEmoji.length > 16) {
      throw new BadRequestException('Invalid reaction');
    }
    const message = await this.prisma.chatMessage.findUnique({
      where: { id: messageId },
      select: { id: true, orgId: true, channelKey: true },
    });
    if (!message) {
      throw new NotFoundException('Message not found');
    }
    await this.assertChannelAccess(userId, message.orgId, message.channelKey);

    const existing = await this.prisma.chatReaction.findUnique({
      where: { userId_messageId: { userId, messageId } },
    });
    if (existing && existing.emoji === trimmedEmoji) {
      await this.prisma.chatReaction.delete({ where: { id: existing.id } });
    } else {
      await this.prisma.chatReaction.upsert({
        where: { userId_messageId: { userId, messageId } },
        create: { userId, messageId, emoji: trimmedEmoji },
        update: { emoji: trimmedEmoji },
      });
    }

    const reactions =
      (await this.loadReactions([messageId], userId)).get(messageId) ?? [];
    return {
      orgId: message.orgId,
      channelKey: message.channelKey,
      messageId,
      reactions,
    };
  }

  /**
   * Re-send an existing message's content into one or more chats the caller
   * can access — WhatsApp-style forward. The caller must have had legitimate
   * access to the *source* message to forward it at all; each *target*
   * channel is independently access-checked by createMessage itself, so a
   * forward can't be used to post into a chat the caller isn't actually in.
   */
  async forwardMessage(
    userId: string,
    senderName: string,
    messageId: string,
    toChannelKeys: string[],
  ) {
    const source = await this.prisma.chatMessage.findUnique({
      where: { id: messageId },
    });
    if (!source) {
      throw new NotFoundException('Message not found');
    }
    if (source.deletedAt) {
      throw new BadRequestException('Deleted messages cannot be forwarded');
    }
    if (source.viewOnce) {
      throw new BadRequestException('View-once photos cannot be forwarded');
    }
    const revealedSource = revealStoredChatText(source.text, source.encrypted);
    if (revealedSource.encrypted) {
      throw new BadRequestException('Encrypted messages cannot be forwarded');
    }
    await this.assertChannelAccess(userId, source.orgId, source.channelKey);
    if (!revealedSource.text && !source.mediaUrl) {
      throw new BadRequestException('Nothing to forward');
    }

    const targets = [
      ...new Set(
        toChannelKeys.map((k) => k?.trim()).filter((k): k is string => !!k),
      ),
    ];
    if (targets.length === 0) {
      throw new BadRequestException('Pick at least one chat to forward to');
    }
    if (targets.length > MAX_FORWARD_TARGETS) {
      throw new BadRequestException(
        `Forward to at most ${MAX_FORWARD_TARGETS} chats at a time`,
      );
    }

    const results: Array<{
      channelKey: string;
      ok: boolean;
      orgId?: string;
      message?: ReturnType<ChatService['toResponse']>;
      error?: string;
    }> = [];
    for (const target of targets) {
      try {
        const { orgId, message } = await this.createMessage(
          userId,
          senderName,
          {
            channelKey: target,
            text: revealedSource.text ?? undefined,
            mediaUrl: source.mediaUrl ?? undefined,
            mediaType:
              (source.mediaType as 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE' | null) ??
              undefined,
            forwarded: true,
            allowPlaintext: true,
          },
        );
        results.push({ channelKey: target, ok: true, orgId, message });
      } catch (err) {
        results.push({
          channelKey: target,
          ok: false,
          error: (err as Error).message || 'Could not forward',
        });
      }
    }
    return results;
  }

  /**
   * Edit own text message only while nobody else has read it yet
   * (WhatsApp-style "edit before seen").
   */
  async editOwnMessage(userId: string, messageId: string, text: string) {
    const trimmed = text.trim();
    if (!trimmed) {
      throw new BadRequestException('Message text is required');
    }
    const { orgId } = await this.getChatContext(userId);
    const message = await this.prisma.chatMessage.findFirst({
      where: { id: messageId, senderId: userId, orgId },
      include: { sender: { select: { name: true } } },
    });
    if (!message) {
      throw new NotFoundException('Message not found');
    }
    if (message.deletedAt) {
      throw new BadRequestException('Deleted messages cannot be edited');
    }
    const revealedExisting = revealStoredChatText(
      message.text,
      message.encrypted,
    );
    if (revealedExisting.encrypted) {
      throw new BadRequestException('Encrypted messages cannot be edited');
    }
    if (!message.text && !trimmed) {
      throw new BadRequestException('Only text messages can be edited');
    }

    const readers = await this.prisma.chatReadState.count({
      where: {
        orgId,
        channelKey: message.channelKey,
        userId: { not: userId },
        lastReadAt: { gte: message.createdAt },
      },
    });
    if (readers > 0) {
      throw new ForbiddenException(
        'This message was already read — edit is no longer allowed',
      );
    }

    const dmEdit = !!this.parseDmPeer(message.channelKey, userId);
    const updated = await this.prisma.chatMessage.update({
      where: { id: message.id },
      data: {
        text: dmEdit ? sealChatText(trimmed) : trimmed,
        encrypted: dmEdit ? true : message.encrypted,
        editedAt: new Date(),
      },
      include: { sender: { select: { name: true } } },
    });

    const senderMembership = await this.prisma.membership.findFirst({
      where: { userId, orgId },
      include: {
        user: { select: { showProBadge: true, showOwnerBadge: true } },
      },
    });
    const replyPreview = updated.replyToId
      ? await this.loadReplyPreviews([updated.replyToId]).then((m) =>
          m.get(updated.replyToId!),
        )
      : undefined;
    const [creatorIds, staffRoles] = await Promise.all([
      this.loadCreatorIds(orgId, [userId]),
      this.loadStaffRoles(orgId, [userId]),
    ]);
    const senderIsCreator = creatorIds.has(userId);
    const response = this.toResponse(
      updated,
      updated.sender.name,
      senderMembership ?? undefined,
      replyPreview,
      undefined,
      undefined,
      senderIsCreator,
      staffRoles.get(userId) ?? null,
    );
    response.mediaUrl = await this.rescopeMediaUrlForViewer(
      response.mediaUrl,
      userId,
    );

    return {
      orgId,
      channelKey: updated.channelKey,
      message: response,
    };
  }

  async setChannelMuted(userId: string, channelKey: string, muted: boolean) {
    const key = channelKey.trim() || ORG_CHANNEL;
    const { orgId } = await this.resolveChannel(userId, key);
    if (muted) {
      await this.prisma.chatMute.upsert({
        where: {
          userId_orgId_channelKey: { userId, orgId, channelKey: key },
        },
        create: { userId, orgId, channelKey: key },
        update: {},
      });
    } else {
      await this.prisma.chatMute.deleteMany({
        where: { userId, orgId, channelKey: key },
      });
    }
    return { channelKey: key, muted };
  }

  async isChannelMuted(userId: string, orgId: string, channelKey: string) {
    const row = await this.prisma.chatMute.findUnique({
      where: {
        userId_orgId_channelKey: { userId, orgId, channelKey },
      },
      select: { id: true },
    });
    return !!row;
  }

  async clearChatForMe(userId: string, channelKey: string) {
    const key = channelKey.trim() || ORG_CHANNEL;
    const { orgId } = await this.resolveChannel(userId, key);
    const clearedAt = new Date();
    await this.prisma.chatClear.upsert({
      where: {
        userId_orgId_channelKey: { userId, orgId, channelKey: key },
      },
      create: { userId, orgId, channelKey: key, clearedAt },
      update: { clearedAt },
    });
    // Unpin/unstar for this user is optional — cleared messages just hide.
    return { channelKey: key, clearedAt };
  }

  async setMessagePinned(
    userId: string,
    channelKey: string,
    messageId: string,
    pinned: boolean,
  ) {
    const key = channelKey.trim() || ORG_CHANNEL;
    const { orgId } = await this.resolveChannel(userId, key);
    const message = await this.prisma.chatMessage.findFirst({
      where: { id: messageId, orgId, channelKey: key },
      select: { id: true },
    });
    if (!message) throw new NotFoundException('Message not found');

    if (!pinned) {
      await this.prisma.chatPin.deleteMany({
        where: { orgId, channelKey: key, messageId },
      });
      return { channelKey: key, messageId, pinned: false };
    }

    const existing = await this.prisma.chatPin.count({
      where: { orgId, channelKey: key },
    });
    const already = await this.prisma.chatPin.findUnique({
      where: {
        orgId_channelKey_messageId: {
          orgId,
          channelKey: key,
          messageId,
        },
      },
    });
    if (!already && existing >= MAX_PINS_PER_CHANNEL) {
      throw new BadRequestException(
        `You can pin up to ${MAX_PINS_PER_CHANNEL} messages`,
      );
    }
    await this.prisma.chatPin.upsert({
      where: {
        orgId_channelKey_messageId: {
          orgId,
          channelKey: key,
          messageId,
        },
      },
      create: {
        orgId,
        channelKey: key,
        messageId,
        pinnedById: userId,
      },
      update: { pinnedById: userId, pinnedAt: new Date() },
    });
    return { channelKey: key, messageId, pinned: true };
  }

  async listPinnedMessages(userId: string, channelKey: string) {
    const key = channelKey.trim() || ORG_CHANNEL;
    const { orgId } = await this.resolveChannel(userId, key);
    const pins = await this.prisma.chatPin.findMany({
      where: { orgId, channelKey: key },
      include: {
        message: { include: { sender: { select: { name: true } } } },
      },
      orderBy: { pinnedAt: 'desc' },
    });
    const senderIds = [...new Set(pins.map((p) => p.message.senderId))];
    const [roleByUserId, creatorIds, staffRoles] = await Promise.all([
      this.loadRoles(orgId, senderIds),
      this.loadCreatorIds(orgId, senderIds),
      this.loadStaffRoles(orgId, senderIds),
    ]);
    return this.rescopeForViewer(
      pins.map((p) => ({
        ...this.toResponse(
          p.message,
          p.message.sender.name,
          roleByUserId.get(p.message.senderId),
          undefined,
          undefined,
          undefined,
          creatorIds.has(p.message.senderId),
          staffRoles.get(p.message.senderId) ?? null,
        ),
        pinned: true,
        pinnedAt: p.pinnedAt,
      })),
      userId,
    );
  }

  async setMessageStarred(
    userId: string,
    channelKey: string,
    messageId: string,
    starred: boolean,
  ) {
    const key = channelKey.trim() || ORG_CHANNEL;
    const { orgId } = await this.resolveChannel(userId, key);
    const message = await this.prisma.chatMessage.findFirst({
      where: { id: messageId, orgId, channelKey: key },
      select: { id: true },
    });
    if (!message) throw new NotFoundException('Message not found');

    if (!starred) {
      await this.prisma.chatStar.deleteMany({
        where: { userId, messageId },
      });
      return { messageId, starred: false };
    }
    await this.prisma.chatStar.upsert({
      where: { userId_messageId: { userId, messageId } },
      create: { userId, orgId, channelKey: key, messageId },
      update: {},
    });
    return { messageId, starred: true };
  }

  async getChannelMeta(userId: string, channelKey: string) {
    const key = channelKey.trim() || ORG_CHANNEL;
    const { orgId } = await this.resolveChannel(userId, key);
    const meta = await this.prisma.chatChannelMeta.findUnique({
      where: { orgId_channelKey: { orgId, channelKey: key } },
    });
    return {
      channelKey: key,
      description: meta?.description ?? null,
      avatarUrl: await this.resolveChannelAvatarUrl(
        meta?.avatarUrl,
        meta?.avatarFileKey,
        userId,
      ),
      disappearAfterSec: meta?.disappearAfterSec ?? null,
    };
  }

  async updateChannelMeta(
    userId: string,
    channelKey: string,
    input: {
      description?: string | null;
      disappearAfterSec?: number | null;
    },
  ) {
    const key = channelKey.trim() || ORG_CHANNEL;
    const { orgId } = await this.resolveChannel(userId, key);
    if (isGroupChannelKey(key)) {
      await this.assertCanManageGroup(userId, orgId);
    }

    let disappearAfterSec = input.disappearAfterSec;
    if (disappearAfterSec != null) {
      if (
        !(DISAPPEAR_OPTIONS_SEC as readonly number[]).includes(
          disappearAfterSec,
        )
      ) {
        throw new BadRequestException('Invalid disappearing-message timer');
      }
      if (disappearAfterSec === 0) disappearAfterSec = null;
    }

    const description =
      input.description === undefined
        ? undefined
        : input.description == null
          ? null
          : input.description.trim().slice(0, 500) || null;

    const meta = await this.prisma.chatChannelMeta.upsert({
      where: { orgId_channelKey: { orgId, channelKey: key } },
      create: {
        orgId,
        channelKey: key,
        description: description ?? null,
        disappearAfterSec: disappearAfterSec ?? null,
        updatedById: userId,
      },
      update: {
        ...(description !== undefined ? { description } : {}),
        ...(input.disappearAfterSec !== undefined ? { disappearAfterSec } : {}),
        updatedById: userId,
      },
    });
    return {
      channelKey: key,
      description: meta.description,
      avatarUrl: await this.resolveChannelAvatarUrl(
        meta.avatarUrl,
        meta.avatarFileKey,
        userId,
      ),
      disappearAfterSec: meta.disappearAfterSec,
    };
  }

  async setChannelAvatar(
    userId: string,
    channelKey: string,
    stored: { fileKey: string; deliveryUrl: string | null },
  ) {
    const key = channelKey.trim() || ORG_CHANNEL;
    if (!isGroupChannelKey(key)) {
      throw new BadRequestException('Only group chats can have an avatar');
    }
    const { orgId } = await this.resolveChannel(userId, key);
    await this.assertCanManageGroup(userId, orgId);

    // Per-channel photo — Team / Guild / Organization each keep their own.
    // Create-org applies one logo to all three via OrgService; chat settings
    // only change the room you edited.
    const existing = await this.prisma.chatChannelMeta.findUnique({
      where: { orgId_channelKey: { orgId, channelKey: key } },
      select: { avatarFileKey: true },
    });
    const oldKey =
      existing?.avatarFileKey && existing.avatarFileKey !== stored.fileKey
        ? existing.avatarFileKey
        : null;

    // Persist fileKey as source of truth; delivery URL is reminted on read
    // (same pattern as profile avatars). Never store a bare `/chat/files/…`
    // path — that endpoint requires a signed token and would 404 forever.
    await this.prisma.chatChannelMeta.upsert({
      where: { orgId_channelKey: { orgId, channelKey: key } },
      create: {
        orgId,
        channelKey: key,
        avatarUrl: stored.deliveryUrl,
        avatarFileKey: stored.fileKey,
        updatedById: userId,
      },
      update: {
        avatarUrl: stored.deliveryUrl,
        avatarFileKey: stored.fileKey,
        updatedById: userId,
      },
    });

    if (oldKey) {
      const stillUsed = await this.prisma.chatChannelMeta.count({
        where: { orgId, avatarFileKey: oldKey },
      });
      if (stillUsed === 0) {
        await this.storage.deleteFile(oldKey);
      }
    }

    const meta = await this.prisma.chatChannelMeta.findUniqueOrThrow({
      where: { orgId_channelKey: { orgId, channelKey: key } },
    });

    return {
      channelKey: key,
      description: meta.description,
      avatarUrl: await this.resolveChannelAvatarUrl(
        meta.avatarUrl,
        meta.avatarFileKey,
        userId,
      ),
      disappearAfterSec: meta.disappearAfterSec,
    };
  }

  /** Cron helper — hard-delete messages past each channel's disappear timer. */
  async purgeExpiredMessages() {
    const metas = await this.prisma.chatChannelMeta.findMany({
      where: { disappearAfterSec: { not: null } },
      select: { orgId: true, channelKey: true, disappearAfterSec: true },
    });
    let deleted = 0;
    const now = Date.now();
    for (const meta of metas) {
      const sec = meta.disappearAfterSec;
      if (!sec || sec <= 0) continue;
      const cutoff = new Date(now - sec * 1000);
      const expiring = await this.prisma.chatMessage.findMany({
        where: {
          orgId: meta.orgId,
          channelKey: meta.channelKey,
          createdAt: { lt: cutoff },
        },
        select: { mediaUrl: true },
      });
      const result = await this.prisma.chatMessage.deleteMany({
        where: {
          orgId: meta.orgId,
          channelKey: meta.channelKey,
          createdAt: { lt: cutoff },
        },
      });
      deleted += result.count;
      await this.releaseDeletedChatMedia(meta.orgId, expiring);
    }
    return deleted;
  }

  private async assertCanManageGroup(userId: string, orgId: string) {
    const membership = await this.prisma.membership.findFirst({
      where: { userId, orgId },
    });
    if (membership?.isOwner || membership?.role === 'COACH') return;
    const guild = await this.prisma.guildMembership.findFirst({
      where: {
        userId,
        orgId,
        role: { in: ['LEADER', 'ELDER', 'ACTIVE_LEADER'] },
      },
    });
    if (guild) return;
    throw new ForbiddenException(
      'Only coaches / owners can edit group settings',
    );
  }

  /**
   * Remint a loadable group-photo URL from avatarFileKey (Cloudinary signed
   * CDN or /media/files JWT proxy). Matches profile avatar resolution so
   * Image components never hit an unauthenticated /chat/files path.
   */
  private async resolveChannelAvatarUrl(
    avatarUrl: string | null | undefined,
    avatarFileKey: string | null | undefined,
    viewerId: string,
  ): Promise<string | null> {
    if (avatarFileKey) {
      const token = await this.jwtService.signAsync(
        { sub: viewerId, fileKey: avatarFileKey, purpose: 'media-file' },
        { expiresIn: '7d' },
      );
      return `/media/files/${encodeURIComponent(avatarFileKey)}?token=${token}`;
    }
    // Legacy rows that stored a bare /chat/files/{key} without a token —
    // extract the key and remint through the media proxy.
    if (avatarUrl) {
      const bare = avatarUrl.match(/^\/chat\/files\/([^?]+)$/);
      if (bare) {
        const fileKey = decodeURIComponent(bare[1]);
        return this.resolveChannelAvatarUrl(null, fileKey, viewerId);
      }
    }
    return avatarUrl ?? null;
  }

  /**
   * WhatsApp-style "delete for everyone" — only the sender can soft-delete
   * their own messages. Content is cleared; the row stays so replies keep a
   * stable parent and everyone sees "This message has been deleted".
   * Chat photos/videos also leave the Media feed once no live copy remains.
   */
  async deleteOwnMessages(userId: string, ids: string[]) {
    const uniqueIds = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
    if (uniqueIds.length === 0) {
      throw new BadRequestException('No message ids provided');
    }
    const { orgId } = await this.getChatContext(userId);
    const rows = await this.prisma.chatMessage.findMany({
      where: {
        id: { in: uniqueIds },
        senderId: userId,
        orgId,
        deletedAt: null,
      },
      select: {
        id: true,
        channelKey: true,
        orgId: true,
        mediaUrl: true,
      },
    });
    if (rows.length === 0) {
      return {
        deleted: [] as Array<{ id: string; channelKey: string; orgId: string }>,
      };
    }
    const deletedAt = new Date();
    await this.prisma.chatMessage.updateMany({
      where: { id: { in: rows.map((r) => r.id) } },
      data: {
        deletedAt,
        text: null,
        mediaUrl: null,
        mediaType: null,
      },
    });
    await this.releaseDeletedChatMedia(orgId, rows);
    return {
      deleted: rows.map(({ id, channelKey, orgId: rowOrgId }) => ({
        id,
        channelKey,
        orgId: rowOrgId,
      })),
      deletedAt,
    };
  }

  /**
   * Personal nickname for another member — only the viewer sees it. Pass an
   * empty / null nickname to clear.
   */
  async setNickname(
    userId: string,
    targetUserId: string,
    nickname: string | null | undefined,
  ) {
    const targetId = targetUserId.trim();
    if (!targetId || targetId === userId) {
      throw new BadRequestException('Invalid target user');
    }
    const { orgId } = await this.getChatContext(userId);
    // Target must share this org (roster or guild seat).
    const [roster, guild] = await Promise.all([
      this.prisma.membership.findFirst({
        where: { userId: targetId, orgId },
        select: { id: true },
      }),
      this.prisma.guildMembership.findFirst({
        where: { userId: targetId, orgId },
        select: { id: true },
      }),
    ]);
    if (!roster && !guild) {
      throw new NotFoundException('User not found in this org');
    }

    const cleaned = (nickname ?? '').trim().slice(0, 32);
    if (!cleaned) {
      await this.prisma.chatNickname.deleteMany({
        where: { userId, orgId, targetUserId: targetId },
      });
      return { targetUserId: targetId, nickname: null as string | null };
    }

    const row = await this.prisma.chatNickname.upsert({
      where: {
        userId_orgId_targetUserId: {
          userId,
          orgId,
          targetUserId: targetId,
        },
      },
      create: {
        userId,
        orgId,
        targetUserId: targetId,
        nickname: cleaned,
      },
      update: { nickname: cleaned },
    });
    return { targetUserId: targetId, nickname: row.nickname };
  }

  async markRead(userId: string, channelKey = ORG_CHANNEL) {
    const { orgId } = await this.resolveChannel(userId, channelKey);
    const now = new Date();
    await this.prisma.chatReadState.upsert({
      where: {
        userId_orgId_channelKey: { userId, orgId, channelKey },
      },
      create: { userId, orgId, channelKey, lastReadAt: now },
      update: { lastReadAt: now },
    });
    return { channelKey, lastReadAt: now, unreadCount: 0 };
  }

  // Who else has read up to this channel's latest point — the backing data
  // for a WhatsApp-style "Seen by" list. Excludes the requester themselves.
  async getReadReceipts(userId: string, channelKey = ORG_CHANNEL) {
    const { orgId } = await this.resolveChannel(userId, channelKey);

    const states = await this.prisma.chatReadState.findMany({
      where: { orgId, channelKey, userId: { not: userId } },
      include: { user: { select: { name: true } } },
    });

    return states.map((s) => ({
      userId: s.userId,
      name: s.user.name,
      lastReadAt: s.lastReadAt,
    }));
  }

  // Mirrors markRead exactly, but for the "delivered" (double grey tick) tier —
  // marked the moment a client's socket actually receives a channel's messages,
  // not when the user has necessarily looked at them (see markRead for "read").
  async markDelivered(userId: string, channelKey = ORG_CHANNEL) {
    const { orgId } = await this.resolveChannel(userId, channelKey);
    const now = new Date();
    await this.prisma.chatDeliveryState.upsert({
      where: {
        userId_orgId_channelKey: { userId, orgId, channelKey },
      },
      create: { userId, orgId, channelKey, lastDeliveredAt: now },
      update: { lastDeliveredAt: now },
    });
    return { channelKey, lastDeliveredAt: now };
  }

  // Mirrors getReadReceipts exactly, for the "delivered to" list.
  async getDeliveryReceipts(userId: string, channelKey = ORG_CHANNEL) {
    const { orgId } = await this.resolveChannel(userId, channelKey);

    const states = await this.prisma.chatDeliveryState.findMany({
      where: { orgId, channelKey, userId: { not: userId } },
      include: { user: { select: { name: true } } },
    });

    return states.map((s) => ({
      userId: s.userId,
      name: s.user.name,
      lastDeliveredAt: s.lastDeliveredAt,
    }));
  }

  async getUnreadSummary(userId: string) {
    const summary = await this.listChannels(userId);
    return { totalUnread: summary.totalUnread, channels: summary.channels };
  }

  private async countUnread(
    userId: string,
    orgId: string,
    channelKey: string,
    historyCutoff?: Date,
  ) {
    const read = await this.prisma.chatReadState.findUnique({
      where: {
        userId_orgId_channelKey: { userId, orgId, channelKey },
      },
    });
    const since = read?.lastReadAt ?? new Date(0);
    return this.prisma.chatMessage.count({
      where: {
        orgId,
        channelKey,
        // Same visibility floor as listMessages — never notify for rows the
        // viewer cannot load when history is hidden for new members.
        createdAt: {
          gt: since,
          ...(historyCutoff ? { gte: historyCutoff } : {}),
        },
        senderId: { not: userId },
      },
    });
  }

  private async scanDecryptedChannelMessages(opts: {
    orgId: string;
    channelKey: string;
    historyCutoff?: Date;
    before?: string;
    skipDeleted?: boolean;
    match: (plain: string | null) => boolean;
  }) {
    const hits: Array<{
      id: string;
      senderId: string;
      text: string | null;
      mediaUrl: string | null;
      mediaType: string | null;
      createdAt: Date;
      editedAt: Date | null;
      deletedAt: Date | null;
      replyToId: string | null;
      forwarded: boolean;
      clientId: string | null;
      viewOnce: boolean;
      encrypted: boolean;
      channelKey: string;
      sender: { name: string };
    }> = [];
    let cursor = opts.before;
    const batchSize = 100;
    for (let page = 0; page < 20 && hits.length < HISTORY_LIMIT; page += 1) {
      const batch = await this.prisma.chatMessage.findMany({
        where: {
          orgId: opts.orgId,
          channelKey: opts.channelKey,
          ...(opts.skipDeleted ? { deletedAt: null } : {}),
          ...(opts.historyCutoff
            ? { createdAt: { gte: opts.historyCutoff } }
            : {}),
        },
        include: { sender: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        take: batchSize,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      if (batch.length === 0) break;
      for (const row of batch) {
        const revealed = revealStoredChatText(row.text, row.encrypted);
        if (opts.match(revealed.text)) hits.push(row);
        if (hits.length >= HISTORY_LIMIT) break;
      }
      cursor = batch[batch.length - 1]?.id;
      if (batch.length < batchSize) break;
    }
    return hits;
  }

  private async lastMessage(
    orgId: string,
    channelKey: string,
    historyCutoff?: Date,
  ) {
    return this.prisma.chatMessage.findFirst({
      where: {
        orgId,
        channelKey,
        ...(historyCutoff ? { createdAt: { gte: historyCutoff } } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  private preview(message: {
    text: string | null;
    mediaType: string | null;
    deletedAt?: Date | null;
    encrypted?: boolean;
    viewOnce?: boolean;
  }) {
    if (message.deletedAt) return 'This message has been deleted';
    const revealed = revealStoredChatText(message.text, message.encrypted);
    if (revealed.encrypted) return 'New message';
    if (message.viewOnce) return 'View once photo';
    if (revealed.text) return revealed.text.slice(0, 80);
    if (message.mediaType === 'IMAGE') return '📷 Photo';
    if (message.mediaType === 'VIDEO') return '🎬 Video';
    if (message.mediaType === 'FILE') return '📎 Document';
    return '';
  }

  private async loadNicknames(
    userId: string,
    orgId: string,
  ): Promise<Map<string, string>> {
    const rows = await this.prisma.chatNickname.findMany({
      where: { userId, orgId },
      select: { targetUserId: true, nickname: true },
    });
    return new Map(rows.map((r) => [r.targetUserId, r.nickname]));
  }

  private applyNickname(
    name: string,
    userId: string,
    nickByTarget: Map<string, string>,
  ): string {
    return nickByTarget.get(userId) ?? name;
  }

  /** Match `@IGN` tokens in text to channel members (case/punctuation tolerant). */
  private async resolveMentionedUserIds(
    orgId: string,
    channelKey: string,
    text: string,
    senderId: string,
  ): Promise<string[]> {
    const tokens = extractMentionTokens(text);
    if (tokens.length === 0) return [];

    const candidates = await this.loadMentionCandidates(
      orgId,
      channelKey,
      senderId,
    );
    if (candidates.length === 0) return [];

    // @all in a group chat (not a DM, where it'd be redundant) mentions
    // every other member — IGN or not.
    const isGroupChannel = isGroupChannelKey(channelKey);
    if (
      isGroupChannel &&
      tokens.some((t) => normalizeIgnKey(t) === ALL_MENTION_KEY)
    ) {
      return candidates.map((c) => c.userId);
    }

    const byKey = new Map<string, string>();
    for (const c of candidates) {
      if (!c.inGameName) continue;
      byKey.set(normalizeIgnKey(c.inGameName), c.userId);
    }

    const mentioned = new Set<string>();
    for (const token of tokens) {
      const id = byKey.get(normalizeIgnKey(token));
      if (id) mentioned.add(id);
    }
    return [...mentioned];
  }

  private async loadMentionCandidates(
    orgId: string,
    channelKey: string,
    senderId: string,
  ): Promise<Array<{ userId: string; inGameName: string | null }>> {
    if (channelKey === ORGANIZATION_CHANNEL) {
      // Organization chat @tags anyone in the org, any game.
      const [guild, roster] = await Promise.all([
        this.prisma.guildMembership.findMany({
          where: { orgId, userId: { not: senderId } },
          include: { user: { select: { id: true, inGameName: true } } },
        }),
        this.prisma.membership.findMany({
          where: { orgId, userId: { not: senderId } },
          include: { user: { select: { id: true, inGameName: true } } },
        }),
      ]);
      const byId = new Map<string, string | null>();
      for (const m of guild) byId.set(m.userId, m.user.inGameName);
      for (const m of roster) byId.set(m.userId, m.user.inGameName);
      return [...byId.entries()].map(([userId, inGameName]) => ({
        userId,
        inGameName,
      }));
    }

    if (isGuildChannelKey(channelKey)) {
      // Guild/Clan chat @tags only people with a guild seat for this game.
      const guild = await this.prisma.guildMembership.findMany({
        where: {
          orgId,
          userId: { not: senderId },
          game: gameOfChannelKey(channelKey),
        },
        include: { user: { select: { id: true, inGameName: true } } },
      });
      return guild.map((m) => ({
        userId: m.userId,
        inGameName: m.user.inGameName,
      }));
    }

    if (isTeamChannelKey(channelKey)) {
      // Esports / team chat @tags only this game's roster (owner/coach/analyst/player).
      const roster = await this.prisma.membership.findMany({
        where: {
          orgId,
          userId: { not: senderId },
          game: gameOfChannelKey(channelKey),
        },
        include: { user: { select: { id: true, inGameName: true } } },
      });
      return roster.map((m) => ({
        userId: m.userId,
        inGameName: m.user.inGameName,
      }));
    }

    // DM — only the peer can be mentioned (still useful for highlight UX).
    const peerId = this.parseDmPeer(channelKey, senderId);
    if (!peerId) return [];
    const peer = await this.prisma.user.findUnique({
      where: { id: peerId },
      select: { id: true, inGameName: true },
    });
    return peer ? [{ userId: peer.id, inGameName: peer.inGameName }] : [];
  }

  private async notifyMentions(
    orgId: string,
    channelKey: string,
    senderId: string,
    senderName: string,
    mentionedUserIds: string[],
    text: string,
  ) {
    const users = await this.prisma.user.findMany({
      where: { id: { in: mentionedUserIds } },
      select: { id: true, expoPushToken: true, inGameName: true },
    });

    const channelLabel = channelKey.startsWith('dm:')
      ? 'Direct Message'
      : `${pushGroupLabel(channelKey)} Chat`;

    // Prefer the first matched @token that points at this user for the body.
    const tokens = extractMentionTokens(text);
    const messages: PushMessage[] = [];
    for (const u of users) {
      const pushTokens = this.pushNotifications.tokensFor(u.expoPushToken);
      if (pushTokens.length === 0) continue;
      if (this.presence.isViewing(u.id, channelKey)) continue;
      if (await this.isChannelMuted(u.id, orgId, channelKey)) continue;
      const ign = u.inGameName ?? 'you';
      const allToken = tokens.find(
        (t) => normalizeIgnKey(t) === ALL_MENTION_KEY,
      );
      const matched =
        allToken ??
        tokens.find(
          (t) =>
            u.inGameName &&
            normalizeIgnKey(t) === normalizeIgnKey(u.inGameName),
        ) ??
        ign;
      const preview = truncatePushBody(text, 80);
      for (const to of pushTokens) {
        messages.push({
          to,
          title: `${senderName} mentioned you`,
          body: preview
            ? `@${matched}: ${preview}`
            : `@${matched} in ${channelLabel}`,
          data: {
            channelKey,
            type: 'chat_mention',
            mentionedBy: senderId,
            senderId,
            senderName,
            preview: preview || null,
          },
          collapseId: `chat-mention:${orgId}:${channelKey}:${u.id}`,
          tag: `chat-mention:${orgId}:${channelKey}:${u.id}`,
          channelId: 'chat',
          categoryId: 'chat_reply',
        });
      }
    }
    await this.pushNotifications.send(messages);
  }

  private async notifyUnreadCounts(
    orgId: string,
    channelKey: string,
    senderId: string,
    skipUserIds: string[] = [],
    latestText: string | null = null,
    mediaType?: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE' | null,
    messageId?: string | null,
  ) {
    const skip = new Set(skipUserIds);
    const sender = await this.prisma.user.findUnique({
      where: { id: senderId },
      select: { name: true },
    });
    const senderLabel = sender?.name?.trim() || 'Someone';

    let recipients: Array<{ userId: string; expoPushToken: string | null }>;
    if (channelKey === ORGANIZATION_CHANNEL) {
      // Everyone in the org, any game — union roster + guild seats.
      const [rosterMembers, guildMembers] = await Promise.all([
        this.prisma.membership.findMany({
          where: { orgId, userId: { not: senderId } },
          include: { user: { select: { expoPushToken: true } } },
        }),
        this.prisma.guildMembership.findMany({
          where: { orgId, userId: { not: senderId } },
          include: { user: { select: { expoPushToken: true } } },
        }),
      ]);
      const byId = new Map<
        string,
        { userId: string; expoPushToken: string | null }
      >();
      for (const member of guildMembers) {
        byId.set(member.userId, {
          userId: member.userId,
          expoPushToken: member.user.expoPushToken,
        });
      }
      for (const member of rosterMembers) {
        byId.set(member.userId, {
          userId: member.userId,
          expoPushToken: member.user.expoPushToken,
        });
      }
      recipients = [...byId.values()];
    } else if (isGuildChannelKey(channelKey)) {
      const game = gameOfChannelKey(channelKey);
      const [rosterMembers, guildMembers] = await Promise.all([
        this.prisma.membership.findMany({
          where: { orgId, game, userId: { not: senderId } },
          include: { user: { select: { expoPushToken: true } } },
        }),
        this.prisma.guildMembership.findMany({
          where: { orgId, game, userId: { not: senderId } },
          include: { user: { select: { expoPushToken: true } } },
        }),
      ]);
      const byId = new Map<
        string,
        { userId: string; expoPushToken: string | null }
      >();
      for (const member of guildMembers) {
        byId.set(member.userId, {
          userId: member.userId,
          expoPushToken: member.user.expoPushToken,
        });
      }
      for (const member of rosterMembers) {
        byId.set(member.userId, {
          userId: member.userId,
          expoPushToken: member.user.expoPushToken,
        });
      }
      recipients = [...byId.values()];
    } else if (isTeamChannelKey(channelKey)) {
      const game = gameOfChannelKey(channelKey);
      const rosterMembers = await this.prisma.membership.findMany({
        where: { orgId, game, userId: { not: senderId } },
        include: { user: { select: { expoPushToken: true } } },
      });
      recipients = rosterMembers.map((member) => ({
        userId: member.userId,
        expoPushToken: member.user.expoPushToken,
      }));
    } else if (channelKey.startsWith('dm:')) {
      const peerId = this.parseDmPeer(channelKey, senderId);
      if (peerId) {
        const peer = await this.prisma.user.findUnique({
          where: { id: peerId },
          select: { id: true, expoPushToken: true },
        });
        recipients = peer
          ? [{ userId: peer.id, expoPushToken: peer.expoPushToken }]
          : [];
      } else {
        recipients = [];
      }
    } else {
      recipients = [];
    }

    const messages: PushMessage[] = [];
    for (const m of recipients) {
      if (skip.has(m.userId)) continue;
      // They're looking at this thread right now — live socket already
      // delivers the bubble; a push would just spam the shade.
      if (this.presence.isViewing(m.userId, channelKey)) continue;
      if (await this.isChannelMuted(m.userId, orgId, channelKey)) continue;
      const pushTokens = this.pushNotifications.tokensFor(m.expoPushToken);
      if (pushTokens.length === 0) continue;
      let cutoff: Date | undefined;
      if (isTeamChannelKey(channelKey) || isGuildChannelKey(channelKey)) {
        const game = gameOfChannelKey(channelKey);
        const seat = isTeamChannelKey(channelKey)
          ? await this.prisma.membership.findFirst({
              where: { userId: m.userId, orgId, game },
              select: { createdAt: true },
            })
          : ((await this.prisma.guildMembership.findFirst({
              where: { userId: m.userId, orgId, game },
              select: { createdAt: true },
            })) ??
            (await this.prisma.membership.findFirst({
              where: { userId: m.userId, orgId, game },
              select: { createdAt: true },
            })));
        if (seat) {
          cutoff = await this.historyCutoffFor(
            orgId,
            channelKey,
            seat.createdAt,
          );
        }
      }
      const unread = await this.countUnread(
        m.userId,
        orgId,
        channelKey,
        cutoff,
      );
      if (unread <= 0) continue;
      const isDm = channelKey.startsWith('dm:');
      // Heading = who wrote it. Channel name used to be the title ("Direct
      // Message" / "Guild Chat"), which told the recipient nothing useful.
      const title = senderLabel;
      const stacked = await this.recentUnreadLines(
        orgId,
        channelKey,
        m.userId,
        senderId,
        cutoff,
        5,
      );
      const fallbackLine =
        truncatePushBody(latestText, 120) ||
        (mediaType === 'VIDEO'
          ? 'Sent a video'
          : mediaType === 'IMAGE'
            ? 'Sent a photo'
            : mediaType === 'AUDIO'
              ? 'Sent a voice note'
              : mediaType === 'FILE'
                ? 'Sent a document'
                : 'New message');
      const body =
        stacked.length > 0
          ? stacked.join('\n')
          : isDm
            ? fallbackLine
            : `${pushGroupLabel(channelKey)}: ${fallbackLine}`;
      for (const to of pushTokens) {
        messages.push({
          to,
          title,
          body,
          data: {
            channelKey,
            unreadCount: unread,
            type: 'chat_unread',
            senderId,
            senderName: senderLabel,
            messageId: messageId ?? null,
            preview: body,
          },
          collapseId: `chat:${orgId}:${channelKey}:${senderId}`,
          tag: `chat:${orgId}:${channelKey}:${senderId}`,
          channelId: 'chat',
          // Inline Reply on the notification shade (DM + group).
          categoryId: 'chat_reply',
          badge: unread,
          priority: 'high',
        });
      }
    }
    await this.pushNotifications.send(messages);
  }

  /** Last N unread lines from one sender in a channel (oldest → newest). */
  private async recentUnreadLines(
    orgId: string,
    channelKey: string,
    viewerId: string,
    senderId: string,
    historyCutoff: Date | undefined,
    limit: number,
  ): Promise<string[]> {
    const read = await this.prisma.chatReadState.findUnique({
      where: {
        userId_orgId_channelKey: { userId: viewerId, orgId, channelKey },
      },
      select: { lastReadAt: true },
    });
    const since = read?.lastReadAt ?? new Date(0);
    const createdAt =
      historyCutoff && historyCutoff > since
        ? { gt: historyCutoff }
        : { gt: since };
    const rows = await this.prisma.chatMessage.findMany({
      where: {
        orgId,
        channelKey,
        senderId,
        createdAt,
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: { text: true, mediaType: true, encrypted: true, viewOnce: true },
    });
    return rows.reverse().map((r) => {
      const revealed = revealStoredChatText(r.text, r.encrypted);
      const line =
        (revealed.encrypted
          ? 'New message'
          : r.viewOnce
            ? 'View once photo'
            : truncatePushBody(revealed.text, 80)) ||
        (r.mediaType === 'VIDEO'
          ? 'Sent a video'
          : r.mediaType === 'IMAGE'
            ? 'Sent a photo'
            : r.mediaType === 'AUDIO'
              ? 'Sent a voice note'
              : r.mediaType === 'FILE'
                ? 'Sent a document'
                : 'New message');
      return line;
    });
  }

  // Batched role/isOwner lookup for a page of messages — keyed by userId so
  // listMessages can resolve every sender's current standing in one query.
  /** Visible staff role per user — hidden badges are omitted. */
  private async loadStaffRoles(orgId: string, userIds?: string[]) {
    if (userIds && userIds.length === 0) {
      return new Map<string, 'MANAGER' | 'EDITOR'>();
    }
    const rows = await this.prisma.orgStaff.findMany({
      where: {
        orgId,
        ...(userIds ? { userId: { in: userIds } } : {}),
      },
      select: {
        userId: true,
        role: true,
        user: { select: { showManagerBadge: true, showEditorBadge: true } },
      },
    });
    const map = new Map<string, 'MANAGER' | 'EDITOR'>();
    for (const row of rows) {
      if (row.role === 'MANAGER' && row.user.showManagerBadge) {
        map.set(row.userId, 'MANAGER');
      } else if (row.role === 'EDITOR' && row.user.showEditorBadge) {
        map.set(row.userId, 'EDITOR');
      }
    }
    return map;
  }

  private async loadCreatorIds(orgId: string, userIds?: string[]) {
    if (userIds && userIds.length === 0) return new Set<string>();
    const rows = await this.prisma.contentCreator.findMany({
      where: {
        orgId,
        ...(userIds ? { userId: { in: userIds } } : {}),
      },
      select: {
        userId: true,
        user: { select: { showCreatorBadge: true } },
      },
    });
    return new Set(
      rows.filter((row) => row.user.showCreatorBadge).map((row) => row.userId),
    );
  }

  private async loadRoles(orgId: string, userIds: string[]) {
    if (userIds.length === 0) return new Map();
    const memberships = await this.prisma.membership.findMany({
      where: { orgId, userId: { in: userIds } },
      include: {
        user: { select: { showProBadge: true, showOwnerBadge: true } },
      },
    });
    return new Map(memberships.map((m) => [m.userId, m]));
  }

  /**
   * Which game seat each sender currently holds (roster preferred, else
   * guild). Used by Organization Chat to tag bubbles with F / B.
   */
  private async loadSenderGames(
    orgId: string,
    userIds: string[],
  ): Promise<Map<string, string>> {
    if (userIds.length === 0) return new Map();
    const [roster, guild] = await Promise.all([
      this.prisma.membership.findMany({
        where: { orgId, userId: { in: userIds } },
        select: { userId: true, game: true },
      }),
      this.prisma.guildMembership.findMany({
        where: { orgId, userId: { in: userIds } },
        select: { userId: true, game: true },
      }),
    ]);
    const map = new Map<string, string>();
    for (const g of guild) map.set(g.userId, g.game);
    for (const m of roster) map.set(m.userId, m.game);
    return map;
  }

  // Chat messages store a stable `/chat/files/{fileKey}?token=…` proxy
  // (or, for older rows, a Cloudinary delivery URL). On every history/media
  // list we remint that proxy for this viewer. The API streams the bytes, so
  // the browser never follows a redirect to the storage host.
  // Reminting matters because the upload-time token is scoped to the
  // uploader — a departed member's shared link must stop working against
  // *their* membership, not the original uploader's.
  private async rescopeMediaUrlForViewer(
    mediaUrl: string | null,
    viewerId: string,
  ): Promise<string | null> {
    if (!mediaUrl) return null;

    const local = mediaUrl.match(LOCAL_CHAT_FILE_URL_RE);
    if (local) {
      const fileKey = decodeURIComponent(local[1]);
      const token = await this.jwtService.signAsync(
        { sub: viewerId, fileKey, purpose: 'chat-file' },
        { expiresIn: '7d' },
      );
      return `/chat/files/${encodeURIComponent(fileKey)}?token=${token}`;
    }

    const cloud = mediaUrl.match(CLOUDINARY_DELIVERY_RE);
    if (cloud) {
      const resourceType = cloud[1] as 'image' | 'video';
      const publicId = decodeURIComponent(cloud[2].replace(/\/$/, ''));
      const fileKey = `${resourceType}:${publicId}`;
      const token = await this.jwtService.signAsync(
        { sub: viewerId, fileKey, purpose: 'chat-file' },
        { expiresIn: '7d' },
      );
      return `/chat/files/${encodeURIComponent(fileKey)}?token=${token}`;
    }

    return mediaUrl;
  }

  private async rescopeForViewer<T extends { mediaUrl: string | null }>(
    rows: T[],
    viewerId: string,
  ): Promise<T[]> {
    return Promise.all(
      rows.map(async (row) => ({
        ...row,
        mediaUrl: await this.rescopeMediaUrlForViewer(row.mediaUrl, viewerId),
      })),
    );
  }

  /** Batched reaction summary for a page of messages — same shape every read uses. */
  private async loadReactions(
    messageIds: string[],
    viewerId: string,
  ): Promise<Map<string, ReactionSummary[]>> {
    const result = new Map<string, ReactionSummary[]>();
    const unique = [...new Set(messageIds.filter(Boolean))];
    if (unique.length === 0) return result;
    const rows = await this.prisma.chatReaction.findMany({
      where: { messageId: { in: unique } },
      orderBy: { createdAt: 'asc' },
    });
    const byMessage = new Map<string, Map<string, ReactionSummary>>();
    for (const r of rows) {
      let perEmoji = byMessage.get(r.messageId);
      if (!perEmoji) {
        perEmoji = new Map();
        byMessage.set(r.messageId, perEmoji);
      }
      let summary = perEmoji.get(r.emoji);
      if (!summary) {
        summary = { emoji: r.emoji, count: 0, userIds: [], reactedByMe: false };
        perEmoji.set(r.emoji, summary);
      }
      summary.count += 1;
      summary.userIds.push(r.userId);
      if (r.userId === viewerId) summary.reactedByMe = true;
    }
    for (const [messageId, perEmoji] of byMessage) {
      result.set(messageId, [...perEmoji.values()]);
    }
    return result;
  }

  private async loadReplyPreviews(ids: string[]) {
    const unique = [...new Set(ids.filter(Boolean))];
    const map = new Map<
      string,
      {
        id: string;
        senderId: string;
        text: string | null;
        senderName: string;
        mediaType: string | null;
        deleted?: boolean;
      }
    >();
    if (unique.length === 0) return map;
    const rows = await this.prisma.chatMessage.findMany({
      where: { id: { in: unique } },
      include: { sender: { select: { name: true } } },
    });
    for (const row of rows) {
      const deleted = !!row.deletedAt;
      map.set(row.id, {
        id: row.id,
        senderId: row.senderId,
        text: deleted
          ? null
          : (() => {
              const revealed = revealStoredChatText(row.text, row.encrypted);
              if (revealed.encrypted) return 'New message';
              if (row.viewOnce) return 'View once photo';
              return revealed.text;
            })(),
        senderName: row.sender.name,
        mediaType: deleted ? null : row.mediaType,
        deleted,
      });
    }
    return map;
  }

  private toResponse(
    message: {
      id: string;
      senderId: string;
      channelKey?: string;
      text: string | null;
      mediaUrl: string | null;
      mediaType: string | null;
      createdAt: Date;
      editedAt?: Date | null;
      deletedAt?: Date | null;
      replyToId?: string | null;
      forwarded?: boolean;
      clientId?: string | null;
      viewOnce?: boolean;
      encrypted?: boolean;
    },
    senderName: string,
    senderMembership?: {
      role: MembershipRole | null;
      isOwner: boolean;
      user?: { showProBadge: boolean; showOwnerBadge: boolean };
    },
    replyTo?: {
      id: string;
      senderId?: string;
      text: string | null;
      senderName: string;
      mediaType: string | null;
      deleted?: boolean;
    },
    reactions?: ReactionSummary[],
    senderGame?: string | null,
    senderIsCreator = false,
    senderStaffRole: 'MANAGER' | 'EDITOR' | null = null,
    viewerId?: string,
    viewOnceOpened = false,
  ) {
    const deleted = !!message.deletedAt;
    const viewOnce = !deleted && !!message.viewOnce;
    const hideViewOnceMedia =
      viewOnce &&
      (viewOnceOpened || !viewerId || viewerId !== message.senderId);
    const revealed = deleted
      ? { text: null as string | null, encrypted: false }
      : revealStoredChatText(message.text, message.encrypted);
    return {
      id: message.id,
      channelKey: message.channelKey ?? ORG_CHANNEL,
      senderId: message.senderId,
      senderName,
      // null when the sender has since left the org (no current membership
      // to read a role from) — the name still shows, just no role badge.
      senderRole: senderMembership?.role ?? null,
      senderIsOwner: senderMembership?.isOwner ?? false,
      senderShowPro: senderMembership?.user?.showProBadge !== false,
      senderShowOwner: senderMembership?.user?.showOwnerBadge !== false,
      senderIsCreator,
      /** MANAGER | EDITOR when that badge is still shown. Null otherwise. */
      senderStaffRole,
      /** FREE_FIRE | BGMI | … — Organization Chat uses this for F / B tags. */
      senderGame: senderGame ?? null,
      text: revealed.text,
      mediaUrl: deleted || hideViewOnceMedia ? null : message.mediaUrl,
      mediaType: deleted ? null : message.mediaType,
      viewOnce,
      viewOnceOpened: viewOnce ? viewOnceOpened : false,
      encrypted: revealed.encrypted,
      createdAt: message.createdAt,
      editedAt: deleted ? null : (message.editedAt ?? null),
      deletedAt: message.deletedAt ?? null,
      deleted,
      forwarded: deleted ? false : (message.forwarded ?? false),
      reactions: deleted ? [] : (reactions ?? []),
      replyToId: message.replyToId ?? null,
      clientId: message.clientId ?? undefined,
      replyTo: replyTo
        ? {
            id: replyTo.id,
            text: replyTo.deleted ? null : replyTo.text,
            senderName: replyTo.senderName,
            mediaType: replyTo.deleted ? null : replyTo.mediaType,
            deleted: !!replyTo.deleted,
          }
        : null,
    };
  }

  // ── WhatsApp-style polls ──────────────────────────────────────────────

  async createPoll(
    userId: string,
    senderName: string,
    input: {
      channelKey?: string;
      question: string;
      options: string[];
      allowMultipleAnswers?: boolean;
    },
  ) {
    const channelKey = input.channelKey?.trim() || ORG_CHANNEL;
    const { orgId } = await this.resolveChannel(userId, channelKey);
    const question = input.question.trim();
    if (!question) throw new BadRequestException('Poll question is required');
    if (question.length > 200) {
      throw new BadRequestException('Poll question is too long');
    }

    const options = [
      ...new Set(
        input.options
          .map((o) => o.trim())
          .filter((o) => o.length > 0)
          .map((o) => o.slice(0, 100)),
      ),
    ];
    if (options.length < 2) {
      throw new BadRequestException(
        'Add at least 2 different options (duplicates are removed)',
      );
    }
    if (options.length > 12) {
      throw new BadRequestException('At most 12 options');
    }

    const allowMultipleAnswers = !!input.allowMultipleAnswers;

    const message = await this.prisma.chatMessage.create({
      data: {
        orgId,
        channelKey,
        senderId: userId,
        // Text = question so push previews / search still work.
        text: question,
        poll: {
          create: {
            question,
            allowMultipleAnswers,
            options: {
              create: options.map((text, sortOrder) => ({ text, sortOrder })),
            },
          },
        },
      },
    });

    await this.markRead(userId, channelKey);

    void this.notifyUnreadCounts(
      orgId,
      channelKey,
      userId,
      [],
      `📊 ${question}`,
      undefined,
    ).catch((err) =>
      this.logger.warn(`Poll push failed: ${(err as Error).message}`),
    );

    const [senderMembership, creatorIds, staffRoles] = await Promise.all([
      this.prisma.membership.findFirst({
        where: { userId, orgId },
        include: {
          user: { select: { showProBadge: true, showOwnerBadge: true } },
        },
      }),
      this.loadCreatorIds(orgId, [userId]),
      this.loadStaffRoles(orgId, [userId]),
    ]);
    const polls = await this.loadPolls([message.id], userId);
    const response = {
      ...this.toResponse(
        message,
        senderName,
        senderMembership ?? undefined,
        undefined,
        undefined,
        undefined,
        creatorIds.has(userId),
        staffRoles.get(userId) ?? null,
      ),
      poll: polls.get(message.id) ?? null,
    };

    return { orgId, channelKey, message: response };
  }

  async votePoll(userId: string, optionId: string) {
    const option = await this.prisma.chatPollOption.findUnique({
      where: { id: optionId },
      include: {
        poll: {
          include: {
            message: {
              select: {
                id: true,
                orgId: true,
                channelKey: true,
                deletedAt: true,
              },
            },
            options: { select: { id: true } },
          },
        },
      },
    });
    if (!option || option.poll.message.deletedAt) {
      throw new BadRequestException('Poll option not found');
    }
    const { orgId, channelKey, id: messageId } = option.poll.message;
    await this.resolveChannel(userId, channelKey);

    const existing = await this.prisma.chatPollVote.findUnique({
      where: {
        optionId_userId: { optionId, userId },
      },
    });

    if (existing) {
      // Toggle off (WhatsApp: tap again to clear on multi, or change on single).
      await this.prisma.chatPollVote.delete({ where: { id: existing.id } });
    } else if (option.poll.allowMultipleAnswers) {
      await this.prisma.chatPollVote.create({
        data: { optionId, userId },
      });
    } else {
      // Single-choice: replace any other vote on this poll.
      const siblingIds = option.poll.options.map((o) => o.id);
      await this.prisma.$transaction([
        this.prisma.chatPollVote.deleteMany({
          where: { userId, optionId: { in: siblingIds } },
        }),
        this.prisma.chatPollVote.create({
          data: { optionId, userId },
        }),
      ]);
    }

    const polls = await this.loadPolls([messageId], userId);
    return {
      orgId,
      channelKey,
      messageId,
      poll: polls.get(messageId) ?? null,
    };
  }

  private async loadPolls(
    messageIds: string[],
    viewerId: string,
  ): Promise<Map<string, ChatPollDto>> {
    const map = new Map<string, ChatPollDto>();
    if (messageIds.length === 0) return map;

    const polls = await this.prisma.chatPoll.findMany({
      where: { messageId: { in: messageIds } },
      include: {
        options: {
          orderBy: { sortOrder: 'asc' },
          include: {
            votes: { select: { userId: true } },
          },
        },
      },
    });

    for (const poll of polls) {
      let totalVotes = 0;
      const options = poll.options.map((opt) => {
        totalVotes += opt.votes.length;
        return {
          id: opt.id,
          text: opt.text,
          voteCount: opt.votes.length,
          votedByMe: opt.votes.some((v) => v.userId === viewerId),
        };
      });
      map.set(poll.messageId, {
        id: poll.id,
        question: poll.question,
        allowMultipleAnswers: poll.allowMultipleAnswers,
        totalVotes,
        options,
      });
    }
    return map;
  }

  private async loadViewOnceOpens(messageIds: string[]) {
    const map = new Map<string, Set<string>>();
    if (messageIds.length === 0) return map;
    const rows = await this.prisma.chatViewOnceOpen.findMany({
      where: { messageId: { in: messageIds } },
      select: { messageId: true, userId: true },
    });
    for (const row of rows) {
      let set = map.get(row.messageId);
      if (!set) {
        set = new Set();
        map.set(row.messageId, set);
      }
      set.add(row.userId);
    }
    return map;
  }

  private viewOnceOpenedFor(
    message: { id: string; senderId: string; viewOnce?: boolean },
    viewerId: string,
    opens: Map<string, Set<string>>,
  ) {
    if (!message.viewOnce) return false;
    const set = opens.get(message.id);
    if (!set || set.size === 0) return false;
    if (viewerId === message.senderId) return true;
    return set.has(viewerId);
  }

  async openViewOnce(userId: string, messageId: string) {
    const message = await this.prisma.chatMessage.findUnique({
      where: { id: messageId },
    });
    if (!message || message.deletedAt || !message.viewOnce || !message.mediaUrl) {
      throw new NotFoundException('Photo not found');
    }
    await this.assertChannelAccess(userId, message.orgId, message.channelKey);

    if (message.senderId === userId) {
      const opened = await this.prisma.chatViewOnceOpen.count({
        where: { messageId },
      });
      if (opened > 0) {
        return { opened: true, mediaUrl: null, mediaType: 'IMAGE' as const };
      }
      const mediaUrl = await this.mintViewOnceUrl(message.mediaUrl, userId);
      return { opened: false, mediaUrl, mediaType: 'IMAGE' as const };
    }

    const existing = await this.prisma.chatViewOnceOpen.findUnique({
      where: { messageId_userId: { messageId, userId } },
    });
    if (existing) {
      throw new ForbiddenException('This photo was already opened');
    }
    await this.prisma.chatViewOnceOpen.create({
      data: { messageId, userId },
    });
    const mediaUrl = await this.mintViewOnceUrl(message.mediaUrl, userId);
    return { opened: true, mediaUrl, mediaType: 'IMAGE' as const };
  }

  private fileKeyFromStoredMediaUrl(mediaUrl: string | null): string | null {
    if (!mediaUrl) return null;
    const local = mediaUrl.match(LOCAL_CHAT_FILE_URL_RE);
    if (local) return decodeURIComponent(local[1]);
    const cloud = mediaUrl.match(CLOUDINARY_DELIVERY_RE);
    if (cloud) {
      const resourceType = cloud[1];
      const publicId = decodeURIComponent(cloud[2].replace(/\/$/, ''));
      return `${resourceType}:${publicId}`;
    }
    return null;
  }

  /**
   * After a chat photo/video is gone from every live message, drop the
   * Media-feed mirror and the stored bytes (unless something else still
   * needs the file — a forwarded copy, stats extraction, avatar, status).
   */
  private async releaseDeletedChatMedia(
    orgId: string,
    rows: Array<{ mediaUrl: string | null }>,
  ) {
    const fileKeys = [
      ...new Set(
        rows
          .map((row) => this.fileKeyFromStoredMediaUrl(row.mediaUrl))
          .filter((key): key is string => !!key),
      ),
    ];
    for (const fileKey of fileKeys) {
      try {
        if (await this.orgHasLiveChatFile(orgId, fileKey)) continue;
        await this.mediaService.removeMirroredChatPost(fileKey);
        if (await this.fileKeyStillInUse(fileKey)) continue;
        await this.storage.deleteFile(fileKey);
      } catch (err) {
        this.logger.warn(
          `[chat-media] cleanup failed for ${fileKey}: ${(err as Error).message}`,
        );
      }
    }
  }

  private async orgHasLiveChatFile(orgId: string, fileKey: string) {
    const encoded = encodeURIComponent(fileKey);
    const rows = await this.prisma.chatMessage.findMany({
      where: {
        orgId,
        deletedAt: null,
        mediaUrl: { not: null },
        OR: [
          { mediaUrl: { contains: encoded } },
          { mediaUrl: { contains: fileKey } },
        ],
      },
      select: { mediaUrl: true },
      take: 50,
    });
    return rows.some(
      (row) => this.fileKeyFromStoredMediaUrl(row.mediaUrl) === fileKey,
    );
  }

  private async fileKeyStillInUse(fileKey: string) {
    const [
      post,
      avatar,
      channel,
      achievement,
      status,
      mapImage,
      dropPoint,
      liveChatRows,
    ] = await Promise.all([
      this.prisma.mediaPost.findUnique({
        where: { fileKey },
        select: { id: true },
      }),
      this.prisma.user.findFirst({
        where: { avatarFileKey: fileKey },
        select: { id: true },
      }),
      this.prisma.chatChannelMeta.findFirst({
        where: { avatarFileKey: fileKey },
        select: { id: true },
      }),
      this.prisma.orgAchievement.findFirst({
        where: { pointsTableFileKey: fileKey },
        select: { id: true },
      }),
      this.prisma.userStatus.findFirst({
        where: {
          OR: [{ imageFileKey: fileKey }, { mediaFileKey: fileKey }],
        },
        select: { id: true },
      }),
      this.prisma.orgMapImage.findFirst({
        where: { fileKey },
        select: { id: true },
      }),
      this.prisma.orgMapDropPoint.findFirst({
        where: { fileKey },
        select: { id: true },
      }),
      this.prisma.chatMessage.findMany({
        where: {
          deletedAt: null,
          mediaUrl: { not: null },
          OR: [
            { mediaUrl: { contains: encodeURIComponent(fileKey) } },
            { mediaUrl: { contains: fileKey } },
          ],
        },
        select: { mediaUrl: true },
        take: 50,
      }),
    ]);
    if (
      post ||
      avatar ||
      channel ||
      achievement ||
      status ||
      mapImage ||
      dropPoint
    ) {
      return true;
    }
    return liveChatRows.some(
      (row) => this.fileKeyFromStoredMediaUrl(row.mediaUrl) === fileKey,
    );
  }

  private async mintViewOnceUrl(mediaUrl: string, viewerId: string) {
    const fileKey = this.fileKeyFromStoredMediaUrl(mediaUrl);
    if (!fileKey) {
      return this.rescopeMediaUrlForViewer(mediaUrl, viewerId);
    }
    const token = await this.jwtService.signAsync(
      { sub: viewerId, fileKey, purpose: 'chat-file' },
      { expiresIn: '90s' },
    );
    return `/chat/files/${encodeURIComponent(fileKey)}?token=${token}`;
  }

  async assertChatFileDownload(userId: string, fileKey: string) {
    const candidates = await this.prisma.chatMessage.findMany({
      where: {
        viewOnce: true,
        deletedAt: null,
        mediaUrl: { contains: encodeURIComponent(fileKey) },
      },
      select: {
        id: true,
        senderId: true,
        mediaUrl: true,
        orgId: true,
        channelKey: true,
      },
      take: 20,
    });
    const hits = candidates.filter(
      (row) => this.fileKeyFromStoredMediaUrl(row.mediaUrl) === fileKey,
    );
    if (hits.length === 0) {
      const loose = await this.prisma.chatMessage.findMany({
        where: {
          viewOnce: true,
          deletedAt: null,
          mediaUrl: { contains: fileKey },
        },
        select: {
          id: true,
          senderId: true,
          mediaUrl: true,
          orgId: true,
          channelKey: true,
        },
        take: 20,
      });
      hits.push(
        ...loose.filter(
          (row) => this.fileKeyFromStoredMediaUrl(row.mediaUrl) === fileKey,
        ),
      );
    }
    if (hits.length === 0) return;

    for (const message of hits) {
      await this.assertChannelAccess(userId, message.orgId, message.channelKey);
      if (message.senderId === userId) {
        const opened = await this.prisma.chatViewOnceOpen.count({
          where: { messageId: message.id },
        });
        if (opened === 0) return;
        throw new NotFoundException('File not found');
      }
      const open = await this.prisma.chatViewOnceOpen.findUnique({
        where: {
          messageId_userId: { messageId: message.id, userId },
        },
      });
      if (
        open &&
        Date.now() - open.openedAt.getTime() <= 2 * 60 * 1000
      ) {
        return;
      }
    }
    throw new NotFoundException('File not found');
  }

  async getDmEncryption(userId: string, channelKey: string) {
    if (!channelKey.startsWith('dm:')) {
      return { channelKey, enabled: false };
    }
    const { orgId } = await this.resolveChannel(userId, channelKey);
    const row = await this.prisma.chatDmEncryption.findUnique({
      where: { orgId_channelKey: { orgId, channelKey } },
    });
    const peerId = this.parseDmPeer(channelKey, userId);
    const [mine, peer] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { chatPublicKey: true },
      }),
      peerId
        ? this.prisma.user.findUnique({
            where: { id: peerId },
            select: { chatPublicKey: true },
          })
        : Promise.resolve(null),
    ]);
    return {
      channelKey,
      // Direct chats stay encrypted. Devices no longer need matching keys.
      enabled: row ? row.enabled : true,
      myPublicKey: mine?.chatPublicKey ?? null,
      peerPublicKey: peer?.chatPublicKey ?? null,
    };
  }

  async setDmEncryption(userId: string, channelKey: string, enabled: boolean) {
    if (!channelKey.startsWith('dm:')) {
      throw new BadRequestException('Encryption is only available in direct chats');
    }
    const { orgId } = await this.resolveChannel(userId, channelKey);
    if (enabled) {
      const peerId = this.parseDmPeer(channelKey, userId);
      if (!peerId) throw new BadRequestException('Invalid direct chat');
      const [mine, peer] = await Promise.all([
        this.prisma.user.findUnique({
          where: { id: userId },
          select: { chatPublicKey: true },
        }),
        this.prisma.user.findUnique({
          where: { id: peerId },
          select: { chatPublicKey: true },
        }),
      ]);
      if (!mine?.chatPublicKey) {
        throw new BadRequestException(
          'Turn on encryption after this device publishes its chat key',
        );
      }
      if (!peer?.chatPublicKey) {
        throw new BadRequestException(
          'The other person needs to open chat once so their device can publish a key',
        );
      }
    }
    const row = await this.prisma.chatDmEncryption.upsert({
      where: { orgId_channelKey: { orgId, channelKey } },
      create: { orgId, channelKey, enabled },
      update: { enabled },
    });
    return { channelKey, enabled: row.enabled };
  }
}

export type ChatPollDto = {
  id: string;
  question: string;
  allowMultipleAnswers: boolean;
  totalVotes: number;
  options: Array<{
    id: string;
    text: string;
    voteCount: number;
    votedByMe: boolean;
  }>;
};
