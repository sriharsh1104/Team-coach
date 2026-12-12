import { apiClient } from './client';

export type PublicRosterPlayer = {
  userId: string;
  name: string;
  inGameName: string | null;
  avatarUrl: string | null;
  role: string;
  isOwner: boolean;
  inGameRoles: string[];
  game: string | null;
};

export type PublicGuildMember = {
  userId: string;
  name: string;
  inGameName: string | null;
  avatarUrl: string | null;
  guildRole: string;
  onRoster: boolean;
  rosterRole: string | null;
  isOwner: boolean;
  inGameRoles: string[];
  game: string | null;
};

export type PublicGuildAchievement = {
  id: string;
  name: string;
  standing: string;
  playedAt: string;
  grandFinalLink: string | null;
};

export type PublicRoster = {
  orgName: string;
  freeFireGuildId: string | null;
  roster: PublicRosterPlayer[];
  members: PublicGuildMember[];
  achievements: PublicGuildAchievement[];
  /** Deprecated alias of `roster` from older API responses. */
  players?: PublicRosterPlayer[];
};

export function getPublicRoster() {
  return apiClient.get<PublicRoster>('/public/roster').then((res) => {
    const data = res.data;
    const roster = data?.roster?.length
      ? data.roster
      : (data?.players ?? []);
    return {
      orgName: data?.orgName ?? 'Sacred Esports',
      freeFireGuildId: data?.freeFireGuildId ?? '3015174327',
      roster,
      members: data?.members ?? [],
      achievements: data?.achievements ?? [],
      players: roster,
    } satisfies PublicRoster;
  });
}
