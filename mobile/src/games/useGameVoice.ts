import { useCallback, useEffect, useRef, useState } from 'react';
import { useVoiceContext } from '../voice/VoiceContext';
import { getToken } from '../storage/tokenStorage';
import { loadGameVoiceAutoJoin, setGameVoiceAutoJoin } from './gameVoicePrefs';

export type GameRoomStatus = 'lobby' | 'playing' | 'finished';

/**
 * Voice for one Games room — players and spectators alike. Always the
 * self-hosted SFU (`game:${roomId}`), never team/guild voice.
 *
 * Only while the match is live (`playing` — includes watchers). Lobby and
 * finished never join. Auto-joins when the device preference allows it
 * (default on); leaves on finish, rematch→lobby, stop-watching, or unmount.
 */
export function useGameVoice(roomId: string | null, status: GameRoomStatus | undefined) {
  const {
    activate,
    deactivate,
    controller,
    activationRoom,
    activationGameRoomId,
    setScreenFocused,
  } = useVoiceContext();
  const [autoJoin, setAutoJoin] = useState(true);
  const [autoJoinReady, setAutoJoinReady] = useState(false);
  const live = status === 'playing';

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

  const latest = useRef({ roomId, isThisRoom, activate, live });
  latest.current = { roomId, isThisRoom, activate, live };

  const ensureActivated = useCallback(async () => {
    const { roomId: id, isThisRoom: already, activate: act, live: ok } =
      latest.current;
    if (!id || already || !ok) return;
    const token = await getToken();
    if (!token) return;
    act({ mode: 'self', token, room: 'game', gameRoomId: id });
  }, []);

  // Auto-join only during a live match (playing or watching) — never lobby.
  useEffect(() => {
    if (!roomId || !autoJoinReady || !autoJoin || !live) return;
    void ensureActivated();
  }, [roomId, autoJoinReady, autoJoin, live, ensureActivated]);

  useEffect(() => {
    if (!live || !isThisRoom || !controller || controller.status !== 'idle') return;
    if (!autoJoin) return;
    void controller.join();
  }, [live, isThisRoom, controller, autoJoin]);

  // Hide the floating pill while this game room owns the call.
  useEffect(() => {
    if (!isThisRoom || !live) return;
    setScreenFocused(true);
    return () => setScreenFocused(false);
  }, [isThisRoom, live, setScreenFocused]);

  // Lobby rematch / finished / left watching — drop game voice immediately.
  const deactivateRef = useRef(deactivate);
  deactivateRef.current = deactivate;
  useEffect(() => {
    if (!live && isThisRoom) deactivateRef.current();
  }, [live, isThisRoom]);

  // Leave on unmount (navigated away mid-game) — only this room's own session.
  useEffect(() => {
    return () => {
      if (latest.current.isThisRoom) deactivateRef.current();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deliberately only on unmount
  }, []);

  const join = useCallback(async () => {
    if (!latest.current.live) return;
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
    /** True only while the match is live — bar should hide otherwise. */
    live,
  };
}
