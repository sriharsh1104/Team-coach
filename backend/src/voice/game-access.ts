import { GamesService } from '../games/games.service';

/** Small by design — a handful of players plus whoever's watching, not a crowd. */
export const GAME_VOICE_MAX_PARTICIPANTS = 8;

/**
 * Game voice is open to whoever is currently a player OR a spectator of
 * that one live Games room — nothing else to check, no moderation tier.
 * Always self-hosted (mediasoup), regardless of whether this org's team/
 * guild voice is configured as hosted (LiveKit) or self-hosted.
 */
export function resolveGameAccess(
  games: GamesService,
  userId: string,
  gameRoomId: string | undefined,
): { orgId: string; roomKey: string } {
  if (!gameRoomId) throw new Error('No game room given');
  const room = games.roomViewById(gameRoomId);
  if (!room) throw new Error('That game room is gone');
  const inRoom =
    room.players.some((p) => p.userId === userId) ||
    room.spectators.some((s) => s.userId === userId);
  if (!inRoom) throw new Error('You are not in this game');
  return { orgId: room.orgId, roomKey: `game:${gameRoomId}` };
}
