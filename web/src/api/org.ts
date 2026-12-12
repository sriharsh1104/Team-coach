import { apiClient } from './client';
import {
  GuildAchievement,
  GuildDetail,
  GuildJoinResponse,
  MembershipRole,
  OrgCreateJoinResponse,
  OrgDetail,
  OrgSocialHandles,
} from './types';

export type OrgCreationRequestResponse = {
  id: string;
  name: string;
  game: string;
  freeFireGuildId: string | null;
  role: MembershipRole | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  createdAt: string;
  decidedAt: string | null;
  rejectReason: string | null;
  pending: boolean;
};

export type CreateOrgResult = OrgCreateJoinResponse | OrgCreationRequestResponse;

export function isOrgCreationPending(
  result: CreateOrgResult,
): result is OrgCreationRequestResponse {
  return 'pending' in result && result.pending === true;
}

export function createOrg(
  name: string,
  opts?: { freeFireGuildId?: string },
) {
  return apiClient
    .post<CreateOrgResult>('/orgs', {
      name,
      ...(opts?.freeFireGuildId ? { freeFireGuildId: opts.freeFireGuildId } : {}),
    })
    .then((res) => res.data);
}

export function setFreeFireGuildId(freeFireGuildId: string | null) {
  return apiClient
    .patch<{ freeFireGuildId: string | null }>('/orgs/guild/freefire', {
      freeFireGuildId,
    })
    .then((res) => res.data);
}

/** Owner-only — pass ownership to another roster member. */
export function transferOwnership(targetUserId: string) {
  return apiClient
    .post<{ success: true }>('/orgs/transfer-ownership', { targetUserId })
    .then((res) => res.data);
}

/** Owner-only — whether new members see Team Chat before their join. */
export function updateOrgSettings(historyVisibleToNewMembers: boolean) {
  return apiClient
    .patch<{ historyVisibleToNewMembers: boolean }>('/orgs/settings', {
      historyVisibleToNewMembers,
    })
    .then((res) => res.data);
}

export function setOwnRosterRole(role: MembershipRole | null) {
  return apiClient
    .patch<{ role: MembershipRole | null }>('/orgs/me/role', { role })
    .then((res) => res.data);
}

export function joinOrg(code: {
  rosterCode?: string;
  orgCode?: string;
  referralToken?: string;
}) {
  return apiClient
    .post<OrgCreateJoinResponse>('/orgs/join', code)
    .then((res) => res.data);
}

export function getMyOrg() {
  return apiClient.get<OrgDetail>('/orgs/me').then((res) => res.data);
}

/** Pending create-org logo — applied to Team/Guild/Organization on approve. */
export function uploadPendingOrgLogo(file: File) {
  const form = new FormData();
  form.append('file', file);
  return apiClient
    .post<{ requestId: string; logoUrl: string | null }>(
      '/orgs/creation-request/logo',
      form,
      { timeout: 60_000 },
    )
    .then((res) => res.data);
}

/** Owner default logo on all three group chats. */
export function uploadOwnerDefaultLogo(file: File) {
  const form = new FormData();
  form.append('file', file);
  return apiClient
    .post<{ ok: true }>('/orgs/me/default-logo', form, { timeout: 60_000 })
    .then((res) => res.data);
}

export function updateOrgSocialHandles(body: Partial<OrgSocialHandles>) {
  return apiClient
    .patch<OrgSocialHandles>('/orgs/social-handles', body)
    .then((res) => res.data);
}

export function joinGuild(code: {
  orgCode?: string;
  referralToken?: string;
  invitedByUserId?: string;
}) {
  return apiClient
    .post<GuildJoinResponse>('/orgs/guild/join', code)
    .then((res) => res.data);
}

export function getMyGuild() {
  return apiClient.get<GuildDetail>('/orgs/guild/me').then((res) => res.data);
}

export function addGuildMemberToRoster(targetUserId: string, role: MembershipRole) {
  return apiClient
    .post('/orgs/guild/roster', { targetUserId, role })
    .then((res) => res.data);
}

export function removeFromRoster(targetUserId: string) {
  return apiClient
    .post('/orgs/guild/roster/remove', { targetUserId })
    .then((res) => res.data);
}

export type AchievementCandidate = {
  scrimEventId: string;
  name: string;
  date: string;
  standing: string;
  roundNumber: number;
  platform: string | null;
};

export function listAchievementCandidates() {
  return apiClient
    .get<AchievementCandidate[]>('/orgs/guild/achievements/candidates')
    .then((res) => res.data);
}

export function createGuildAchievement(input: {
  name: string;
  date: string;
  standing: string;
  grandFinalLink?: string;
  pointsTable?: File;
  sourceScrimEventId?: string;
}) {
  const form = new FormData();
  form.append('name', input.name);
  form.append('date', input.date);
  form.append('standing', input.standing);
  if (input.grandFinalLink) form.append('grandFinalLink', input.grandFinalLink);
  if (input.pointsTable) form.append('pointsTable', input.pointsTable);
  if (input.sourceScrimEventId) {
    form.append('sourceScrimEventId', input.sourceScrimEventId);
  }
  return apiClient
    .post<GuildAchievement>('/orgs/guild/achievements', form, {
      timeout: 120_000,
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    .then((res) => res.data);
}

export function deleteGuildAchievement(id: string) {
  return apiClient
    .delete<{ deleted: boolean }>(`/orgs/guild/achievements/${id}`)
    .then((res) => res.data);
}
