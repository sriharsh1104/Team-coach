import { useCallback, useEffect, useRef, useState } from 'react';
import { useVoiceContext } from '../voice/VoiceContext';
import { getToken } from '../storage/tokenStorage';
import { loadGameVoiceAutoJoin, setGameVoiceAutoJoin } from './gameVoicePrefs';

export type GameRoomStatus = 'lobby' | 'playing' | 'finished';

/**
 * Voice for one Games room — players and spectators alike. Always the
 * self-hosted SFU, independent of whether this org's team/guild voice is
 * hosted or self-hosted; a game room's "audience" is small and short-lived,
 * so it doesn't need to follow that per-org choice.
 *
 * Auto-joins on entry when the device preference allows it (default on) and
 * leaves the moment the match finishes or this screen unmounts — a stale
 * game-voice session has nothing left to talk about.
 */
export function useGameVoice(roomId: string | null, status: GameRoomStatus | undefined) {
  const { activate, deactivate, controller, activationRoom, activationGameRoomId } =
    useVoiceContext();
  const [autoJoin, setAutoJoin] = useState(true);
  const [autoJoinReady, setAutoJoinReady] = useState(false);

  useEffect(() => {
    let alive = true;
    void loadGameVoiceAutoJoin().then((v) => {
      if (alive) {
        setAutoJoin(v);
        setAutoJoinReady(true);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  const isThisRoom = !!roomId && activationRoom === 'game' && activationGameRoomId === roomId;
  // Someone else's voice call (team/guild/direct/a different game room) is live.
  const inOtherCall =
    !!controller &&
    !isThisRoom &&
    (controller.status === 'connected' || controller.status === 'connecting');

  const latest = useRef({ roomId, isThisRoom, activate });
  latest.current = { roomId, isThisRoom, activate };

  const ensureActivated = useCallback(async () => {
    const { roomId: id, isThisRoom: already, activate: act } = latest.current;
    if (!id || already) return;
    const token = await getToken();
    if (!token) return;
    act({ mode: 'self', token, room: 'game', gameRoomId: id });
  }, []);

  // Auto-join: once the preference has loaded and the game hasn't finished,
  // get this room's session activated and ask it to join. Does nothing while
  // another call is already live — activate() itself declines to pre-empt it.
  useEffect(() => {
    if (!roomId || !autoJoinReady || !autoJoin || status === 'finished') return;
    void ensureActivated();
  }, [roomId, autoJoinReady, autoJoin, status, ensureActivated]);

  useEffect(() => {
    if (!isThisRoom || !controller || controller.status !== 'idle') return;
    if (!autoJoin) return;
    void controller.join();
  }, [isThisRoom, controller, autoJoin]);

  // Leave the moment the match ends — nothing left to talk about.
  const deactivateRef = useRef(deactivate);
  deactivateRef.current = deactivate;
  useEffect(() => {
    if (status === 'finished' && isThisRoom) deactivateRef.current();
  }, [status, isThisRoom]);

  // Leave on unmount (navigated away mid-game) — only this room's own session.
  useEffect(() => {
    return () => {
      if (latest.current.isThisRoom) deactivateRef.current();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deliberately only on unmount
  }, []);

  const join = useCallback(async () => {
    await ensureActivated();
    // The effect above joins once the holder mounts and goes idle; if it's
    // already mounted and idle right now, nudge it immediately too.
    if (controller && isThisRoom && controller.status === 'idle') {
      void controller.join();
    }
  }, [ensureActivated, controller, isThisRoom]);

  const leave = useCallback(() => {
    if (isThisRoom) deactivate();
  }, [isThisRoom, deactivate]);

  const toggleAutoJoin = useCallback(() => {
    setAutoJoin((prev) => {
      const next = !prev;
      void setGameVoiceAutoJoin(next);
      return next;
    });
  }, []);

  return {
    controller: isThisRoom ? controller : null,
    inOtherCall,
    autoJoin,
    toggleAutoJoin,
    join,
    leave,
  };
}
