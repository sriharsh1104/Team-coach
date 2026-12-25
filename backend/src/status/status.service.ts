import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  StatusAudienceMode,
  StatusKind,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MediaStorageService } from '../media/media-storage.service';
import { RealtimeService } from '../realtime/realtime.service';
import {
  PushNotificationService,
  PushMessage,
} from '../common/push-notification.service';
import { ChatService } from '../chat/chat.service';
import { ChatGateway } from '../chat/chat.gateway';
import {
  orgMemberIdSet,
  statusIsLive,
  viewerMaySeeStatus,
} from './status-access';
import {
  CreateStatusDto,
  StatusReactionDto,
  StatusReplyDto,
  UpdateStatusPrivacyDto,
} from './dto/status.dto';

const TTL_MS = 24 * 60 * 60 * 1000;
const ARCHIVE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_TEXT = 700;
/** Posts allowed per user in a rolling 24 hours, including statuses they deleted. */
const MAX_DAILY_ITEMS = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Status videos must be smaller than 5 MB. */
const MAX_VIDEO_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED_REACTIONS = new Set([
  '❤️',
  '👍',
  '😂',
  '😮',
  '😢',
  '🙏',
  '🔥',
  '👏',
]);
const GIPHY_HOST = /^(media[0-9]*|i)\.giphy\.com$/i;

export type StatusItemView = {
  id: string;
  userId: string;
  kind: StatusKind;
  text: string;
  caption: string;
  mediaUrl: string | null;
  gifUrl: string | null;
  backgroundColor: string | null;
  fontStyle: string | null;
  textAlign: string | null;
  overlaysJson: string | null;
  createdAt: string;
  expiresAt: string;
  viewed: boolean;
  viewCount: number | null;
  myReaction: string | null;
  reactions: Array<{ emoji: string; count: number }>;
  mentions: Array<{ userId: string; name: string }>;
  allowReshare: boolean;
  sourceStatusId: string | null;
  mine: boolean;
};

export type StatusBundleView = {
  userId: string;
  name: string;
  avatarUrl: string | null;
  items: StatusItemView[];
  latestAt: string;
  allViewed: boolean;
  muted: boolean;
  mine: boolean;
};

export type StatusFeed = {
  mine: StatusBundleView | null;
  recent: StatusBundleView[];
  viewed: StatusBundleView[];
  muted: StatusBundleView[];
  privacy: PrivacyView;
};

export type PrivacyView = {
  mode: StatusAudienceMode;
  audienceUserIds: string[];
  hideReadReceipts: boolean;
  notifyNewStatus: boolean;
  notifyMentions: boolean;
  notifyReactions: boolean;
  notifyReplies: boolean;
};

const DEFAULT_PRIVACY: PrivacyView = {
  mode: 'CONTACTS',
  audienceUserIds: [],
  hideReadReceipts: false,
  notifyNewStatus: true,
  notifyMentions: true,
  notifyReactions: true,
  notifyReplies: true,
};

