import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigation } from '@react-navigation/native';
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
 * (default on); leaves on finish, rematch→lobby, stop-watching, back, or unmount.
 * Leaving this screen only releases `game:${roomId}` — a team, org, or guild
 * call the user joined themselves stays up.
 */
export function useGameVoice(roomId: string | null, status: GameRoomStatus | undefined) {
  const navigation = useNavigation();
  const {
    activate,
    deactivate,
    releaseGameVoice,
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

  // Set when the player taps Leave mid-match. Without this, auto-join kept
  // pulling them straight back in on the next re-render (any room update —
  // and a live match gets one on every move — re-runs these effects), so
  // Leave never actually stuck until the match ended. Cleared the moment a
  // fresh live match starts, so the next one still auto-joins as normal.
  const manuallyLeftRef = useRef(false);
  const wasLiveRef = useRef(live);
  const prevRoomIdRef = useRef(roomId);
  useEffect(() => {
    const roomChanged = roomId !== prevRoomIdRef.current;
    if (roomChanged || (live && !wasLiveRef.current)) manuallyLeftRef.current = false;
    wasLiveRef.current = live;
    prevRoomIdRef.current = roomId;
  }, [live, roomId]);

  const latest = useRef({ roomId, isThisRoom, activate, live });
  latest.current = { roomId, isThisRoom, activate, live };

  // False once this screen is going away (back / unmount) so an in-flight
  // auto-join cannot attach the game call after the user has already left.
  const onScreenRef = useRef(true);
  const releaseRef = useRef(releaseGameVoice);
  releaseRef.current = releaseGameVoice;

  const ensureActivated = useCallback(async () => {
    const { roomId: id, isThisRoom: already, activate: act, live: ok } =
      latest.current;
    if (!onScreenRef.current || !id || already || !ok) return;
    const token = await getToken();
    if (!onScreenRef.current || !token) return;
    const again = latest.current;
    if (!again.roomId || again.isThisRoom || !again.live) return;
    act({ mode: 'self', token, room: 'game', gameRoomId: again.roomId });
    // Joined in the gap after Back — drop it, but only if it actually took
    // the game room (a live team/guild call refuses the switch).
    if (!onScreenRef.current) releaseRef.current(again.roomId);
  }, []);

  // Auto-join only during a live match (playing or watching) — never lobby,
  // and never right after the player chose to leave this same match.
  useEffect(() => {
    if (!roomId || !autoJoinReady || !autoJoin || !live || manuallyLeftRef.current) return;
    void ensureActivated();
  }, [roomId, autoJoinReady, autoJoin, live, ensureActivated]);

  useEffect(() => {
    if (!live || !isThisRoom || !controller || controller.status !== 'idle') return;
    if (!autoJoin || manuallyLeftRef.current) return;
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
    if (!live && isThisRoom) {
      // Same guard as an explicit Leave: without it, a producer/consumer
      // event that fires in the same tick the match ends could still slip
      // through the auto-join effects below before `isThisRoom` catches up.
      manuallyLeftRef.current = true;
      deactivateRef.current();
    }
  }, [live, isThisRoom]);

  // Header back, Android back, and unmount. releaseGameVoice no-ops unless
  // the live session is this game room, so team / guild / direct stay connected.
  useEffect(() => {
    onScreenRef.current = true;
    const drop = () => {
      onScreenRef.current = false;
      const id = latest.current.roomId;
      if (id) releaseRef.current(id);
    };
    const unsub = navigation.addListener('beforeRemove', drop);
    return () => {
      unsub();
      drop();
    };
  }, [navigation]);

  const join = useCallback(async () => {
    if (!latest.current.live) return;
    // An explicit Join always wins over a previous Leave in this same match.
    manuallyLeftRef.current = false;
    await ensureActivated();
    // The effect above joins once the holder mounts and goes idle; if it's
    // already mounted and idle right now, nudge it immediately too.
    if (controller && isThisRoom && controller.status === 'idle') {
      void controller.join();
    }
  }, [ensureActivated, controller, isThisRoom]);

  const leave = useCallback(() => {
    manuallyLeftRef.current = true;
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
