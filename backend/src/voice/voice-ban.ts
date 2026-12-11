import { PrismaService } from '../prisma/prisma.service';

/** Rooms an org owner can ban someone from. 1-on-1 and game rooms have no owner. */
export const VOICE_BAN_ROOMS = ['team', 'guild'] as const;
export type VoiceBanRoom = (typeof VOICE_BAN_ROOMS)[number];

export const VOICE_BANNED_MESSAGE =
  'You have been banned from this voice channel by the org owner.';

export function isVoiceBanRoom(room: unknown): room is VoiceBanRoom {
  return room === 'team' || room === 'guild';
}

/** True when this person is banned from `room` of `orgId`. */
export async function isVoiceBanned(
  prisma: PrismaService,
  orgId: string,
  room: VoiceBanRoom,
  userId: string,
): Promise<boolean> {
  const ban = await prisma.voiceBan.findUnique({
    where: { orgId_room_userId: { orgId, room, userId } },
    select: { id: true },
  });
  return !!ban;
}

/** Throws if banned — shared by the HTTP config route and the voice socket. */
export async function assertNotVoiceBanned(
  prisma: PrismaService,
  orgId: string,
  room: VoiceBanRoom,
  userId: string,
): Promise<void> {
  if (await isVoiceBanned(prisma, orgId, room, userId)) {
    throw new Error(VOICE_BANNED_MESSAGE);
  }
}
