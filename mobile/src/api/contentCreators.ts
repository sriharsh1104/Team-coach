import { apiClient } from './client';

export type PlatformLiveStats = {
  totalSessions: number;
  totalMinutes: number;
};

export type ContentCreatorStats = {
  /** Wall-clock sessions (OR time — multi-platform counts once). */
  totalSessions: number;
  /** Wall-clock minutes live. */
  totalMinutes: number;
  /** Minutes per day they actually went live, not per calendar day since joining. */
  avgMinutesPerDay: number;
  /** Per destination — multi-platform streams credit the full duration to each. */
  perPlatform?: {
    youtube: PlatformLiveStats;
    twitch: PlatformLiveStats;
    kick: PlatformLiveStats;
  };
};

export type ContentCreatorRow = {
  id: string;
  userId: string;
  name: string;
  avatarUrl: string | null;
  /** Esports titles tagged for this creator — empty means all games. */
  games: string[];
  addedAt: string;
  /** True when they also hold a roster (esports) seat — show PRO. Guild-only = false. */
  onRoster?: boolean;
  isOwner?: boolean;
  showCreatorBadge?: boolean;
  showProBadge?: boolean;
  showOwnerBadge?: boolean;
  showManagerBadge?: boolean;
  showEditorBadge?: boolean;
  staffRole?: 'MANAGER' | 'EDITOR' | null;
  stats: ContentCreatorStats;
};

export type LiveSessionHistoryEntry = {
  id: string;
  startedAt: string;
  endedAt: string | null;
  /** Null while that session was still live when last queried. */
  durationSec: number | null;
  /** Destinations for that broadcast. */
  platforms?: string[];
};

export type ContentCreatorProfile = {
  userId: string;
  name: string;
  avatarUrl: string | null;
  games: string[];
  addedAt: string;
  /** Roster seat → PRO badge. Guild-only creators omit this / false. */
  onRoster?: boolean;
  isOwner?: boolean;
  showCreatorBadge?: boolean;
  showProBadge?: boolean;
  showOwnerBadge?: boolean;
  showManagerBadge?: boolean;
  showEditorBadge?: boolean;
  staffRole?: 'MANAGER' | 'EDITOR' | null;
  stats: ContentCreatorStats;
  history: LiveSessionHistoryEntry[];
};

/** Safe defaults when an older API omits stats or a race returns undefined. */
export function emptyCreatorStats(): ContentCreatorStats {
  return {
    totalSessions: 0,
    totalMinutes: 0,
    avgMinutesPerDay: 0,
    perPlatform: {
      youtube: { totalSessions: 0, totalMinutes: 0 },
      twitch: { totalSessions: 0, totalMinutes: 0 },
      kick: { totalSessions: 0, totalMinutes: 0 },
    },
  };
}

export function normalizeCreatorStats(
  stats: ContentCreatorStats | null | undefined,
): ContentCreatorStats {
  const empty = emptyCreatorStats();
  if (!stats) return empty;
  return {
    totalSessions: Number(stats.totalSessions) || 0,
    totalMinutes: Number(stats.totalMinutes) || 0,
    avgMinutesPerDay: Number(stats.avgMinutesPerDay) || 0,
    perPlatform: {
      youtube: {
        totalSessions: Number(stats.perPlatform?.youtube?.totalSessions) || 0,
        totalMinutes: Number(stats.perPlatform?.youtube?.totalMinutes) || 0,
      },
      twitch: {
        totalSessions: Number(stats.perPlatform?.twitch?.totalSessions) || 0,
        totalMinutes: Number(stats.perPlatform?.twitch?.totalMinutes) || 0,
      },
      kick: {
        totalSessions: Number(stats.perPlatform?.kick?.totalSessions) || 0,
        totalMinutes: Number(stats.perPlatform?.kick?.totalMinutes) || 0,
      },
    },
  };
}

/** Visible to anyone in the org; omit `game` for the combined all-games list. */
export function listContentCreators(game?: string) {
  return apiClient
    .get<ContentCreatorRow[]>('/orgs/content-creators', {
      params: game ? { game } : {},
    })
    .then((res) =>
      (res.data ?? []).map((row) => ({
        ...row,
        stats: normalizeCreatorStats(row.stats),
      })),
    );
}

export function getContentCreatorProfile(userId: string) {
  return apiClient
    .get<ContentCreatorProfile>(`/orgs/content-creators/${encodeURIComponent(userId)}`)
    .then((res) => ({
      ...res.data,
      stats: normalizeCreatorStats(res.data?.stats),
      history: Array.isArray(res.data?.history) ? res.data.history : [],
    }));
}

/** Owner-only — adds, or updates the game tags on, a content creator. */
export function addContentCreator(userId: string, games: string[]) {
  return apiClient
    .post<ContentCreatorRow>('/orgs/content-creators', { userId, games })
    .then((res) => ({
      ...res.data,
      stats: normalizeCreatorStats(res.data?.stats),
    }));
}

/** Owner-only. */
export function removeContentCreator(userId: string) {
  return apiClient
    .delete<{ removed: true }>(`/orgs/content-creators/${encodeURIComponent(userId)}`)
    .then((res) => res.data);
}
