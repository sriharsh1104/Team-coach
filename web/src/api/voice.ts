import { io, Socket } from 'socket.io-client';
import { apiClient, apiBaseUrl } from './client';
import { isDesktopApp } from '../lib/platform';
import type { VoiceClientPlatform } from '../voice/types';

export type VoiceRoomKind = 'team' | 'guild' | 'organization' | 'direct' | 'game';

export type VoiceConfig = {
  mode: 'self' | 'hosted';
  max: number;
  room: VoiceRoomKind;
  /** Hosted LiveKit only — unused on self-hosted Contabo. */
  url?: string;
  token?: string;
};

export type VoiceOccupancy = {
  room: VoiceRoomKind;
  count: number;
  max: number;
  participants: Array<{
    id: string;
    name: string;
    avatarUrl: string | null;
    platform?: VoiceClientPlatform;
  }>;
};

export type DirectVoicePeer = {
  id: string;
  name: string;
  avatarUrl: string | null;
};

export function voiceClientPlatform(): VoiceClientPlatform {
  return isDesktopApp() ? 'desktop' : 'web';
}

export function logVoiceJoin(
  room: VoiceRoomKind,
  phase: 'click' | 'connected' | 'error',
  detail?: string,
) {
  return apiClient
    .post('/voice/join-log', {
      room,
      phase,
      ...(detail ? { detail: detail.slice(0, 180) } : {}),
    })
    .then(() => undefined)
    .catch(() => undefined);
}

export function getVoiceConfig(room: VoiceRoomKind = 'team', peerId?: string) {
  const params =
    room === 'direct'
      ? { room, peer: peerId }
      : room === 'guild' || room === 'organization'
        ? { room }
        : undefined;
  return apiClient
    .get<VoiceConfig>('/voice/config', params ? { params } : undefined)
    .then((res) => res.data);
}

export function getVoiceOccupancy(room: VoiceRoomKind = 'team', peerId?: string) {
  const params =
    room === 'direct'
      ? { room, peer: peerId }
      : room === 'guild' || room === 'organization'
        ? { room }
        : undefined;
  return apiClient
    .get<VoiceOccupancy>('/voice/occupancy', params ? { params } : undefined)
    .then((res) => res.data);
}

export function getDirectVoicePeers() {
  return apiClient
    .get<{
      enabled: boolean;
      needsGuild: boolean;
      peers: DirectVoicePeer[];
    }>('/voice/direct/peers')
    .then((res) => res.data);
}

/** Rooms an org owner can ban people from. */
export type VoiceBanRoom = 'team' | 'guild';

export type VoiceBanEntry = {
  userId: string;
  name: string;
  avatarUrl: string | null;
  bannedAt: string;
};

/** Owner only — removes them from the call now and blocks every rejoin. */
export function banVoiceUser(room: VoiceBanRoom, userId: string) {
  return apiClient
    .post<{ banned: boolean; removed: number }>('/voice/ban', { room, userId })
    .then((res) => res.data);
}

export function unbanVoiceUser(room: VoiceBanRoom, userId: string) {
  return apiClient
    .post<{ unbanned: number }>('/voice/unban', { room, userId })
    .then((res) => res.data);
}

export function getVoiceBans(room: VoiceBanRoom) {
  return apiClient
    .get<{ room: VoiceBanRoom; bans: VoiceBanEntry[] }>('/voice/bans', {
      params: { room },
    })
    .then((res) => res.data.bans);
}

export function connectVoiceSocket(
  token: string,
  room: VoiceRoomKind = 'team',
  peerId?: string,
  gameRoomId?: string,
): Socket {
  const platform = voiceClientPlatform();
  const auth =
    room === 'direct'
      ? { token, room, peerId, platform }
      : room === 'game'
        ? { token, room, gameRoomId, platform }
        : room === 'guild' || room === 'organization'
          ? { token, room, platform }
          : { token, platform };
  return io(`${apiBaseUrl}/voice`, {
    auth,
    transports: ['websocket'],
    reconnection: false,
  });
}
