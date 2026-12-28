/**
 * Process-wide "open voice" bus. Ongoing-call notification taps and deep
 * links call {@link requestOpenVoice}; a bridge inside the signed-in
 * navigator listens and navigates to Team / Guild Voice, the live Games
 * room (game), or the 1-on-1 call screen (direct).
 */

export type OpenVoiceRequest =
  | {
      room: 'team' | 'guild';
      /** From roster "X joined Team Voice" / invite push — screen should Join. */
      autoJoin?: boolean;
    }
  | { room: 'game'; gameRoomId: string }
  | {
      room: 'direct';
      peerId: string;
      peerName?: string;
      video?: boolean;
      /** Answer / Decline tapped on the ringing call notification. */
      action?: DirectCallAction;
    };

export type DirectCallAction = 'accept' | 'decline';

type Listener = (req: OpenVoiceRequest) => void;

const listeners = new Set<Listener>();
let pending: OpenVoiceRequest | null = null;
/** Consumed once by VoiceChannelScreen after navigation. */
let pendingAutoJoinRoom: 'team' | 'guild' | null = null;

export function requestOpenVoice(req: OpenVoiceRequest) {
  const next: OpenVoiceRequest =
    req.room === 'game'
      ? { room: 'game', gameRoomId: req.gameRoomId }
      : req.room === 'direct'
        ? {
            room: 'direct',
            peerId: req.peerId,
            ...(req.peerName ? { peerName: req.peerName } : {}),
            ...(req.video ? { video: true } : {}),
            ...(req.action ? { action: req.action } : {}),
          }
        : {
            room: req.room === 'guild' ? 'guild' : 'team',
            ...(req.autoJoin ? { autoJoin: true } : {}),
          };
  if (next.room !== 'game' && next.room !== 'direct' && next.autoJoin) {
    pendingAutoJoinRoom = next.room;
  }
  if (listeners.size === 0) {
    pending = next;
    return;
  }
  pending = null;
  listeners.forEach((listener) => listener(next));
}

/** True once if a push/deep-link asked this room to auto-join. */
export function consumePendingAutoJoin(room: 'team' | 'guild'): boolean {
  if (pendingAutoJoinRoom !== room) return false;
  pendingAutoJoinRoom = null;
  return true;
}

/** Logout / account switch — drop pending voice deep-links. */
export function clearPendingOpenVoice() {
  pending = null;
  pendingAutoJoinRoom = null;
}

export function subscribeOpenVoice(listener: Listener): () => void {
  listeners.add(listener);
  if (pending) {
    const req = pending;
    pending = null;
    setTimeout(() => listener(req), 0);
  }
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Parse `teamcoach://voice/team`, `/guild`, `/game?gameRoomId=...` or
 * `/direct?peerId=...` (and variants).
 */
export function parseVoiceDeepLink(url: string | null | undefined): OpenVoiceRequest | null {
  if (!url) return null;
  const m = url.match(/^teamcoach:\/\/voice\/(team|guild|game|direct)(?:[/?#]|$)(.*)$/i);
  if (!m?.[1]) return null;
  const room = m[1].toLowerCase();
  const query = new URLSearchParams(m[2] ?? '');
  if (room === 'game') {
    const gameRoomId = query.get('gameRoomId');
    if (!gameRoomId) return null;
    return { room: 'game', gameRoomId };
  }
  if (room === 'direct') {
    const peerId = query.get('peerId');
    if (!peerId) return null;
    const peerName = query.get('peerName') ?? undefined;
    const video = query.get('video') === '1';
    const action = query.get('action');
    return {
      room: 'direct',
      peerId,
      ...(peerName ? { peerName } : {}),
      ...(video ? { video: true } : {}),
      ...(action === 'accept' || action === 'decline' ? { action } : {}),
    };
  }
  return { room: room === 'guild' ? 'guild' : 'team' };
}
