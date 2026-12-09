import { apiClient } from './client';

export type ContentCreatorStats = {
  totalSessions: number;
  totalMinutes: number;
  /** Minutes per day they actually went live, not per calendar day since joining. */
  avgMinutesPerDay: number;
};

export type ContentCreatorRow = {
  id: string;
  userId: string;
  name: string;
  avatarUrl: string | null;
  /** Esports titles tagged for this creator — empty means all games. */
  games: string[];
  addedAt: string;
  stats: ContentCreatorStats;
};

export type LiveSessionHistoryEntry = {
  id: string;
  startedAt: string;
  endedAt: string | null;
  /** Null while that session was still live when last queried. */
  durationSec: number | null;
};

export type ContentCreatorProfile = {
  userId: string;
  name: string;
  avatarUrl: string | null;
  games: string[];
  addedAt: string;
  stats: ContentCreatorStats;
  history: LiveSessionHistoryEntry[];
};

/** Visible to anyone in the org; omit `game` for the combined all-games list. */
export function listContentCreators(game?: string) {
  return apiClient
    .get<ContentCreatorRow[]>('/orgs/content-creators', {
      params: game ? { game } : {},
    })
    .then((res) => res.data);
}

export function getContentCreatorProfile(userId: string) {
  return apiClient
    .get<ContentCreatorProfile>(`/orgs/content-creators/${encodeURIComponent(userId)}`)
    .then((res) => res.data);
}

/** Owner-only — adds, or updates the game tags on, a content creator. */
export function addContentCreator(userId: string, games: string[]) {
  return apiClient
    .post<ContentCreatorRow>('/orgs/content-creators', { userId, games })
    .then((res) => res.data);
}

/** Owner-only. */
export function removeContentCreator(userId: string) {
  return apiClient
    .delete<{ removed: true }>(`/orgs/content-creators/${encodeURIComponent(userId)}`)
    .then((res) => res.data);
}
