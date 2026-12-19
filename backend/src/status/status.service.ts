import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { MediaStorageService } from '../media/media-storage.service';

const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_TEXT = 140;

export type StatusView = {
  userId: string;
  name: string;
  avatarUrl: string | null;
  text: string;
  imageUrl: string | null;
  createdAt: string;
  expiresAt: string;
  mine: boolean;
};

@Injectable()
export class StatusService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MediaStorageService,
    private readonly jwtService: JwtService,
  ) {}

  async list(viewerId: string): Promise<{ mine: StatusView | null; others: StatusView[] }> {
    const orgId = await this.requireOrgId(viewerId);
    await this.purgeExpired();
    // Visible to everyone currently in the same org (roster + guild), even if
    // a status row still has a stale orgId from an earlier seat.
    const memberIds = await this.orgMemberIds(orgId, viewerId);
    const rows = await this.prisma.userStatus.findMany({
      where: {
        userId: { in: memberIds },
        expiresAt: { gt: new Date() },
      },
      include: {
        user: {
          select: { id: true, name: true, avatarUrl: true, avatarFileKey: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const views = await Promise.all(
      rows.map((row) => this.toView(row, viewerId)),
    );
    return {
      mine: views.find((v) => v.mine) ?? null,
      others: views.filter((v) => !v.mine),
    };
  }

  async upsert(
    userId: string,
    textRaw: string | undefined,
    file: Express.Multer.File | undefined,
    keepImage: boolean,
  ): Promise<StatusView> {
    const orgId = await this.requireOrgId(userId);
    await this.purgeExpired();

    if (file && !file.mimetype.toLowerCase().startsWith('image/')) {
      throw new BadRequestException('Status can only include an image');
    }
    if (file && file.mimetype.toLowerCase() === 'image/svg+xml') {
      throw new BadRequestException('Status can only include an image');
    }

    const text = (textRaw ?? '').trim().slice(0, MAX_TEXT);
    const existing = await this.prisma.userStatus.findUnique({
      where: { userId },
    });

    let imageFileKey = keepImage ? existing?.imageFileKey ?? null : null;
    if (file) {
      const stored = await this.storage.storeUploadedFile(file);
      if (existing?.imageFileKey && existing.imageFileKey !== stored.fileKey) {
        await this.storage.deleteFile(existing.imageFileKey).catch(() => undefined);
      }
      imageFileKey = stored.fileKey;
    } else if (!keepImage && existing?.imageFileKey) {
      await this.storage.deleteFile(existing.imageFileKey).catch(() => undefined);
      imageFileKey = null;
    }

    if (!text && !imageFileKey) {
      throw new BadRequestException('Add words or an image');
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + TTL_MS);
    const row = await this.prisma.userStatus.upsert({
      where: { userId },
      create: {
        userId,
        orgId,
        text,
        imageFileKey,
        createdAt: now,
        expiresAt,
      },
      update: {
        orgId,
        text,
        imageFileKey,
        createdAt: now,
        expiresAt,
      },
      include: {
        user: {
          select: { id: true, name: true, avatarUrl: true, avatarFileKey: true },
        },
      },
    });
    return this.toView(row, userId);
  }

  async clear(userId: string): Promise<{ ok: true }> {
    await this.requireOrgId(userId);
    const existing = await this.prisma.userStatus.findUnique({
      where: { userId },
    });
    if (existing) {
      await this.prisma.userStatus.delete({ where: { userId } });
      if (existing.imageFileKey) {
        await this.storage.deleteFile(existing.imageFileKey).catch(() => undefined);
      }
    }
    return { ok: true };
  }

  /** Drop every expired status and its stored image. */
  async purgeExpired(): Promise<void> {
    const expired = await this.prisma.userStatus.findMany({
      where: { expiresAt: { lte: new Date() } },
      select: { id: true, imageFileKey: true },
    });
    if (!expired.length) return;
    await this.prisma.userStatus.deleteMany({
      where: { id: { in: expired.map((r) => r.id) } },
    });
    await Promise.all(
      expired
        .filter((r) => r.imageFileKey)
        .map((r) =>
          this.storage.deleteFile(r.imageFileKey as string).catch(() => undefined),
        ),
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

  private async orgMemberIds(orgId: string, viewerId: string): Promise<string[]> {
    const [roster, guild] = await Promise.all([
      this.prisma.membership.findMany({
        where: { orgId },
        select: { userId: true },
      }),
      this.prisma.guildMembership.findMany({
        where: { orgId },
        select: { userId: true },
      }),
    ]);
    const ids = new Set<string>([viewerId]);
    for (const row of roster) ids.add(row.userId);
    for (const row of guild) ids.add(row.userId);
    return [...ids];
  }

  private async signFile(fileKey: string, viewerId: string): Promise<string> {
    const token = await this.jwtService.signAsync(
      { sub: viewerId, fileKey, purpose: 'media-file' },
      { expiresIn: '7d' },
    );
    return `/media/files/${encodeURIComponent(fileKey)}?token=${token}`;
  }

  private async toView(
    row: {
      userId: string;
      text: string;
      imageFileKey: string | null;
      createdAt: Date;
      expiresAt: Date;
      user: {
        id: string;
        name: string;
        avatarUrl: string | null;
        avatarFileKey: string | null;
      };
    },
    viewerId: string,
  ): Promise<StatusView> {
    const avatarUrl = row.user.avatarFileKey
      ? await this.signFile(row.user.avatarFileKey, viewerId)
      : row.user.avatarUrl;
    return {
      userId: row.userId,
      name: row.user.name,
      avatarUrl,
      text: row.text,
      imageUrl: row.imageFileKey
        ? await this.signFile(row.imageFileKey, viewerId)
        : null,
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      mine: row.userId === viewerId,
    };
  }
}
