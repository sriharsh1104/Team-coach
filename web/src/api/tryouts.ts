import { apiClient } from './client';
import type { RoleOption } from './roles';

export type TryoutApplication = {
  id: string;
  ign: string;
  realName: string;
  email: string;
  contact: string;
  uid: string;
  role: string;
  clipsUrl: string;
  status: 'PENDING' | 'REVIEWED';
  createdAt: string;
  reviewedAt: string | null;
};

export type CreateTryoutPayload = {
  ign: string;
  realName: string;
  email: string;
  contact: string;
  uid: string;
  role: RoleOption;
  clipsUrl: string;
};

export function submitTryout(payload: CreateTryoutPayload) {
  return apiClient
    .post<{ id: string; emailed: boolean }>('/public/tryouts', payload)
    .then((r) => r.data);
}

export function listTryouts() {
  return apiClient
    .get<{ applications: TryoutApplication[] }>('/tryouts')
    .then((r) => r.data.applications);
}

export function markTryoutReviewed(id: string) {
  return apiClient
    .patch<TryoutApplication>(`/tryouts/${encodeURIComponent(id)}/reviewed`)
    .then((r) => r.data);
}
