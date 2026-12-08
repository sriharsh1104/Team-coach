import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import * as voiceApi from '../api/voice';
import type { VoiceRoomKind } from '../api/voice';
import type { VoiceOccupancy } from '../api/types';
import { useOrgRealtimeOptional } from '../realtime/OrgRealtimeProvider';
import { onVoiceOccupancyChanged } from './occupancyBus';

const POLL_IDLE_MS = 10_000;
const POLL_ACTIVE_MS = 3_000;
const MAX_FAILS_BEFORE_CLEAR = 2;

const EMPTY: VoiceOccupancy = {
  room: 'team',
  max: 0,
  count: 0,
  participants: [],
};

/**
 * Who is already in a voice room without joining.
 * Used by the voice lobby and the chat headset indicator.
 *
 * Refresh sources:
 * - adaptive poll (3s while occupied, 10s when empty)
 * - org SSE `voice.occupancy` (self-hosted join/leave)
 * - local occupancy bus (this device join/leave)
 * - app foreground
 *
 * `peerId` is required for `room: 'direct'`.
 */
export function useVoiceOccupancy(
  room: VoiceRoomKind | null,
  opts: { enabled?: boolean; peerId?: string } = {},
) {
  const peerId = opts.peerId;
  const enabled =
    opts.enabled !== false &&
    room != null &&
    (room !== 'direct' || !!peerId);
  const [occupancy, setOccupancy] = useState<VoiceOccupancy>(EMPTY);
  const roomRef = useRef(room);
  roomRef.current = room;
  const peerRef = useRef(peerId);
  peerRef.current = peerId;
  const failRef = useRef(0);
  const realtime = useOrgRealtimeOptional();
  const busy = occupancy.count > 0;

  const refresh = useCallback(async () => {
    const kind = roomRef.current;
    if (!kind) return;
    try {
      const next = await voiceApi.getVoiceOccupancy(kind, peerRef.current);
      if (roomRef.current === kind && peerRef.current === peerId) {
        failRef.current = 0;
        setOccupancy(next);
      }
    } catch {
      failRef.current += 1;
      // One blip: keep last. Repeated failures after a leave can stick a
      // ghost count forever — clear so the headset goes dark.
      if (failRef.current >= MAX_FAILS_BEFORE_CLEAR) {
        // Occupancy-without-joining only ever covers team/guild/direct —
        // 'game' never calls this hook, so this narrowing is just for the type.
        const occupancyRoom = kind === 'game' ? 'team' : kind;
        setOccupancy((prev) =>
          prev.count === 0 ? prev : { ...EMPTY, room: occupancyRoom },
        );
      }
    }
  }, [peerId]);

  useEffect(() => {
    if (!enabled) {
      setOccupancy(EMPTY);
      failRef.current = 0;
      return;
    }
    let cancelled = false;
    const tick = () => {
      if (!cancelled) void refresh();
    };
    tick();
    const id = setInterval(
      tick,
      busy ? POLL_ACTIVE_MS : POLL_IDLE_MS,
    );
    const onAppState = (state: AppStateStatus) => {
      if (state === 'active') tick();
    };
    const sub = AppState.addEventListener('change', onAppState);
    const offBus = onVoiceOccupancyChanged(tick);
    return () => {
      cancelled = true;
      clearInterval(id);
      sub.remove();
      offBus();
    };
  }, [enabled, room, peerId, refresh, busy]);

  useEffect(() => {
    if (!enabled || !realtime) return;
    return realtime.subscribe((event) => {
      if (event.type === 'voice.occupancy') void refresh();
    });
  }, [enabled, realtime, refresh]);

  return { occupancy, refresh };
}
