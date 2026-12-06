import { apiClient } from './client';
import {
  Device,
  GameId,
  Profile,
  UpdateProfileInput,
} from './types';

export function getMyProfile() {
  return apiClient.get<Profile>('/users/me').then((res) => res.data);
}

export function updateMyProfile(input: UpdateProfileInput) {
  return apiClient.patch<Profile>('/users/me', input).then((res) => res.data);
}

export function upsertGameProfile(input: {
  game: GameId;
  inGameName?: string | null;
  inGameUid?: string | null;
  role?: string | null;
}) {
  return apiClient
    .put<Profile>('/users/me/game-profiles', input)
    .then((res) => res.data);
}

export function setGameProfileVisibility(input: {
  game: GameId;
  showNameToMembers?: boolean;
  showUidToMembers?: boolean;
}) {
  return apiClient
    .patch<Profile>('/users/me/game-profiles/visibility', input)
    .then((res) => res.data);
}

export function addDevice(name: string, model: string) {
  return apiClient
    .post<Device>('/users/me/devices', { name, model })
    .then((res) => res.data);
}

export function removeDevice(deviceId: string) {
  return apiClient.delete(`/users/me/devices/${deviceId}`);
}

export function deactivateMyAccount(input: {
  confirmEmail: string;
  password?: string;
}) {
  return apiClient
    .post<{ ok: true }>('/users/me/deactivate', input)
    .then((res) => res.data);
}

export function deleteMyAccount(input: {
  confirmEmail: string;
  password?: string;
}) {
  return apiClient
    .post<{ ok: true }>('/users/me/delete', input)
    .then((res) => res.data);
}

export function getMemberProfile(userId: string) {
  return apiClient
    .get<Profile>(`/users/${userId}/profile`)
    .then((res) => res.data);
}
