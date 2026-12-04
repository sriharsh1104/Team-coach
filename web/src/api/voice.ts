import { io, Socket } from 'socket.io-client';
import { apiClient, apiBaseUrl } from './client';

export type VoiceRoomKind = 'team' | 'guild';

export type VoiceConfig = {
  mode: 'self' | 'hosted';
  max: number;
  room: VoiceRoomKind;
  /** Hosted LiveKit only — unused on self-hosted Contabo. */
  url?: string;
  token?: string;
};

export type VoiceOccupancy = {
  count: number;
  max: number;
  members: Array<{ id: string; name: string; avatarUrl: string | null }>;
};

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

export function getVoiceConfig(room: VoiceRoomKind = 'team') {
  return apiClient
    .get<VoiceConfig>('/voice/config', {
      params: room === 'guild' ? { room } : undefined,
    })
    .then((res) => res.data);
}

export function getVoiceOccupancy(room: VoiceRoomKind = 'team') {
  return apiClient
    .get<VoiceOccupancy>('/voice/occupancy', {
      params: room === 'guild' ? { room } : undefined,
    })
    .then((res) => res.data);
}

export function connectVoiceSocket(
  token: string,
  room: VoiceRoomKind = 'team',
): Socket {
  return io(`${apiBaseUrl}/voice`, {
    auth: room === 'guild' ? { token, room } : { token },
    transports: ['websocket'],
    reconnection: false,
  });
}
