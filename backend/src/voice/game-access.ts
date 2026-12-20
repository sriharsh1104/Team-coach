import { GamesService } from '../games/games.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Game voice holds the players of one match plus the guild members watching
 * it, so it uses the same capacity as guild voice.
 */
export const GAME_VOICE_MAX_PARTICIPANTS = 50;

/**
 * Game voice stays in its own room (`game:${roomId}`), separate from team
 * voice. Team voice only accepts the esports roster, and guild-only members
 * cannot all be added to that roster.
 *
 * Access follows the guild: anyone with a roster seat or a guild seat in the
 * organization that owns this game room may join, including people who are
 * watching the match rather than playing.
 *
 * Always self-hosted (mediasoup), regardless of whether this org's team/
 * guild voice is configured as hosted (LiveKit) or self-hosted.
 */
export async function resolveGameAccess(
  games: GamesService,
  prisma: PrismaService,
  userId: string,
  gameRoomId: string | undefined,
): Promise<{ orgId: string; roomKey: string }> {
  if (!gameRoomId) throw new Error('No game room given');
  const room = games.roomViewById(gameRoomId);
  if (!room) throw new Error('That game room is gone');

  const inRoom =
    room.players.some((p) => p.userId === userId) ||
    room.spectators.some((s) => s.userId === userId);

  if (!inRoom) {
    const [roster, guild] = await Promise.all([
      prisma.membership.findFirst({
        where: { userId, orgId: room.orgId },
        select: { id: true },
      }),
      prisma.guildMembership.findFirst({
        where: { userId, orgId: room.orgId },
        select: { id: true },
      }),
    ]);
    if (!roster && !guild) {
      throw new Error('You are not part of this guild');
    }
  }

  return { orgId: room.orgId, roomKey: `game:${gameRoomId}` };
}
