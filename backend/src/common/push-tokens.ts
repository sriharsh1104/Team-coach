/** One user may keep several Expo tokens (one per device). Stored pipe-separated. */
export const PUSH_TOKEN_SEP = '|';
export const PUSH_PLATFORM_SEP = '~';
export const MAX_PUSH_TOKENS_PER_USER = 5;

export type PushPlatform = 'ios' | 'android';

export function barePushToken(entry: string): string {
  return entry.replace(/~(ios|android)$/i, '').trim();
}

export function pushTokenPlatform(
  entry: string,
): PushPlatform | null {
  const match = entry.trim().match(/~(ios|android)$/i);
  if (!match) return null;
  return match[1].toLowerCase() as PushPlatform;
}

export function encodePushToken(
  token: string,
  platform?: string | null,
): string {
  const bare = barePushToken(token);
  if (platform === 'ios' || platform === 'android') {
    return `${bare}${PUSH_PLATFORM_SEP}${platform}`;
  }
  return bare;
}

/** Stored entries, including an optional `~android` / `~ios` suffix. */
export function parsePushEntries(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(PUSH_TOKEN_SEP)
    .map((t) => t.trim())
    .filter(Boolean);
}

export function parsePushTokens(raw: string | null | undefined): string[] {
  return parsePushEntries(raw).map(barePushToken).filter(Boolean);
}

/** Newest token first; drop duplicates; cap list length. */
export function mergePushToken(
  existing: string | null | undefined,
  next: string,
): string {
  const nextBare = barePushToken(next);
  const rest = parsePushEntries(existing).filter(
    (t) => barePushToken(t) !== nextBare,
  );
  return [next, ...rest]
    .slice(0, MAX_PUSH_TOKENS_PER_USER)
    .join(PUSH_TOKEN_SEP);
}

export function removePushToken(
  existing: string | null | undefined,
  dead: string,
): string | null {
  const deadBare = barePushToken(dead);
  const next = parsePushEntries(existing).filter(
    (t) => barePushToken(t) !== deadBare,
  );
  return next.length ? next.join(PUSH_TOKEN_SEP) : null;
}
