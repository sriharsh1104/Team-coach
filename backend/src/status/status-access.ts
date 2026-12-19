import { PrismaService } from '../prisma/prisma.service';

export type StatusAccessRow = {
  id: string;
  userId: string;
  orgId: string;
  expiresAt: Date;
  deletedAt: Date | null;
  audienceMode: string;
  audienceUserIds: string[];
  mentions?: Array<{ mentionedUserId: string }>;
};

export async function viewerOrgIds(
  prisma: PrismaService,
  userId: string,
): Promise<Set<string>> {
  const [roster, guild] = await Promise.all([
    prisma.membership.findMany({
      where: { userId },
      select: { orgId: true },
    }),
    prisma.guildMembership.findMany({
      where: { userId },
      select: { orgId: true },
    }),
  ]);
  return new Set([...roster, ...guild].map((row) => row.orgId));
}

export async function isBlockedPair(
  prisma: PrismaService,
  a: string,
  b: string,
): Promise<boolean> {
  if (a === b) return false;
  const row = await prisma.userBlock.findFirst({
    where: {
      OR: [
        { blockerId: a, blockedId: b },
        { blockerId: b, blockedId: a },
      ],
    },
    select: { id: true },
  });
  return !!row;
}

export async function orgMemberIdSet(
  prisma: PrismaService,
  orgId: string,
): Promise<Set<string>> {
  const [roster, guild] = await Promise.all([
    prisma.membership.findMany({
      where: { orgId },
      select: { userId: true },
    }),
    prisma.guildMembership.findMany({
      where: { orgId },
      select: { userId: true },
    }),
  ]);
  const ids = new Set<string>();
  for (const row of roster) ids.add(row.userId);
  for (const row of guild) ids.add(row.userId);
  return ids;
}

/** Live, not deleted, and not past expiry. */
export function statusIsLive(row: {
  expiresAt: Date;
  deletedAt: Date | null;
}, now = new Date()): boolean {
  return !row.deletedAt && row.expiresAt.getTime() > now.getTime();
}

/**
 * Owner archive window: expired/deleted items stay readable to the owner
 * for 7 days after they left the live feed.
 */
export function statusInOwnerArchive(
  row: { expiresAt: Date; deletedAt: Date | null; createdAt?: Date },
  now = new Date(),
): boolean {
  const ARCHIVE_MS = 7 * 24 * 60 * 60 * 1000;
  const goneAt = row.deletedAt ?? row.expiresAt;
  return now.getTime() - goneAt.getTime() <= ARCHIVE_MS;
}

export async function viewerMaySeeStatus(
  prisma: PrismaService,
  viewerId: string,
  row: StatusAccessRow,
  opts?: { allowOwnerArchive?: boolean },
): Promise<boolean> {
  const live = statusIsLive(row);
  if (!live) {
    if (!(opts?.allowOwnerArchive && row.userId === viewerId)) return false;
    if (!statusInOwnerArchive(row)) return false;
  }

  if (row.userId === viewerId) return true;

  if (await isBlockedPair(prisma, viewerId, row.userId)) return false;

  const orgs = await viewerOrgIds(prisma, viewerId);
  if (!orgs.has(row.orgId)) return false;

  const members = await orgMemberIdSet(prisma, row.orgId);
  if (!members.has(viewerId) || !members.has(row.userId)) return false;

  const mentioned = (row.mentions ?? []).some(
    (m) => m.mentionedUserId === viewerId,
  );
  if (mentioned) return true;

  // Legacy rows published before audience snapshots: treat as My Contacts.
  if (
    row.audienceUserIds.length === 0 &&
    (row.audienceMode === 'CONTACTS' || !row.audienceMode)
  ) {
    return true;
  }

  return row.audienceUserIds.includes(viewerId);
}

export async function viewerMayDownloadStatusMedia(
  prisma: PrismaService,
  viewerId: string,
  fileKey: string,
): Promise<boolean | null> {
  const status = await prisma.userStatus.findFirst({
    where: {
      OR: [{ mediaFileKey: fileKey }, { imageFileKey: fileKey }],
    },
    include: { mentions: { select: { mentionedUserId: true } } },
    orderBy: { createdAt: 'desc' },
  });
  if (!status) return null;
  return viewerMaySeeStatus(prisma, viewerId, status, {
    allowOwnerArchive: true,
  });
}
