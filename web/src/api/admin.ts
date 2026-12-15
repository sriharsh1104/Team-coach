import { apiClient } from './client';

export interface AdminOverview {
  orgs: number;
  users: number;
  verifiedUsers: number;
  admins: number;
  messages: number;
  scrims: number;
  newUsersLast7Days: number;
  newUsersLast24Hours: number;
  guildMembers: number;
  rosterMembers: number;
  activeUsers24h: number;
  activeUsers7d: number;
  activeUsers30d: number;
  /** Live socket count — resets to 0 on a backend restart, by design. */
  onlineNow: number;
  pendingJoinRequests: number;
  pendingOrgCreations: number;
}

export interface AdminOrgCreationRequest {
  id: string;
  name: string;
  game: string;
  freeFireGuildId: string | null;
  role: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  createdAt: string;
  decidedAt: string | null;
  rejectReason: string | null;
  createdOrgId: string | null;
  user: {
    id: string;
    name: string;
    email: string;
    avatarUrl: string | null;
    createdAt: string;
    blockedAt: string | null;
  };
}

export interface AdminOrgCreationList {
  total: number;
  skip: number;
  take: number;
  requests: AdminOrgCreationRequest[];
}

export interface AdminOrgRow {
  id: string;
  name: string;
  orgCode: string;
  /** In-game guild id the owner entered. Null when they left it blank. */
  freeFireGuildId: string | null;
  createdAt: string;
  rosterCount: number;
  guildCount: number;
  messageCount: number;
  owner: { id: string; name: string; email: string } | null;
}

export interface AdminOrgList {
  total: number;
  skip: number;
  take: number;
  orgs: AdminOrgRow[];
}

export interface AdminMember {
  id: string;
  name: string;
  email: string;
  inGameName: string | null;
  inGameUid: string | null;
  avatarUrl: string | null;
  phone: string | null;
  lastSeenAt: string | null;
  createdAt: string;
  emailVerified: boolean;
  joinedAt: string;
  online: boolean;
  /** Guild seat role, null when they only hold a roster seat. */
  guildRole: string | null;
  /** Roster seat role, null when they are guild-only. */
  rosterRole: string | null;
  onRoster: boolean;
  /** False = on this org's roster but their guild seat is elsewhere. */
  inGuild: boolean;
  blockedAt: string | null;
  blockedReason: string | null;
  /** 1-on-1 voice permission — admin-granted, needed on BOTH sides of a call. */
  canDirectVoice: boolean;
  isOwner: boolean;
  /** Guild members only — who shared the code/invite that brought them in. */
  invitedBy?: { id: string; name: string; email: string } | null;
}

export interface AdminOrgDetail {
  id: string;
  name: string;
  orgCode: string;
  rosterCode: string;
  /** In-game guild id the owner entered. Null when they left it blank. */
  freeFireGuildId: string | null;
  createdAt: string;
  owner: { id: string; name: string; email: string } | null;
  counts: {
    guildMembers: number;
    rosterMembers: number;
    activeGuildMembers24h: number;
    messages: number;
    scrims: number;
    mediaPosts: number;
    playerStats: number;
    pendingJoinRequests: number;
  };
  /** Guild and roster seats merged — each person appears once. */
  members: AdminMember[];
  pendingRequests: {
    id: string;
    requestedAt: string;
    user: { id: string; name: string; email: string };
  }[];
}

export interface AdminServiceCheck {
  key: string;
  label: string;
  status: 'up' | 'down' | 'off';
  /** 'live' was actually probed just now; 'config' only checks credentials. */
  kind: 'live' | 'config';
  detail: string;
  latencyMs?: number;
}

export interface AdminHealth {
  checkedAt: string;
  /** Live probes only — a missing credential is counted in needsAttention. */
  status: 'ok' | 'down';
  needsAttention: number;
  process: {
    env: string;
    nodeVersion: string;
    uptimeSeconds: number;
    startedAt: string;
    memoryMb: number;
    heapUsedMb: number;
  };
  services: AdminServiceCheck[];
}

export interface AdminDirectVoiceUser {
  id: string;
  name: string;
  email: string;
  inGameName: string | null;
  avatarUrl: string | null;
  createdAt: string;
  /** A call needs both people in the SAME guild — null means they can call nobody. */
  guild: { id: string; name: string } | null;
}

export function listDirectVoiceUsers() {
  return apiClient
    .get<AdminDirectVoiceUser[]>('/admin/direct-voice')
    .then((r) => r.data);
}

/**
 * Grant or revoke 1-on-1 voice for one person. Address them by email (what an
 * admin usually has) or by user id. A grant to one side alone opens nothing —
 * the server checks the permission on both people when the call token is minted.
 */
export function setDirectVoice(payload: {
  email?: string;
  userId?: string;
  enabled: boolean;
}) {
  return apiClient
    .post<{ userId: string; name?: string; email?: string; canDirectVoice: boolean }>(
      '/admin/direct-voice',
      payload,
    )
    .then((r) => r.data);
}

export function getOverview() {
  return apiClient.get<AdminOverview>('/admin/overview').then((r) => r.data);
}

export function getHealth() {
  return apiClient.get<AdminHealth>('/admin/health').then((r) => r.data);
}

export function listOrgs(params: { search?: string; skip?: number; take?: number } = {}) {
  return apiClient.get<AdminOrgList>('/admin/orgs', { params }).then((r) => r.data);
}

/**
 * Delete a guild and everything in it. `confirmName` must match the guild's
 * name exactly — the server rejects anything else, so this cannot happen by
 * clicking the wrong row.
 */
export function deleteOrg(id: string, confirmName: string) {
  return apiClient
    .delete<{ id: string; name: string; removed: Record<string, number> }>(
      `/admin/orgs/${id}`,
      { data: { confirmName } },
    )
    .then((r) => r.data);
}

/** Lock an account out. Takes effect on their next request. */
export function blockUser(id: string, reason?: string) {
  return apiClient
    .post<{ id: string; email: string; blockedAt: string }>(
      `/admin/users/${id}/block`,
      { reason },
    )
    .then((r) => r.data);
}

export function unblockUser(id: string) {
  return apiClient
    .post<{ id: string; email: string }>(`/admin/users/${id}/unblock`)
    .then((r) => r.data);
}

/**
 * Delete an account permanently. `confirmEmail` must match — the server
 * rejects anything else, so a mis-tap on a member row cannot do this.
 */
export function deleteUser(id: string, confirmEmail: string) {
  return apiClient
    .delete<{ id: string; name: string; email: string }>(`/admin/users/${id}`, {
      data: { confirmEmail },
    })
    .then((r) => r.data);
}

export function getOrg(id: string) {
  return apiClient.get<AdminOrgDetail>(`/admin/orgs/${id}`).then((r) => r.data);
}

export function listOrgCreationRequests(params: {
  status?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  skip?: number;
  take?: number;
} = {}) {
  return apiClient
    .get<AdminOrgCreationList>('/admin/org-creation-requests', { params })
    .then((r) => r.data);
}

export function approveOrgCreation(id: string) {
  return apiClient
    .post(`/admin/org-creation-requests/${id}/approve`)
    .then((r) => r.data);
}

export function rejectOrgCreation(
  id: string,
  opts?: { reason?: string; ban?: boolean },
) {
  return apiClient
    .post(`/admin/org-creation-requests/${id}/reject`, {
      reason: opts?.reason,
      ban: opts?.ban === true,
    })
    .then((r) => r.data);
}
