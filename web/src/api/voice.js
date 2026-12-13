import { io } from 'socket.io-client';
import { apiClient, apiBaseUrl } from './client';
import { isDesktopApp } from '../lib/platform';
export function voiceClientPlatform() {
    return isDesktopApp() ? 'desktop' : 'web';
}
export function logVoiceJoin(room, phase, detail) {
    return apiClient
        .post('/voice/join-log', {
        room,
        phase,
        ...(detail ? { detail: detail.slice(0, 180) } : {}),
    })
        .then(() => undefined)
        .catch(() => undefined);
}
export function getVoiceConfig(room = 'team', peerId) {
    const params = room === 'direct'
        ? { room, peer: peerId }
        : room === 'guild'
            ? { room }
            : undefined;
    return apiClient
        .get('/voice/config', params ? { params } : undefined)
        .then((res) => res.data);
}
export function getVoiceOccupancy(room = 'team', peerId) {
    const params = room === 'direct'
        ? { room, peer: peerId }
        : room === 'guild'
            ? { room }
            : undefined;
    return apiClient
        .get('/voice/occupancy', params ? { params } : undefined)
        .then((res) => res.data);
}
export function getDirectVoicePeers() {
    return apiClient
        .get('/voice/direct/peers')
        .then((res) => res.data);
}
/** Owner only — removes them from the call now and blocks every rejoin. */
export function banVoiceUser(room, userId) {
    return apiClient
        .post('/voice/ban', { room, userId })
        .then((res) => res.data);
}
export function unbanVoiceUser(room, userId) {
    return apiClient
        .post('/voice/unban', { room, userId })
        .then((res) => res.data);
}
export function getVoiceBans(room) {
    return apiClient
        .get('/voice/bans', {
        params: { room },
    })
        .then((res) => res.data.bans);
}
export function connectVoiceSocket(token, room = 'team', peerId, gameRoomId) {
    const platform = voiceClientPlatform();
    const auth = room === 'direct'
        ? { token, room, peerId, platform }
        : room === 'game'
            ? { token, room, gameRoomId, platform }
            : room === 'guild'
                ? { token, room, platform }
                : { token, platform };
    return io(`${apiBaseUrl}/voice`, {
        auth,
        transports: ['websocket'],
        reconnection: false,
    });
}
