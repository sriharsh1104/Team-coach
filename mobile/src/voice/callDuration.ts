import { useEffect, useState } from 'react';
import {
  getDirectCallAnsweredAt,
  markDirectCallAnswered,
  subscribeDirectCallSession,
} from './directCallSession';
import type { VoiceChannelController } from './types';

/** Discord-style call timer: 0:05, 12:04, 1:02:03. */
export function formatCallDuration(elapsedMs: number): string {
  const total = Math.max(0, Math.floor(elapsedMs / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${ss}`;
  }
  return `${minutes}:${ss}`;
}

/**
 * Ticks once a second while a session is live. `connectedAt` is set as soon
 * as this client joins, even if nobody else is in the room yet.
 */
export function useCallDuration(
  connectedAt: number | null | undefined,
  live: boolean,
): string | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live || !connectedAt) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [live, connectedAt]);
  if (!live || !connectedAt) return null;
  return formatCallDuration(now - connectedAt);
}

export function useDirectCallAnsweredAt(): number | null {
  const [answeredAt, setAnsweredAt] = useState(getDirectCallAnsweredAt);
  useEffect(
    () => subscribeDirectCallSession(() => setAnsweredAt(getDirectCallAnsweredAt())),
    [],
  );
  return answeredAt;
}

/**
 * 1-on-1 timer. Starts when the other person picks up — on the caller's
 * phone too, which joins the room first and must not count ringing time.
 * Every mounted call surface marks the same shared start, so the call
 * screen, video stage and floating pill agree.
 */
export function useDirectCallDuration(
  voice: Pick<VoiceChannelController, 'status' | 'participants'> | null | undefined,
  options: { enabled?: boolean; peerId?: string | null } = {},
): string | null {
  const enabled = options.enabled ?? true;
  const peerId = options.peerId ?? null;
  const peerIn =
    enabled &&
    voice?.status === 'connected' &&
    (peerId
      ? voice.participants.some((p) => p.id === peerId)
      : voice.participants.length > 0);
  const answeredAt = useDirectCallAnsweredAt();

  useEffect(() => {
    if (peerIn) markDirectCallAnswered();
  }, [peerIn]);

  const live =
    enabled && (voice?.status === 'connected' || voice?.status === 'connecting');
  return useCallDuration(answeredAt, live);
}
