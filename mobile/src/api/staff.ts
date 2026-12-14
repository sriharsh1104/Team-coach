import { apiClient } from './client';

export type StaffRole = 'MANAGER' | 'EDITOR';

export type StaffRow = {
  id: string;
  userId: string;
  name: string;
  avatarUrl: string | null;
  role: StaffRole;
  showManagerBadge?: boolean;
  showEditorBadge?: boolean;
  addedAt: string;
};

export function listStaff() {
  return apiClient.get<StaffRow[]>('/orgs/staff').then((r) => r.data);
}

export function assignStaff(userId: string, role: StaffRole) {
  return apiClient
    .post<StaffRow>('/orgs/staff', { userId, role })
    .then((r) => r.data);
}

export function removeStaff(userId: string) {
  return apiClient
    .delete(`/orgs/staff/${encodeURIComponent(userId)}`)
    .then((r) => r.data);
}