@Injectable()
export class StatusService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StatusService.name);
  private purgeTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MediaStorageService,
    private readonly jwtService: JwtService,
    private readonly realtime: RealtimeService,
    private readonly push: PushNotificationService,
    private readonly chat: ChatService,
    private readonly chatGateway: ChatGateway,
  ) {}

  onModuleInit() {
    this.purgeTimer = setInterval(() => {
      void this.purgeExpired().catch((err) =>
        this.logger.warn(`status purge failed: ${String(err)}`),
      );
    }, 10 * 60 * 1000);
  }

  onModuleDestroy() {
    if (this.purgeTimer) clearInterval(this.purgeTimer);
  }

  async list(viewerId: string): Promise<StatusFeed> {
    const orgId = await this.requireOrgId(viewerId);
    await this.purgeExpired();
    const privacy = await this.getPrivacy(viewerId);
    const memberIds = [...(await orgMemberIdSet(this.prisma, orgId))];
    const mutedRows = await this.prisma.statusMute.findMany({
      where: { userId: viewerId },
      select: { mutedUserId: true },
    });
    const muted = new Set(mutedRows.map((r) => r.mutedUserId));

    const rows = await this.prisma.userStatus.findMany({
      where: {
        orgId,
        userId: { in: memberIds },
        deletedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: this.itemInclude(),
      orderBy: { createdAt: 'asc' },
      take: 400,
    });

    const visible: typeof rows = [];
    for (const row of rows) {
      if (await viewerMaySeeStatus(this.prisma, viewerId, row)) {
        visible.push(row);
      }
    }

    const viewedIds = new Set(
      (
        await this.prisma.statusView.findMany({
          where: {
            viewerId,
            statusId: { in: visible.map((r) => r.id) },
          },
          select: { statusId: true },
        })
      ).map((v) => v.statusId),
    );

    const bundles = await this.groupBundles(
      visible,
      viewerId,
      viewedIds,
      muted,
      privacy.hideReadReceipts,
    );

    const mine = bundles.find((b) => b.mine) ?? null;
    const others = bundles
      .filter((b) => !b.mine)
      .sort(
        (a, b) =>
          new Date(b.latestAt).getTime() - new Date(a.latestAt).getTime(),
      );

    return {
      mine,
      recent: others.filter((b) => !b.muted && !b.allViewed),
      viewed: others.filter((b) => !b.muted && b.allViewed),
      muted: others.filter((b) => b.muted),
      privacy,
    };
  }

  async contacts(viewerId: string) {
    const orgId = await this.requireOrgId(viewerId);
    const ids = [...(await orgMemberIdSet(this.prisma, orgId))].filter(
      (id) => id !== viewerId,
    );
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        name: true,
        inGameName: true,
        avatarUrl: true,
        avatarFileKey: true,
      },
      orderBy: { name: 'asc' },
    });
    const blocked = await this.blockedIds(viewerId);
    const out = [];
    for (const user of users) {
      if (blocked.has(user.id)) continue;
      out.push({
        userId: user.id,
        name: user.name,
        inGameName: user.inGameName,
        avatarUrl: user.avatarFileKey
          ? await this.signFile(user.avatarFileKey, viewerId)
          : user.avatarUrl,
      });
    }
    return out;
  }

  async getPrivacy(userId: string): Promise<PrivacyView> {
    const row = await this.prisma.statusPrivacy.findUnique({
      where: { userId },
    });
    if (!row) return { ...DEFAULT_PRIVACY };
    return {
      mode: row.mode,
      audienceUserIds: row.audienceUserIds,
      hideReadReceipts: row.hideReadReceipts,
      notifyNewStatus: row.notifyNewStatus,
      notifyMentions: row.notifyMentions,
      notifyReactions: row.notifyReactions,
      notifyReplies: row.notifyReplies,
    };
  }

  async updatePrivacy(userId: string, dto: UpdateStatusPrivacyDto) {
    await this.requireOrgId(userId);
    const current = await this.getPrivacy(userId);
    const next = {
      mode: dto.mode ?? current.mode,
      audienceUserIds: dto.audienceUserIds ?? current.audienceUserIds,
      hideReadReceipts: dto.hideReadReceipts ?? current.hideReadReceipts,
      notifyNewStatus: dto.notifyNewStatus ?? current.notifyNewStatus,
      notifyMentions: dto.notifyMentions ?? current.notifyMentions,
      notifyReactions: dto.notifyReactions ?? current.notifyReactions,
      notifyReplies: dto.notifyReplies ?? current.notifyReplies,
    };
    const members = await orgMemberIdSet(
      this.prisma,
      await this.requireOrgId(userId),
    );
    next.audienceUserIds = next.audienceUserIds.filter(
      (id) => id !== userId && members.has(id),
    );
    if (
      next.mode !== 'CONTACTS' &&
      next.audienceUserIds.length === 0 &&
      next.mode === 'ONLY_SHARE_WITH'
    ) {
      throw new BadRequestException('Pick at least one contact');
    }
    await this.prisma.statusPrivacy.upsert({
      where: { userId },
      create: { userId, ...next },
      update: next,
    });
    return next;
  }

  async create(
    userId: string,
    dto: CreateStatusDto,
    file: Express.Multer.File | undefined,
  ): Promise<StatusItemView> {
    const orgId = await this.requireOrgId(userId);
    await this.purgeExpired();

    if (dto.clientId) {
      const existing = await this.prisma.userStatus.findFirst({
        where: { userId, clientId: dto.clientId },
        include: this.itemInclude(),
      });
      if (existing) {
        return this.toItemView(existing, userId, true, false);
      }
    }

    // Deleted statuses still count, so deleting one does not free a slot
    // for another post during the same day.
    const postedToday = await this.prisma.userStatus.count({
      where: {
        userId,
        createdAt: { gte: new Date(Date.now() - DAY_MS) },
      },
    });
    if (postedToday >= MAX_DAILY_ITEMS) {
      throw new BadRequestException(
        'You can post up to 10 statuses in a day. Deleted statuses still count toward this limit.',
      );
    }

    let source: { id: string; allowReshare: boolean; userId: string } | null =
      null;
    if (dto.sourceStatusId) {
      const original = await this.requireVisible(userId, dto.sourceStatusId);
      const mentioned = original.mentions.some(
        (m) => m.mentionedUserId === userId,
      );
      if (original.userId !== userId && !original.allowReshare && !mentioned) {
        throw new ForbiddenException('This status cannot be reshared');
      }
      source = original;
    }

    const text = (dto.text ?? '').trim().slice(0, MAX_TEXT);
    const caption = (dto.caption ?? '').trim().slice(0, MAX_TEXT);
    let kind: StatusKind = dto.kind ?? 'TEXT';
    let mediaFileKey: string | null = null;
    let mediaMime: string | null = null;
    let gifUrl: string | null = null;

    if (file) {
      this.assertUpload(file);
      const stored = await this.storage.storeUploadedFile(file);
      mediaFileKey = stored.fileKey;
      mediaMime = file.mimetype;
      kind = file.mimetype.toLowerCase().startsWith('video/')
        ? 'VIDEO'
        : 'IMAGE';
    } else if (dto.gifUrl) {
      gifUrl = this.assertGifUrl(dto.gifUrl);
      kind = 'GIF';
    } else if (source && dto.kind !== 'TEXT') {
      const original = await this.prisma.userStatus.findUnique({
        where: { id: source.id },
      });
      if (original) {
        mediaFileKey = original.mediaFileKey ?? original.imageFileKey;
        mediaMime = original.mediaMime;
        gifUrl = original.gifUrl;
        kind = original.kind;
      }
    }

    if (kind === 'TEXT' && !text) {
      throw new BadRequestException('Add words, a photo, a video, or a GIF');
    }
    if ((kind === 'IMAGE' || kind === 'VIDEO') && !mediaFileKey) {
      throw new BadRequestException('Attach a photo or video');
    }
    if (kind === 'GIF' && !gifUrl) {
      throw new BadRequestException('Pick a GIF');
    }

    const privacy = await this.getPrivacy(userId);
    const mode = (dto.audienceMode ?? privacy.mode) as StatusAudienceMode;
    const overrideIds = dto.audienceUserIds ?? privacy.audienceUserIds;
    const audienceUserIds = await this.snapshotAudience(
      userId,
      orgId,
      mode,
      overrideIds,
    );
    if (mode === 'ONLY_SHARE_WITH' && audienceUserIds.length === 0) {
      throw new BadRequestException('Pick at least one contact');
    }

    const mentionIds = await this.validMentions(
      userId,
      orgId,
      dto.mentionUserIds ?? [],
    );
    for (const id of mentionIds) {
      if (!audienceUserIds.includes(id)) audienceUserIds.push(id);
    }

    const now = new Date();
    const row = await this.prisma.userStatus.create({
      data: {
        userId,
        orgId,
        kind,
        text,
        caption,
        imageFileKey: kind === 'IMAGE' ? mediaFileKey : null,
        mediaFileKey,
        mediaMime,
        gifUrl,
        backgroundColor: dto.backgroundColor?.slice(0, 16) ?? null,
        fontStyle: dto.fontStyle?.slice(0, 32) ?? null,
        textAlign: dto.textAlign ?? 'center',
        overlaysJson: dto.overlaysJson ?? null,
        audienceMode: mode,
        audienceUserIds,
        allowReshare: dto.allowReshare ?? mentionIds.length > 0,
        sourceStatusId: source?.id ?? null,
        clientId: dto.clientId ?? null,
        createdAt: now,
        expiresAt: new Date(now.getTime() + TTL_MS),
        mentions: {
          create: mentionIds.map((mentionedUserId) => ({ mentionedUserId })),
        },
      },
      include: this.itemInclude(),
    });

    const recipients = new Set<string>([userId, ...audienceUserIds]);
    this.fanout(recipients, 'status.changed', orgId);
    void this.notifyNewStatus(row, recipients, mentionIds);

    return this.toItemView(row, userId, true, false);
  }

  /** Legacy single-slot upsert — now appends a new item instead of replacing. */
  async upsert(
    userId: string,
    textRaw: string | undefined,
    file: Express.Multer.File | undefined,
    _keepImage: boolean,
  ) {
    return this.create(
      userId,
      { text: textRaw, caption: textRaw },
      file,
    );
  }

  async getItem(viewerId: string, statusId: string): Promise<StatusItemView> {
    const row = await this.requireVisible(viewerId, statusId, true);
    const viewed = await this.hasViewed(viewerId, row.id);
    const privacy = await this.getPrivacy(row.userId);
    return this.toItemView(
      row,
      viewerId,
      viewed || row.userId === viewerId,
      privacy.hideReadReceipts && row.userId !== viewerId,
    );
  }

  async markViewed(viewerId: string, statusId: string) {
    const row = await this.requireVisible(viewerId, statusId);
    if (row.userId === viewerId) {
      return { ok: true as const, viewCount: await this.viewCount(row) };
    }
    const viewerPrivacy = await this.getPrivacy(viewerId);
    if (!viewerPrivacy.hideReadReceipts) {
      await this.prisma.statusView.upsert({
        where: {
          statusId_viewerId: { statusId: row.id, viewerId },
        },
        create: { statusId: row.id, viewerId },
        update: {},
      });
      this.realtime.publishToUser(row.userId, 'status.viewed', row.orgId);
    }
    return { ok: true as const, viewCount: await this.viewCount(row) };
  }

  async viewers(ownerId: string, statusId: string) {
    const row = await this.prisma.userStatus.findUnique({
      where: { id: statusId },
    });
    if (!row || row.userId !== ownerId) {
      throw new NotFoundException('Status not found');
    }
    const privacy = await this.getPrivacy(ownerId);
    if (privacy.hideReadReceipts) {
      return { hidden: true as const, viewers: [], viewCount: 0 };
    }
    const views = await this.prisma.statusView.findMany({
      where: { statusId, viewerId: { not: ownerId } },
      include: {
        viewer: {
          select: {
            id: true,
            name: true,
            avatarUrl: true,
            avatarFileKey: true,
          },
        },
      },
      orderBy: { viewedAt: 'desc' },
    });
    const visible = [];
    for (const view of views) {
      const theirPrivacy = await this.getPrivacy(view.viewerId);
      if (theirPrivacy.hideReadReceipts) continue;
      visible.push({
        userId: view.viewer.id,
        name: view.viewer.name,
        avatarUrl: view.viewer.avatarFileKey
          ? await this.signFile(view.viewer.avatarFileKey, ownerId)
          : view.viewer.avatarUrl,
        viewedAt: view.viewedAt.toISOString(),
      });
    }
    return { hidden: false as const, viewers: visible, viewCount: visible.length };
  }

  async react(userId: string, statusId: string, dto: StatusReactionDto) {
    const row = await this.requireVisible(userId, statusId);
    if (row.userId === userId) {
      throw new BadRequestException('You cannot react to your own status');
    }
    const emoji = dto.emoji.trim();
    if (!ALLOWED_REACTIONS.has(emoji)) {
      throw new BadRequestException('Unsupported reaction');
    }
    await this.prisma.statusReaction.upsert({
      where: { statusId_userId: { statusId, userId } },
      create: { statusId, userId, emoji },
      update: { emoji },
    });
    this.realtime.publishToUser(row.userId, 'status.reaction', row.orgId);
    this.realtime.publishToUser(userId, 'status.reaction', row.orgId);
    void this.notifyReaction(row, userId, emoji);
    return this.getItem(userId, statusId);
  }

  async unreact(userId: string, statusId: string) {
    const row = await this.requireVisible(userId, statusId);
    await this.prisma.statusReaction.deleteMany({
      where: { statusId, userId },
    });
    this.realtime.publishToUser(row.userId, 'status.reaction', row.orgId);
    return this.getItem(userId, statusId);
  }

  async reactionList(ownerId: string, statusId: string) {
    const row = await this.prisma.userStatus.findUnique({
      where: { id: statusId },
    });
    if (!row || row.userId !== ownerId) {
      throw new NotFoundException('Status not found');
    }
    const reactions = await this.prisma.statusReaction.findMany({
      where: { statusId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            avatarUrl: true,
            avatarFileKey: true,
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
    const out = [];
    for (const reaction of reactions) {
      out.push({
        userId: reaction.user.id,
        name: reaction.user.name,
        emoji: reaction.emoji,
        avatarUrl: reaction.user.avatarFileKey
          ? await this.signFile(reaction.user.avatarFileKey, ownerId)
          : reaction.user.avatarUrl,
        at: reaction.updatedAt.toISOString(),
      });
    }
    return out;
  }

  async reply(userId: string, statusId: string, dto: StatusReplyDto) {
    const row = await this.requireVisible(userId, statusId);
    if (row.userId === userId) {
      throw new BadRequestException('You cannot reply to your own status');
    }
    const text = dto.text.trim();
    if (!text) throw new BadRequestException('Reply cannot be empty');
    const profile = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { name: true },
    });
    const preview =
      row.caption ||
      row.text ||
      (row.kind === 'VIDEO'
        ? 'Video'
        : row.kind === 'GIF'
          ? 'GIF'
          : row.kind === 'IMAGE'
            ? 'Photo'
            : 'Status');
    const channelKey = this.chat.dmChannelKey(userId, row.userId);
    const body = `↩ Status: ${preview.slice(0, 80)}\n${text}`;
    const { orgId, message } = await this.chat.createMessage(
      userId,
      profile?.name?.trim() || 'Someone',
      { channelKey, text: body, allowPlaintext: true },
    );
    this.chatGateway.broadcastNewMessage(orgId, channelKey, message);
    await this.prisma.statusReply.create({
      data: {
        statusId,
        fromUserId: userId,
        messageId: typeof message.id === 'string' ? message.id : null,
        text,
      },
    });
    this.realtime.publishToUser(row.userId, 'status.reply', row.orgId);
    void this.notifyReply(row, userId, text);
    return { ok: true as const, channelKey, messageId: message.id };
  }

  async mute(userId: string, mutedUserId: string) {
    await this.requireOrgId(userId);
    if (userId === mutedUserId) {
      throw new BadRequestException('You cannot mute yourself');
    }
    await this.prisma.statusMute.upsert({
      where: { userId_mutedUserId: { userId, mutedUserId } },
      create: { userId, mutedUserId },
      update: {},
    });
    return { ok: true as const };
  }

  async unmute(userId: string, mutedUserId: string) {
    await this.prisma.statusMute.deleteMany({
      where: { userId, mutedUserId },
    });
    return { ok: true as const };
  }

  async report(userId: string, statusId: string, reasonRaw: string) {
    const row = await this.requireVisible(userId, statusId);
    if (row.userId === userId) {
      throw new BadRequestException('You cannot report your own status');
    }
    const reason = reasonRaw.trim();
    if (reason.length < 3) {
      throw new BadRequestException('Please describe why you are reporting');
    }
    await this.prisma.statusReport.upsert({
      where: { statusId_reporterId: { statusId, reporterId: userId } },
      create: {
        statusId,
        reporterId: userId,
        reason: reason.slice(0, 500),
      },
      update: { reason: reason.slice(0, 500) },
    });
    await this.prisma.userReport.create({
      data: {
        reporterId: userId,
        reportedId: row.userId,
        reason: `Status: ${reason}`.slice(0, 500),
      },
    });
    return { ok: true as const };
  }

  async deleteOne(userId: string, statusId: string) {
    const row = await this.prisma.userStatus.findUnique({
      where: { id: statusId },
      include: { mentions: { select: { mentionedUserId: true } } },
    });
    if (!row || row.userId !== userId) {
      throw new NotFoundException('Status not found');
    }
    if (!row.deletedAt) {
      await this.prisma.userStatus.update({
        where: { id: statusId },
        data: { deletedAt: new Date() },
      });
    }
    const recipients = new Set<string>([
      userId,
      ...row.audienceUserIds,
      ...row.mentions.map((m) => m.mentionedUserId),
    ]);
    this.fanout(recipients, 'status.deleted', row.orgId);
    return { ok: true as const };
  }

  async clear(userId: string): Promise<{ ok: true }> {
    await this.requireOrgId(userId);
    const live = await this.prisma.userStatus.findMany({
      where: { userId, deletedAt: null, expiresAt: { gt: new Date() } },
      include: { mentions: { select: { mentionedUserId: true } } },
    });
    if (live.length) {
      await this.prisma.userStatus.updateMany({
        where: { id: { in: live.map((r) => r.id) } },
        data: { deletedAt: new Date() },
      });
      const recipients = new Set<string>([userId]);
      for (const row of live) {
        for (const id of row.audienceUserIds) recipients.add(id);
        for (const m of row.mentions) recipients.add(m.mentionedUserId);
      }
      this.fanout(recipients, 'status.deleted', live[0].orgId);
    }
    return { ok: true };
  }

  async archive(userId: string) {
    await this.requireOrgId(userId);
    const since = new Date(Date.now() - ARCHIVE_MS);
    const rows = await this.prisma.userStatus.findMany({
      where: {
        userId,
        OR: [
          { deletedAt: { gte: since } },
          { deletedAt: null, expiresAt: { lte: new Date(), gte: since } },
        ],
      },
      include: this.itemInclude(),
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const items = [];
    for (const row of rows) {
      items.push(await this.toItemView(row, userId, true, false));
    }
    return items;
  }

  async purgeExpired(): Promise<void> {
    const cutoff = new Date(Date.now() - ARCHIVE_MS);
    const stale = await this.prisma.userStatus.findMany({
      where: {
        OR: [
          { expiresAt: { lte: cutoff } },
          { deletedAt: { lte: cutoff } },
        ],
      },
      select: { id: true, mediaFileKey: true, imageFileKey: true },
    });
    if (!stale.length) return;
    await this.prisma.userStatus.deleteMany({
      where: { id: { in: stale.map((r) => r.id) } },
    });
    const keys = new Set<string>();
    for (const row of stale) {
      if (row.mediaFileKey) keys.add(row.mediaFileKey);
      if (row.imageFileKey) keys.add(row.imageFileKey);
    }
    await Promise.all(
      [...keys].map((key) =>
        this.storage.deleteFile(key).catch(() => undefined),
      ),
    );
  }

  private itemInclude() {
    return {
      user: {
        select: {
          id: true,
          name: true,
          avatarUrl: true,
          avatarFileKey: true,
        },
      },
      views: { select: { viewerId: true } },
      reactions: { select: { userId: true, emoji: true } },
      mentions: {
        include: {
          mentionedUser: { select: { id: true, name: true } },
        },
      },
    } as const;
  }

  private async requireVisible(
    viewerId: string,
    statusId: string,
    allowOwnerArchive = false,
  ) {
    await this.purgeExpired();
    const row = await this.prisma.userStatus.findUnique({
      where: { id: statusId },
      include: this.itemInclude(),
    });
    if (!row) throw new NotFoundException('Status not found');
    const allowed = await viewerMaySeeStatus(this.prisma, viewerId, row, {
      allowOwnerArchive,
    });
    if (!allowed) throw new NotFoundException('Status not found');
    if (!statusIsLive(row) && row.userId !== viewerId) {
      throw new NotFoundException('Status not found');
    }
    return row;
  }

  private async snapshotAudience(
    userId: string,
    orgId: string,
    mode: StatusAudienceMode,
    selected: string[],
  ): Promise<string[]> {
    const members = await orgMemberIdSet(this.prisma, orgId);
    members.delete(userId);
    const blocked = await this.blockedIds(userId);
    for (const id of blocked) members.delete(id);
    const selectedSet = new Set(
      selected.filter((id) => members.has(id) && id !== userId),
    );
    if (mode === 'ONLY_SHARE_WITH') return [...selectedSet];
    if (mode === 'CONTACTS_EXCEPT') {
      return [...members].filter((id) => !selectedSet.has(id));
    }
    return [...members];
  }

  private async validMentions(
    userId: string,
    orgId: string,
    ids: string[],
  ): Promise<string[]> {
    const members = await orgMemberIdSet(this.prisma, orgId);
    const blocked = await this.blockedIds(userId);
    const unique = [...new Set(ids)];
    const out: string[] = [];
    for (const id of unique) {
      if (id === userId) continue;
      if (!members.has(id)) {
        throw new BadRequestException('You can only mention people in your org');
      }
      if (blocked.has(id)) continue;
      const target = await this.prisma.user.findUnique({
        where: { id },
        select: { id: true, deactivatedAt: true },
      });
      if (!target || target.deactivatedAt) continue;
      out.push(id);
    }
    return out;
  }

  private async blockedIds(userId: string): Promise<Set<string>> {
    const rows = await this.prisma.userBlock.findMany({
      where: {
        OR: [{ blockerId: userId }, { blockedId: userId }],
      },
      select: { blockerId: true, blockedId: true },
    });
    const ids = new Set<string>();
    for (const row of rows) {
      ids.add(row.blockerId === userId ? row.blockedId : row.blockerId);
    }
    return ids;
  }

  private assertUpload(file: Express.Multer.File) {
    const mime = file.mimetype.toLowerCase();
    if (mime === 'image/svg+xml') {
      throw new BadRequestException('Status cannot include SVG files');
    }
    if (mime.startsWith('image/')) {
      if ((file.size ?? file.buffer?.length ?? 0) > MAX_IMAGE_BYTES) {
        throw new BadRequestException('Status photos must be 8 MB or smaller');
      }
      return;
    }
    if (mime.startsWith('video/')) {
      if ((file.size ?? file.buffer?.length ?? 0) >= MAX_VIDEO_BYTES) {
        throw new BadRequestException('Status videos must be under 5 MB');
      }
      return;
    }
    throw new BadRequestException('Status can include a photo or video');
  }

  private assertGifUrl(raw: string): string {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new BadRequestException('Invalid GIF URL');
    }
    if (url.protocol !== 'https:' || !GIPHY_HOST.test(url.hostname)) {
      throw new BadRequestException('GIF must come from Giphy');
    }
    return url.toString();
  }

  private async groupBundles(
    rows: Array<
      Parameters<StatusService['toItemView']>[0] & {
        user: {
          id: string;
          name: string;
          avatarUrl: string | null;
          avatarFileKey: string | null;
        };
      }
    >,
    viewerId: string,
    viewedIds: Set<string>,
    muted: Set<string>,
    viewerHidesReceipts: boolean,
  ): Promise<StatusBundleView[]> {
    const byUser = new Map<string, typeof rows>();
    for (const row of rows) {
      const list = byUser.get(row.userId) ?? [];
      list.push(row);
      byUser.set(row.userId, list);
    }
    const bundles: StatusBundleView[] = [];
    for (const [userId, items] of byUser) {
      const first = items[0];
      const views: StatusItemView[] = [];
      for (const item of items) {
        const viewed =
          item.userId === viewerId || viewedIds.has(item.id);
        views.push(
          await this.toItemView(
            item,
            viewerId,
            viewed,
            viewerHidesReceipts && item.userId !== viewerId,
          ),
        );
      }
      const avatarUrl = first.user.avatarFileKey
        ? await this.signFile(first.user.avatarFileKey, viewerId)
        : first.user.avatarUrl;
      const latestAt = items[items.length - 1].createdAt.toISOString();
      bundles.push({
        userId,
        name: first.user.name,
        avatarUrl,
        items: views,
        latestAt,
        allViewed: views.every((v) => v.viewed),
        muted: muted.has(userId),
        mine: userId === viewerId,
      });
    }
    return bundles;
  }

  private async toItemView(
    row: {
      id: string;
      userId: string;
      kind: StatusKind;
      text: string;
      caption: string;
      mediaFileKey: string | null;
      imageFileKey: string | null;
      gifUrl: string | null;
      backgroundColor: string | null;
      fontStyle: string | null;
      textAlign: string | null;
      overlaysJson: string | null;
      createdAt: Date;
      expiresAt: Date;
      allowReshare: boolean;
      sourceStatusId: string | null;
      views: Array<{ viewerId: string }>;
      reactions: Array<{ userId: string; emoji: string }>;
      mentions: Array<{
        mentionedUserId: string;
        mentionedUser: { id: string; name: string };
      }>;
    },
    viewerId: string,
    viewed: boolean,
    hideCounts: boolean,
  ): Promise<StatusItemView> {
    const fileKey = row.mediaFileKey ?? row.imageFileKey;
    const counts = new Map<string, number>();
    for (const reaction of row.reactions) {
      counts.set(reaction.emoji, (counts.get(reaction.emoji) ?? 0) + 1);
    }
    const owner = row.userId === viewerId;
    const uniqueViewers = row.views.filter((v) => v.viewerId !== row.userId);
    return {
      id: row.id,
      userId: row.userId,
      kind: row.kind,
      text: row.text,
      caption: row.caption,
      mediaUrl: fileKey ? await this.signFile(fileKey, viewerId) : null,
      gifUrl: row.gifUrl,
      backgroundColor: row.backgroundColor,
      fontStyle: row.fontStyle,
      textAlign: row.textAlign,
      overlaysJson: row.overlaysJson,
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      viewed,
      viewCount: owner && !hideCounts ? uniqueViewers.length : owner ? uniqueViewers.length : null,
      myReaction:
        row.reactions.find((r) => r.userId === viewerId)?.emoji ?? null,
      reactions: [...counts.entries()].map(([emoji, count]) => ({
        emoji,
        count,
      })),
      mentions: row.mentions.map((m) => ({
        userId: m.mentionedUser.id,
        name: m.mentionedUser.name,
      })),
      allowReshare: row.allowReshare,
      sourceStatusId: row.sourceStatusId,
      mine: owner,
    };
  }

  private async viewCount(row: {
    id: string;
    userId: string;
  }): Promise<number> {
    return this.prisma.statusView.count({
      where: { statusId: row.id, viewerId: { not: row.userId } },
    });
  }

  private async hasViewed(viewerId: string, statusId: string) {
    const row = await this.prisma.statusView.findUnique({
      where: { statusId_viewerId: { statusId, viewerId } },
    });
    return !!row;
  }

  private fanout(
    userIds: Set<string>,
    type: 'status.changed' | 'status.deleted' | 'status.viewed' | 'status.reaction' | 'status.reply',
    orgId: string,
  ) {
    for (const id of userIds) {
      this.realtime.publishToUser(id, type, orgId);
    }
  }

  private async notifyNewStatus(
    row: { id: string; userId: string; orgId: string; text: string; caption: string; kind: StatusKind },
    recipients: Set<string>,
    mentionIds: string[],
  ) {
    const owner = await this.prisma.user.findUnique({
      where: { id: row.userId },
      select: { name: true },
    });
    const mutedBy = await this.prisma.statusMute.findMany({
      where: { mutedUserId: row.userId },
      select: { userId: true },
    });
    const muted = new Set(mutedBy.map((m) => m.userId));
    const mentionSet = new Set(mentionIds);
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...recipients].filter((id) => id !== row.userId) } },
      select: { id: true, expoPushToken: true },
    });
    const messages: PushMessage[] = [];
    for (const user of users) {
      if (muted.has(user.id)) continue;
      const privacy = await this.getPrivacy(user.id);
      const mentioned = mentionSet.has(user.id);
      if (mentioned && !privacy.notifyMentions) continue;
      if (!mentioned && !privacy.notifyNewStatus) continue;
      const tokens = this.push.tokensFor(user.expoPushToken);
      for (const to of tokens) {
        messages.push({
          to,
          title: mentioned
            ? `${owner?.name ?? 'Someone'} mentioned you in a status`
            : `${owner?.name ?? 'Someone'} added a status`,
          body:
            (row.caption || row.text || row.kind).toString().slice(0, 80) ||
            'Tap to view',
          data: { type: mentioned ? 'status.mention' : 'status.new', statusId: row.id },
          collapseId: `status-${row.userId}`,
        });
      }
    }
    await this.push.send(messages);
  }

  private async notifyReaction(
    row: { id: string; userId: string },
    fromUserId: string,
    emoji: string,
  ) {
    const privacy = await this.getPrivacy(row.userId);
    if (!privacy.notifyReactions) return;
    const [owner, from] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: row.userId },
        select: { expoPushToken: true },
      }),
      this.prisma.user.findUnique({
        where: { id: fromUserId },
        select: { name: true },
      }),
    ]);
    const tokens = this.push.tokensFor(owner?.expoPushToken);
    await this.push.send(
      tokens.map((to) => ({
        to,
        title: `${from?.name ?? 'Someone'} reacted to your status`,
        body: emoji,
        data: { type: 'status.reaction', statusId: row.id },
        collapseId: `status-react-${row.id}`,
      })),
    );
  }

  private async notifyReply(
    row: { id: string; userId: string },
    fromUserId: string,
    text: string,
  ) {
    const privacy = await this.getPrivacy(row.userId);
    if (!privacy.notifyReplies) return;
    const [owner, from] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: row.userId },
        select: { expoPushToken: true },
      }),
      this.prisma.user.findUnique({
        where: { id: fromUserId },
        select: { name: true },
      }),
    ]);
    const tokens = this.push.tokensFor(owner?.expoPushToken);
    await this.push.send(
      tokens.map((to) => ({
        to,
        title: `${from?.name ?? 'Someone'} replied to your status`,
        body: text.slice(0, 80),
        data: { type: 'status.reply', statusId: row.id },
        collapseId: `status-reply-${row.id}`,
      })),
    );
  }

  private async requireOrgId(userId: string): Promise<string> {
    const [roster, guild] = await Promise.all([
      this.prisma.membership.findUnique({
        where: { userId },
        select: { orgId: true },
      }),
      this.prisma.guildMembership.findUnique({
        where: { userId },
        select: { orgId: true },
      }),
    ]);
    const orgId = roster?.orgId ?? guild?.orgId;
    if (!orgId) {
      throw new ForbiddenException('Join an org to use Status');
    }
    return orgId;
  }

  private async signFile(fileKey: string, viewerId: string): Promise<string> {
    const token = await this.jwtService.signAsync(
      { sub: viewerId, fileKey, purpose: 'media-file' },
      { expiresIn: '7d' },
    );
    return `/media/files/${encodeURIComponent(fileKey)}?token=${token}`;
  }
}
