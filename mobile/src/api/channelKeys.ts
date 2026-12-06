/**
 * Mirrors backend/src/chat/chat.service.ts's channel-key vocabulary so the
 * client recognizes game-scoped group chats (`team:BGMI`, `guild:BGMI`, …)
 * and the cross-game `organization` room as group chats, not DMs.
 */
export const ORG_CHANNEL = 'org';
export const GUILD_CHANNEL = 'guild';
export const ORGANIZATION_CHANNEL = 'organization';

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

/** Sorted DM key so either side resolves the same room (matches backend). */
export function dmChannelKey(userA: string, userB: string): string {
  const [a, b] = [userA, userB].sort();
  return `dm:${a}:${b}`;
}
