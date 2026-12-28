import { setDirectCallVideo } from './directCallIntent';

export type DirectCallPeer = {
  id: string;
  name: string;
  avatarUrl?: string | null;
  video?: boolean;
};

export type DirectCallRole = 'idle' | 'outgoing' | 'incoming' | 'accepted' | 'active';

export type DirectCallSession = {
  role: DirectCallRole;
  peer: DirectCallPeer | null;
};

let session: DirectCallSession = { role: 'idle', peer: null };
/** When both phones were first in the room — the call timer counts from here. */
let answeredAt: number | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // A bad subscriber must not break the call UI.
    }
  });
}

function setSession(next: DirectCallSession) {
  session = next;
  if (next.role === 'idle' || next.role === 'outgoing' || next.role === 'incoming') {
    answeredAt = null;
  }
  setDirectCallVideo(!!next.peer?.video && next.role !== 'idle' && next.role !== 'incoming');
  emit();
}

export function getDirectCallSession(): DirectCallSession {
  return session;
}

export function subscribeDirectCallSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Caller tapped Voice / Video — join immediately, WhatsApp-style. */
export function beginOutgoingDirectCall(peer: DirectCallPeer) {
  setSession({
    role: 'outgoing',
    peer: {
      id: peer.id,
      name: peer.name.trim() || 'Call',
      avatarUrl: peer.avatarUrl ?? null,
      video: !!peer.video,
    },
  });
}

/** Callee's phone is ringing. Do not join until they accept. */
export function presentIncomingDirectCall(peer: DirectCallPeer) {
  if (session.role === 'outgoing' || session.role === 'accepted' || session.role === 'active') {
    return;
  }
  if (session.role === 'incoming' && session.peer?.id === peer.id) return;
  setSession({
    role: 'incoming',
    peer: {
      id: peer.id,
      name: peer.name.trim() || 'Call',
      avatarUrl: peer.avatarUrl ?? null,
      video: !!peer.video,
    },
  });
}

export function acceptIncomingDirectCall() {
  if (session.role !== 'incoming' || !session.peer) return;
  setSession({ role: 'accepted', peer: session.peer });
}

export function declineIncomingDirectCall() {
  if (session.role !== 'incoming') return;
  setSession({ role: 'idle', peer: null });
}

export function markDirectCallActive() {
  if (!session.peer) return;
  if (session.role === 'outgoing' || session.role === 'accepted') {
    setSession({ role: 'active', peer: session.peer });
  }
}

export function endDirectCallSession() {
  if (session.role === 'idle' && !session.peer && answeredAt === null) return;
  setSession({ role: 'idle', peer: null });
}

/** The other person picked up. Later calls keep the first timestamp. */
export function markDirectCallAnswered(at: number = Date.now()) {
  if (answeredAt !== null) return;
  answeredAt = at;
  emit();
}

export function getDirectCallAnsweredAt(): number | null {
  return answeredAt;
}

/** Outgoing caller, or callee who already tapped Accept. */
export function shouldAutoJoinDirectCall(peerId: string | undefined): boolean {
  if (!peerId || session.peer?.id !== peerId) return false;
  return session.role === 'outgoing' || session.role === 'accepted' || session.role === 'active';
}

export function isIncomingDirectCall(peerId?: string): boolean {
  if (session.role !== 'incoming' || !session.peer) return false;
  return !peerId || session.peer.id === peerId;
}
