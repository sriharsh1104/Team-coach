import {
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** Pair room name — sorted ids so both sides derive the same key. */
export function directRoomName(a: string, b: string) {
  return `direct:${[a, b].sort().join(':')}`;
}

export type DirectRoomAccess = {
  kind: 'direct';
  /** Shared guild id — used for occupancy SSE audience, not as the SFU key. */
  orgId: string;
  roomName: string;
  canModerate: false;
  isOwner: false;
};

/**
 * Both people must hold `canDirectVoice` and share the same guild.
 * Peer-side failures share one message so callers cannot probe ids/guilds.
 */
export async function resolveDirectRoomAccess(
  prisma: PrismaService,
  userId: string,
  peerId: string | undefined,
): Promise<DirectRoomAccess> {
  if (!peerId) {
    throw new BadRequestException('Pick who you want to call');
  }
  if (peerId === userId) {
    throw new BadRequestException('You cannot call yourself');
  }
  const select = {
    canDirectVoice: true,
    guildMemberships: { select: { orgId: true }, take: 1 },
  };
  const [me, peer] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select }),
    prisma.user.findUnique({ where: { id: peerId }, select }),
  ]);
  if (!me?.canDirectVoice) {
    throw new ForbiddenException('Direct voice is not enabled for you');
  }
  const myGuildId = me.guildMemberships[0]?.orgId ?? null;
  if (!myGuildId) {
    throw new ForbiddenException('Join a guild to use 1-on-1 voice');
  }
  const peerGuildId = peer?.guildMemberships[0]?.orgId ?? null;
  if (!peer?.canDirectVoice || peerGuildId !== myGuildId) {
    throw new ForbiddenException('Direct voice is not available with them');
  }
  return {
    kind: 'direct',
    orgId: myGuildId,
    roomName: directRoomName(userId, peerId),
    canModerate: false,
    isOwner: false,
  };
}
