import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import {
  AppState,
  PermissionsAndroid,
  Platform,
  type AppStateStatus,
} from 'react-native';
import { Device, types as mediasoupTypes } from 'mediasoup-client';
import { Socket } from 'socket.io-client';
import { mediaDevices, MediaStream } from '@livekit/react-native-webrtc';
import { AudioSession } from '@livekit/react-native';
import { androidVoiceAudioConfig } from './voiceAudioProfile';
import { connectVoiceSocket, logVoiceJoin, VoiceRoomKind } from '../api/voice';
import { isDirectCallVideo } from './directCallIntent';
import { getDirectCallSession } from './directCallSession';
import { useDirectCallAnsweredAt } from './callDuration';
import { emitToast } from '../ui/toastBus';
import {
  addVoiceNotificationActionListener,
  startVoiceBackground,
  stopVoiceBackground,
} from './voiceBackground';
import { attachVoiceChanger, playHandRaiseCue } from './voiceChanger';
import { playVoiceCue, preloadVoiceCues, unloadVoiceCues } from './voiceCues';
import {
  ConnectionQualityLevel,
  VoiceChannelController,
  VoiceChannelStatus,
  VoiceParticipant,
  VoiceScreenShare,
} from './types';
import { voiceRejoinDelayMs } from './voiceReconnect';
import { emitVoiceOccupancyChanged } from './occupancyBus';
import { isLiveStreaming } from '../media/liveStreamer';
import { isScreenRecording } from '../media/screenRecorder';
import { setVoiceScreenSharing } from './voiceScreenShareGate';
import {
  SELF_HOSTED_BITRATE_GOOD,
  SELF_HOSTED_STATS_INTERVAL_MS,
  STABLE_MIC_PRODUCE,
  applySelfHostedMicBitrate,
  decideUplinkAdapt,
  deltaLossRate,
  qualityFromLossAndRtt,
  readInboundAudioStats,
  readOutboundMicStats,
} from './selfHostedVoiceStability';
import {
  releaseCameraStream,
  switchLocalCamera,
  type CameraFacing,
  type CameraSwitchProducer,
  type CameraSwitchStream,
} from './cameraSwitch';

function emitAsync<T = any>(socket: Socket, event: string, payload?: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    socket.timeout(8000).emit(event, payload, (err: unknown, response: T) => {
      if (err) reject(err);
      else resolve(response);
    });
  });
}

type RemoteProducer = {
  producerId: string;
  userId: string;
  userName: string;
  avatarUrl?: string | null;
  handRaised?: boolean;
  kind?: 'audio' | 'video';
  source?: 'mic' | 'screen' | 'camera' | 'music';
  platform?: 'mobile' | 'desktop' | 'web';
};

type ProducerOwner = {
  id: string;
  name: string;
  avatarUrl?: string | null;
  kind: 'audio' | 'video';
  source: 'mic' | 'screen' | 'camera' | 'music';
  platform?: 'mobile' | 'desktop' | 'web';
};
/** Guild voice host-mute state as broadcast by the server. */
type GuildVoiceState = {
  listenOnly: boolean;
  mutedIds: string[];
  moderatorIds: string[];
  /** Everyone currently in the socket room (even before their audio producer lands). */
  members?: Array<{
    id: string;
    name: string;
    avatarUrl?: string | null;
    platform?: 'mobile' | 'desktop' | 'web';
  }>;
  count: number;
  max: number;
  userId?: string;
  canModerate?: boolean;
};

type ConsumerEntry = { consumer: mediasoupTypes.Consumer; userId: string };

// react-native-webrtc's MediaStreamTrack exposes a per-track playback volume
// (the same hook livekit-react-native uses for RemoteAudioTrack.setVolume).
type VolumeTrack = { _setVolume?: (volume: number) => void };

/**
 * Self-hosted (mediasoup SFU) voice channel. Mounted once in VoiceContext so
 * the session survives navigating away from the Voice screen — the hook
 * itself tears everything down on unmount, which only happens on deactivate.
 */
export function useSelfHostedVoiceChannel(
  authToken: string,
  room: 'team' | 'guild' | 'organization' | 'direct' | 'game' = 'team',
  peerId?: string | null,
  gameRoomId?: string | null,
): VoiceChannelController {
  const [status, setStatus] = useState<VoiceChannelStatus>('idle');
  const [connectedAt, setConnectedAt] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>();
  const [participants, setParticipants] = useState<VoiceParticipant[]>([]);
  const [isMuted, setIsMuted] = useState(false);
  const [isLocalHandRaised, setIsLocalHandRaised] = useState(false);
  const [isDeafened, setIsDeafened] = useState(false);
  const [isPushToTalk, setIsPushToTalk] = useState(false);
  // Guild voice only.
  const [canModerate, setCanModerate] = useState(false);
  const [isHostMuted, setIsHostMuted] = useState(false);
  const [isListenOnly, setIsListenOnly] = useState(false);
  const [roomCount, setRoomCount] = useState<number | undefined>(undefined);
  const [roomMax, setRoomMax] = useState<number | undefined>(undefined);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<CameraFacing>('user');
  const [isUplinkWeak, setIsUplinkWeak] = useState(false);
  const [screenShares, setScreenShares] = useState<VoiceScreenShare[]>([]);
  const [cameraShares, setCameraShares] = useState<VoiceScreenShare[]>([]);
  const [selectedShareId, setSelectedShareId] = useState<string | null>(null);
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(null);
  const hostMutedIdsRef = useRef<Set<string>>(new Set());
  const moderatorIdsRef = useRef<Set<string>>(new Set());
  const selfIdRef = useRef<string | null>(null);
  const isScreenSharingRef = useRef(false);
  const isCameraOnRef = useRef(false);
  const cameraFacingRef = useRef<CameraFacing>('user');
  const switchingCameraRef = useRef(false);
  const selectedShareIdRef = useRef<string | null>(null);
  const selectedCameraIdRef = useRef<string | null>(null);
  const localCameraStreamURLRef = useRef<string | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const deviceRef = useRef<Device | null>(null);
  const sendTransportRef = useRef<mediasoupTypes.Transport | null>(null);
  const recvTransportRef = useRef<mediasoupTypes.Transport | null>(null);
  const producerRef = useRef<mediasoupTypes.Producer | null>(null);
  const screenProducerRef = useRef<mediasoupTypes.Producer | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const cameraProducerRef = useRef<mediasoupTypes.Producer | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<{ getTracks: () => { stop: () => void }[] } | null>(null);
  // consumerId -> consumer + who it belongs to
  const consumersRef = useRef<Map<string, ConsumerEntry>>(new Map());
  // Screen-share video consumers keyed by producerId (not userId — multi-share).
  const videoConsumersRef = useRef<
    Map<
      string,
      {
        consumer: mediasoupTypes.Consumer;
        // Hold the MediaStream itself. react-native-webrtc drops the native
        // stream if the JS object is garbage-collected, and RTCView then
        // paints a black frame even though streamURL is still set. Local
        // camera survives because cameraStreamRef keeps that stream alive.
        stream: MediaStream;
        streamURL: string;
        userId: string;
      }
    >
  >(new Map());
  // Music audio consumers keyed by producerId (keep mic consumer separate).
  const musicConsumersRef = useRef<
    Map<string, { consumer: mediasoupTypes.Consumer; userId: string }>
  >(new Map());
  // producerId -> who it belongs to
  const producerOwnersRef = useRef<Map<string, ProducerOwner>>(new Map());
  /** Socket-room roster from getVoiceState / voiceState (guild). */
  const roomMembersRef = useRef<
    Map<
      string,
      {
        id: string;
        name: string;
        avatarUrl?: string | null;
        platform?: 'mobile' | 'desktop' | 'web';
      }
    >
  >(new Map());
  // userId -> mic consumerId
  const userConsumersRef = useRef<Map<string, string>>(new Map());
  // userId -> local playback volume (0–1); unset = 1
  const volumesRef = useRef<Map<string, number>>(new Map());
  const handRaisedIdsRef = useRef<Set<string>>(new Set());
  const speakingIdsRef = useRef<Set<string>>(new Set());
  /** Per-remote connection quality from inbound RTP stats. */
  const connectionQualitiesRef = useRef<Map<string, ConnectionQualityLevel>>(
    new Map(),
  );
  const statsTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const uplinkPrevRef = useRef<{ packets: number; lost: number } | null>(null);
  const inboundPrevRef = useRef<Map<string, { packets: number; lost: number }>>(
    new Map(),
  );
  const weakStreakRef = useRef(0);
  const goodStreakRef = useRef(0);
  const uplinkWeakRef = useRef(false);
  const appliedBitrateRef = useRef(SELF_HOSTED_BITRATE_GOOD);

  const isDeafenedRef = useRef(false);
  const isPushToTalkRef = useRef(false);
  const isMutedRef = useRef(false);
  const isHostMutedRef = useRef(false);
  // True between join() start and leave()/fatal error — lets the socket
  // 'disconnect' handler tell an intentional leave from a dropped connection.
  const sessionWantedRef = useRef(false);
  const joiningRef = useRef(false);
  /** Gates join/leave beeps until our own join finished — see the hosted hook. */
  const cuesArmedRef = useRef(false);
  const rejoinAttemptsRef = useRef(0);
  /** Wall-clock start of the current reconnect window (null when stable). */
  const reconnectStartedAtRef = useRef<number | null>(null);
  const rejoinTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const joinRef = useRef<() => Promise<void>>(async () => {});

  const refreshVideoShares = useCallback(
    (
      source: 'screen' | 'camera',
      setList: (v: VoiceScreenShare[]) => void,
      selectedRef: MutableRefObject<string | null>,
      setSelected: (v: string | null) => void,
      localOn: boolean,
      localProducerId: string | undefined,
      localStreamURL: string | null,
    ) => {
      const self = selfIdRef.current;
      const next: VoiceScreenShare[] = [];
      if (localOn && self) {
        next.push({
          participantId: self,
          participantName: 'You',
          isLocal: true,
          videoTrack: null,
          // Camera: show local preview. Screen: never (black-loop).
          streamURL: source === 'camera' ? localStreamURL : null,
          shareId: localProducerId ?? `local-${source}:${self}`,
        });
      }
      for (const [producerId, owner] of producerOwnersRef.current) {
        if (owner.source !== source) continue;
        if (self && owner.id === self) continue;
        const video = videoConsumersRef.current.get(producerId);
        next.push({
          participantId: owner.id,
          participantName: owner.name || 'Member',
          isLocal: false,
          videoTrack: null,
          streamURL: video?.streamURL ?? null,
          shareId: producerId,
        });
      }
      setList(next);

      const still =
        selectedRef.current &&
        next.some((s) => s.shareId === selectedRef.current);
      if (still) return;
      const preferRemote = next.find((s) => !s.isLocal) ?? next[0] ?? null;
      selectedRef.current = preferRemote?.shareId ?? null;
      setSelected(selectedRef.current);
    },
    [],
  );

  const refreshScreenShares = useCallback(() => {
    refreshVideoShares(
      'screen',
      setScreenShares,
      selectedShareIdRef,
      setSelectedShareId,
      isScreenSharingRef.current,
      screenProducerRef.current?.id,
      null,
    );
  }, [refreshVideoShares]);

  const refreshCameraShares = useCallback(() => {
    refreshVideoShares(
      'camera',
      setCameraShares,
      selectedCameraIdRef,
      setSelectedCameraId,
      isCameraOnRef.current,
      cameraProducerRef.current?.id,
      localCameraStreamURLRef.current,
    );
  }, [refreshVideoShares]);

  const refreshParticipants = useCallback(() => {
    const byUser = new Map<string, VoiceParticipant>();
    const self = selfIdRef.current;
    const sharingIds = new Set<string>();
    const cameraIds = new Set<string>();
    const musicIds = new Set<string>();
    for (const owner of producerOwnersRef.current.values()) {
      if (owner.source === 'screen') sharingIds.add(owner.id);
      if (owner.source === 'camera') cameraIds.add(owner.id);
      if (owner.source === 'music') musicIds.add(owner.id);
    }
    if (isScreenSharingRef.current && self) sharingIds.add(self);
    if (isCameraOnRef.current && self) cameraIds.add(self);
    // Socket-room roster first so late joiners see who is already in, even
    // before every remote produce/consume finishes.
    for (const m of roomMembersRef.current.values()) {
      if (self && m.id === self) continue;
      const vol = volumesRef.current.get(m.id) ?? 1;
      byUser.set(m.id, {
        id: m.id,
        name: m.name,
        avatarUrl: m.avatarUrl,
        isLocallyMuted: vol === 0,
        isSpeaking: speakingIdsRef.current.has(m.id),
        isHandRaised: handRaisedIdsRef.current.has(m.id),
        localVolume: vol,
        connectionQuality:
          connectionQualitiesRef.current.get(m.id) ?? 'unknown',
        isHostMuted: hostMutedIdsRef.current.has(m.id),
        isModerator: moderatorIdsRef.current.has(m.id),
        isScreenSharing: sharingIds.has(m.id),
        isCameraOn: cameraIds.has(m.id),
        isPlayingMusic: musicIds.has(m.id),
        platform: m.platform,
      });
    }
    for (const owner of producerOwnersRef.current.values()) {
      if (self && owner.id === self) continue;
      const vol = volumesRef.current.get(owner.id) ?? 1;
      const prev = byUser.get(owner.id);
      byUser.set(owner.id, {
        id: owner.id,
        name: owner.name || prev?.name || 'Member',
        avatarUrl: owner.avatarUrl ?? prev?.avatarUrl,
        isLocallyMuted: vol === 0,
        isSpeaking: speakingIdsRef.current.has(owner.id),
        isHandRaised: handRaisedIdsRef.current.has(owner.id),
        localVolume: vol,
        connectionQuality:
          connectionQualitiesRef.current.get(owner.id) ??
          prev?.connectionQuality ??
          'unknown',
        isHostMuted: hostMutedIdsRef.current.has(owner.id),
        isModerator: moderatorIdsRef.current.has(owner.id),
        isScreenSharing: sharingIds.has(owner.id) || !!prev?.isScreenSharing,
        isCameraOn: cameraIds.has(owner.id) || !!prev?.isCameraOn,
        isPlayingMusic: musicIds.has(owner.id) || !!prev?.isPlayingMusic,
        platform: owner.platform ?? prev?.platform,
      });
    }
    setParticipants([...byUser.values()]);
    refreshScreenShares();
    refreshCameraShares();
  }, [refreshScreenShares, refreshCameraShares]);

  /** Applies a guild voice-state snapshot (broadcast or from getVoiceState). */
  const applyVoiceState = useCallback(
    (state: GuildVoiceState) => {
      if (state.userId) selfIdRef.current = state.userId;
      hostMutedIdsRef.current = new Set(state.mutedIds ?? []);
      moderatorIdsRef.current = new Set(state.moderatorIds ?? []);
      if (Array.isArray(state.members)) {
        roomMembersRef.current = new Map(
          state.members.map((m) => [
            m.id,
            {
              id: m.id,
              name: m.name,
              avatarUrl: m.avatarUrl ?? null,
              platform: m.platform,
            },
          ]),
        );
      }
      setIsListenOnly(!!state.listenOnly);
      setRoomCount(state.count);
      setRoomMax(state.max);
      if (typeof state.canModerate === 'boolean') setCanModerate(state.canModerate);
      const self = selfIdRef.current;
      const muted = !!self && hostMutedIdsRef.current.has(self);
      isHostMutedRef.current = muted;
      setIsHostMuted(muted);
      refreshParticipants();
    },
    [refreshParticipants],
  );

  /** Applies deafen + per-user volume to one consumer's playback. */
  const applyPlayback = useCallback((userId: string) => {
    const consumerId = userConsumersRef.current.get(userId);
    const entry = consumerId ? consumersRef.current.get(consumerId) : undefined;
    if (!entry) return;
    const vol = isDeafenedRef.current ? 0 : (volumesRef.current.get(userId) ?? 1);
    if (vol === 0) {
      if (!entry.consumer.paused) entry.consumer.pause();
      return;
    }
    if (entry.consumer.paused) entry.consumer.resume();
    try {
      (entry.consumer.track as unknown as VolumeTrack)._setVolume?.(vol);
    } catch {
      // Older react-native-webrtc without per-track volume: on/off still works.
    }
  }, []);

  const setMicEnabled = useCallback((enabled: boolean) => {
    const producer = producerRef.current;
    if (producer && !producer.closed) {
      if (enabled) producer.resume();
      else producer.pause();
    }
    isMutedRef.current = !enabled;
    setIsMuted(!enabled);
  }, []);

  const dropConsumerForUser = useCallback((userId: string) => {
    const consumerId = userConsumersRef.current.get(userId);
    if (!consumerId) return;
    consumersRef.current.get(consumerId)?.consumer.close();
    consumersRef.current.delete(consumerId);
    userConsumersRef.current.delete(userId);
  }, []);

  const stopStatsMonitor = useCallback(() => {
    if (statsTimerRef.current) {
      clearInterval(statsTimerRef.current);
      statsTimerRef.current = null;
    }
  }, []);

  const runStatsTick = useCallback(async () => {
    if (!sessionWantedRef.current) return;
    const mic = producerRef.current;
    let qualitiesChanged = false;

    if (mic && !mic.closed) {
      try {
        const report = await mic.getStats();
        const snap = readOutboundMicStats(report);
        if (snap) {
          const packets = snap.packetsSent;
          const lost = snap.packetsLost;
          const loss =
            deltaLossRate(uplinkPrevRef.current, packets, lost) ?? 0;
          uplinkPrevRef.current = { packets, lost };
          const sampleQuality = qualityFromLossAndRtt(
            loss,
            snap.roundTripTime,
          );
          const next = decideUplinkAdapt({
            quality: sampleQuality,
            weakStreak: weakStreakRef.current,
            goodStreak: goodStreakRef.current,
            currentlyWeak: uplinkWeakRef.current,
          });
          weakStreakRef.current = next.weakStreak;
          goodStreakRef.current = next.goodStreak;
          const wasWeak = uplinkWeakRef.current;
          uplinkWeakRef.current = next.currentlyWeak;
          if (wasWeak !== next.currentlyWeak) {
            setIsUplinkWeak(next.currentlyWeak);
          }

          // Quiet adapt — no toast. Backend also caps bitrate / pauses video.
          if (next.decision.bitrate !== appliedBitrateRef.current) {
            const ok = await applySelfHostedMicBitrate(
              mic,
              next.decision.bitrate,
            );
            if (ok) appliedBitrateRef.current = next.decision.bitrate;
          }
        }
      } catch (err) {
        console.warn('self-hosted uplink stats failed:', err);
      }
    }

    const inboundPrev = inboundPrevRef.current;
    const seenUsers = new Set<string>();
    for (const [consumerId, entry] of consumersRef.current) {
      const userId = entry.userId;
      seenUsers.add(userId);
      try {
        if (entry.consumer.closed) continue;
        const report = await entry.consumer.getStats();
        const snap = readInboundAudioStats(report);
        if (!snap) continue;
        const key = `${consumerId}:${userId}`;
        const prev = inboundPrev.get(key) ?? null;
        const loss = deltaLossRate(
          prev,
          snap.packetsReceived,
          snap.packetsLost,
        );
        inboundPrev.set(key, {
          packets: snap.packetsReceived,
          lost: snap.packetsLost,
        });
        if (loss == null) continue;
        const q = qualityFromLossAndRtt(loss, null);
        if (connectionQualitiesRef.current.get(userId) !== q) {
          connectionQualitiesRef.current.set(userId, q);
          qualitiesChanged = true;
        }
      } catch {
        /* consumer may have closed mid-tick */
      }
    }
    for (const key of [...inboundPrev.keys()]) {
      const userId = key.split(':')[1];
      if (userId && !seenUsers.has(userId)) inboundPrev.delete(key);
    }
    for (const userId of [...connectionQualitiesRef.current.keys()]) {
      if (!seenUsers.has(userId)) {
        connectionQualitiesRef.current.delete(userId);
        qualitiesChanged = true;
      }
    }

    if (qualitiesChanged) refreshParticipants();
  }, [refreshParticipants]);

  const startStatsMonitor = useCallback(() => {
    stopStatsMonitor();
    uplinkPrevRef.current = null;
    inboundPrevRef.current = new Map();
    weakStreakRef.current = 0;
    goodStreakRef.current = 0;
    uplinkWeakRef.current = false;
    appliedBitrateRef.current = SELF_HOSTED_BITRATE_GOOD;
    setIsUplinkWeak(false);
    statsTimerRef.current = setInterval(() => {
      void runStatsTick();
    }, SELF_HOSTED_STATS_INTERVAL_MS);
  }, [stopStatsMonitor, runStatsTick]);

  /** Closes every WebRTC object + the mic. Leaves the socket alone. */
  const teardownMedia = useCallback(() => {
    cuesArmedRef.current = false;
    stopStatsMonitor();
    connectionQualitiesRef.current.clear();
    uplinkPrevRef.current = null;
    inboundPrevRef.current = new Map();
    weakStreakRef.current = 0;
    goodStreakRef.current = 0;
    uplinkWeakRef.current = false;
    appliedBitrateRef.current = SELF_HOSTED_BITRATE_GOOD;
    setIsUplinkWeak(false);
    if (rejoinTimerRef.current) {
      clearTimeout(rejoinTimerRef.current);
      rejoinTimerRef.current = null;
    }
    producerRef.current?.close();
    producerRef.current = null;
    screenProducerRef.current?.close();
    screenProducerRef.current = null;
    cameraProducerRef.current?.close();
    cameraProducerRef.current = null;
    try {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {
      // ignore
    }
    screenStreamRef.current = null;
    try {
      cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {
      // ignore
    }
    cameraStreamRef.current = null;
    localCameraStreamURLRef.current = null;
    cameraFacingRef.current = 'user';
    switchingCameraRef.current = false;
    isScreenSharingRef.current = false;
    isCameraOnRef.current = false;
    setIsScreenSharing(false);
    setIsCameraOn(false);
    setCameraFacing('user');
    setVoiceScreenSharing(false);
    setScreenShares([]);
    setCameraShares([]);
    selectedShareIdRef.current = null;
    selectedCameraIdRef.current = null;
    setSelectedShareId(null);
    setSelectedCameraId(null);
    try {
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {
      // ignore
    }
    micStreamRef.current = null;
    for (const { consumer } of consumersRef.current.values()) consumer.close();
    consumersRef.current.clear();
    userConsumersRef.current.clear();
    for (const { consumer } of videoConsumersRef.current.values()) {
      try {
        consumer.close();
      } catch {
        /* ignore */
      }
    }
    videoConsumersRef.current.clear();
    for (const { consumer } of musicConsumersRef.current.values()) {
      try {
        consumer.close();
      } catch {
        /* ignore */
      }
    }
    musicConsumersRef.current.clear();
    producerOwnersRef.current.clear();
    roomMembersRef.current.clear();
    handRaisedIdsRef.current.clear();
    speakingIdsRef.current.clear();
    sendTransportRef.current?.close();
    recvTransportRef.current?.close();
    sendTransportRef.current = null;
    recvTransportRef.current = null;
    deviceRef.current = null;
    AudioSession.stopAudioSession().catch(() => {});
  }, [stopStatsMonitor]);

  const closeSocket = useCallback(() => {
    const socket = socketRef.current;
    socketRef.current = null;
    if (socket) {
      socket.removeAllListeners();
      socket.disconnect();
    }
  }, []);

  const resetUiState = useCallback(() => {
    setParticipants([]);
    setIsMuted(false);
    setIsLocalHandRaised(false);
    setIsDeafened(false);
    setIsPushToTalk(false);
    isMutedRef.current = false;
    isDeafenedRef.current = false;
    isPushToTalkRef.current = false;
    volumesRef.current.clear();
    hostMutedIdsRef.current = new Set();
    moderatorIdsRef.current = new Set();
    setCanModerate(false);
    isHostMutedRef.current = false;
    setIsHostMuted(false);
    setIsListenOnly(false);
    setRoomCount(undefined);
    setRoomMax(undefined);
  }, []);

  const leave = useCallback(() => {
    sessionWantedRef.current = false;
    rejoinAttemptsRef.current = 0;
    reconnectStartedAtRef.current = null;
    void unloadVoiceCues();
    stopVoiceBackground();
    teardownMedia();
    closeSocket();
    resetUiState();
    setErrorMessage(undefined);
    setStatus('idle');
    // Chat headset polls occupancy — nudge it now so count/avatars drop.
    emitVoiceOccupancyChanged();
  }, [teardownMedia, closeSocket, resetUiState]);

  const consumeProducer = useCallback(
    async (
      recvTransport: mediasoupTypes.Transport,
      socket: Socket,
      producerId: string,
      ownerUserId: string,
      meta?: {
        kind?: 'audio' | 'video';
        source?: 'mic' | 'screen' | 'camera' | 'music';
      },
    ) => {
      const device = deviceRef.current;
      if (!device) return;
      const owner = producerOwnersRef.current.get(producerId);
      const kind = meta?.kind ?? owner?.kind ?? 'audio';
      const source = meta?.source ?? owner?.source ?? 'mic';
      const isVideo =
        kind === 'video' || source === 'screen' || source === 'camera';
      const isMusic = source === 'music';

      // Playing your own mic back is the "I hear myself, a second later" echo.
      // The server already omits it from getProducers; this also covers a
      // newProducer that races in before that filter, or a second socket.
      if (
        !isVideo &&
        !isMusic &&
        selfIdRef.current &&
        ownerUserId === selfIdRef.current
      ) {
        return;
      }

      // Mic: one per user. Video/music: one consumer per producer.
      const previousConsumerId = isVideo
        ? videoConsumersRef.current.get(producerId)?.consumer.id
        : isMusic
          ? musicConsumersRef.current.get(producerId)?.consumer.id
          : userConsumersRef.current.get(ownerUserId);

      const params = await emitAsync<{
        id: string;
        producerId: string;
        kind: 'audio' | 'video';
        rtpParameters: unknown;
      }>(socket, 'consume', {
        transportId: recvTransport.id,
        producerId,
        rtpCapabilities: device.rtpCapabilities,
      });

      const consumer = await recvTransport.consume({
        id: params.id,
        producerId: params.producerId,
        kind: params.kind,
        rtpParameters: params.rtpParameters as never,
      });

      if (previousConsumerId && previousConsumerId !== consumer.id) {
        if (isVideo) {
          const old = videoConsumersRef.current.get(producerId);
          try {
            old?.consumer.close();
          } catch {
            /* already closed */
          }
          videoConsumersRef.current.delete(producerId);
        } else if (isMusic) {
          const old = musicConsumersRef.current.get(producerId);
          try {
            old?.consumer.close();
          } catch {
            /* already closed */
          }
          musicConsumersRef.current.delete(producerId);
          consumersRef.current.delete(previousConsumerId);
        } else {
          const old = consumersRef.current.get(previousConsumerId);
          if (old) {
            try {
              old.consumer.close();
            } catch {
              /* already closed */
            }
            consumersRef.current.delete(previousConsumerId);
          }
        }
      }

      await emitAsync(socket, 'resumeConsumer', { consumerId: consumer.id });

      if (isVideo) {
        try {
          (consumer.track as unknown as { enabled: boolean }).enabled = true;
        } catch {
          /* older webrtc builds expose enabled as read-only */
        }
        const stream = new MediaStream([consumer.track as never]);
        videoConsumersRef.current.set(producerId, {
          consumer,
          stream,
          streamURL: stream.toURL(),
          userId: ownerUserId,
        });
        refreshParticipants();
        return;
      }

      consumersRef.current.set(consumer.id, { consumer, userId: ownerUserId });
      if (isMusic) {
        musicConsumersRef.current.set(producerId, {
          consumer,
          userId: ownerUserId,
        });
        const vol = isDeafenedRef.current ? 0 : 1;
        if (vol === 0) {
          if (!consumer.paused) consumer.pause();
        } else {
          if (consumer.paused) consumer.resume();
          try {
            (consumer.track as unknown as VolumeTrack)._setVolume?.(vol);
          } catch {
            /* older webrtc */
          }
        }
        refreshParticipants();
        return;
      }
      userConsumersRef.current.set(ownerUserId, consumer.id);
      applyPlayback(ownerUserId);
      refreshParticipants();
    },
    [applyPlayback, refreshParticipants],
  );

  const attachSocketEvents = useCallback(
    (socket: Socket) => {
      socket.on('newProducer', (payload: RemoteProducer) => {
        // One user can produce more than once (a reconnect re-produces), so
        // the beep keys off the roster, not off the producer event.
        const kind = payload.kind ?? 'audio';
        const source =
          payload.source ?? (kind === 'video' ? 'screen' : 'mic');
        const isNewPeer = !roomMembersRef.current.has(payload.userId);
        if (
          isNewPeer &&
          source === 'mic' &&
          cuesArmedRef.current &&
          !isDeafenedRef.current
        ) {
          playVoiceCue('join');
        }
        const prevMember = roomMembersRef.current.get(payload.userId);
        producerOwnersRef.current.set(payload.producerId, {
          id: payload.userId,
          name: payload.userName,
          avatarUrl: payload.avatarUrl,
          kind,
          source,
          platform: payload.platform ?? prevMember?.platform,
        });
        roomMembersRef.current.set(payload.userId, {
          id: payload.userId,
          name: payload.userName,
          avatarUrl: payload.avatarUrl,
          platform: payload.platform ?? prevMember?.platform,
        });
        refreshParticipants();
        const recvTransport = recvTransportRef.current;
        if (recvTransport) {
          consumeProducer(
            recvTransport,
            socket,
            payload.producerId,
            payload.userId,
            { kind, source },
          ).catch((err) =>
            console.warn('Failed to consume new producer:', err),
          );
        }
      });

      socket.on('producerClosed', (payload: { producerId: string }) => {
        const owner = producerOwnersRef.current.get(payload.producerId);
        producerOwnersRef.current.delete(payload.producerId);
        const video = videoConsumersRef.current.get(payload.producerId);
        const music = musicConsumersRef.current.get(payload.producerId);
        if (video) {
          try {
            video.consumer.close();
          } catch {
            /* already closed */
          }
          videoConsumersRef.current.delete(payload.producerId);
        } else if (music) {
          try {
            music.consumer.close();
          } catch {
            /* already closed */
          }
          consumersRef.current.delete(music.consumer.id);
          musicConsumersRef.current.delete(payload.producerId);
        } else if (owner && owner.source === 'mic') {
          dropConsumerForUser(owner.id);
        }
        refreshParticipants();
      });

      socket.on('peerLeft', (payload: { userId: string }) => {
        if (cuesArmedRef.current && !isDeafenedRef.current) playVoiceCue('leave');
        for (const [producerId, owner] of [...producerOwnersRef.current]) {
          if (owner.id !== payload.userId) continue;
          producerOwnersRef.current.delete(producerId);
          const video = videoConsumersRef.current.get(producerId);
          if (video) {
            try {
              video.consumer.close();
            } catch {
              /* already closed */
            }
            videoConsumersRef.current.delete(producerId);
          }
          const music = musicConsumersRef.current.get(producerId);
          if (music) {
            try {
              music.consumer.close();
            } catch {
              /* already closed */
            }
            consumersRef.current.delete(music.consumer.id);
            musicConsumersRef.current.delete(producerId);
          }
        }
        roomMembersRef.current.delete(payload.userId);
        dropConsumerForUser(payload.userId);
        volumesRef.current.delete(payload.userId);
        handRaisedIdsRef.current.delete(payload.userId);
        speakingIdsRef.current.delete(payload.userId);
        refreshParticipants();

        // Reconnect race fallback: if the peer already re-produced on a new
        // socket, getProducers still lists them — re-consume so we don't stay silent.
        const recvTransport = recvTransportRef.current;
        if (!recvTransport || !sessionWantedRef.current) return;
        emitAsync<RemoteProducer[]>(socket, 'getProducers')
          .then((producers) => {
            if (!sessionWantedRef.current) return;
            let restored = false;
            for (const p of producers) {
              const kind = p.kind ?? 'audio';
              const source = p.source ?? (kind === 'video' ? 'screen' : 'mic');
              producerOwnersRef.current.set(p.producerId, {
                id: p.userId,
                name: p.userName,
                avatarUrl: p.avatarUrl,
                kind,
                source,
                platform: p.platform,
              });
              roomMembersRef.current.set(p.userId, {
                id: p.userId,
                name: p.userName,
                avatarUrl: p.avatarUrl,
                platform: p.platform,
              });
              if (p.userId !== payload.userId) continue;
              restored = true;
              consumeProducer(
                recvTransport,
                socket,
                p.producerId,
                p.userId,
                { kind, source },
              ).catch((err) =>
                console.warn('peerLeft re-consume failed:', err),
              );
            }
            if (restored) refreshParticipants();
          })
          .catch((err) => console.warn('peerLeft getProducers failed:', err));
      });

      socket.on('handRaised', (payload: { userId: string; raised: boolean }) => {
        if (payload.raised) {
          // Beep once when a hand goes up (not on repeats / when deafened).
          if (!handRaisedIdsRef.current.has(payload.userId) && !isDeafenedRef.current) {
            playHandRaiseCue();
          }
          handRaisedIdsRef.current.add(payload.userId);
        } else {
          handRaisedIdsRef.current.delete(payload.userId);
        }
        refreshParticipants();
      });

      socket.on('speaking', (payload: { userIds: string[] }) => {
        speakingIdsRef.current = new Set(payload.userIds ?? []);
        refreshParticipants();
      });

      socket.on('voiceState', (payload: GuildVoiceState) => {
        applyVoiceState(payload);
      });

      socket.on('kicked', (payload: { by?: string; banned?: boolean }) => {
        sessionWantedRef.current = false;
        stopVoiceBackground();
        teardownMedia();
        closeSocket();
        resetUiState();
        setErrorMessage(
          payload?.banned
            ? 'You have been banned from this voice channel by the org owner.'
            : payload?.by === 'another device'
              ? 'You joined voice from another device, so this one was disconnected.'
              : payload?.by
                ? `You were removed from the voice channel by ${payload.by}.`
                : 'You were removed from the voice channel.',
        );
        setStatus('error');
      });

      socket.on('disconnect', (reason: string) => {
        // Our own leave() → nothing to do. Anything else is a dropped
        // connection: tear down the dead transports and try to get back in
        // for up to 1 minute, then exit so Join works again.
        if (!sessionWantedRef.current) return;
        if (cuesArmedRef.current) playVoiceCue('leave');
        cuesArmedRef.current = false;
        console.warn('Voice socket disconnected:', reason);
        teardownMedia();
        closeSocket();
        if (reconnectStartedAtRef.current === null) {
          reconnectStartedAtRef.current = Date.now();
          emitToast('Network dropped — reconnecting for up to 1 min…');
        }
        const elapsed = Date.now() - (reconnectStartedAtRef.current ?? Date.now());
        rejoinAttemptsRef.current += 1;
        const delay = voiceRejoinDelayMs(rejoinAttemptsRef.current, elapsed);
        if (delay !== null) {
          setStatus('connecting');
          rejoinTimerRef.current = setTimeout(() => {
            rejoinTimerRef.current = null;
            if (sessionWantedRef.current) joinRef.current().catch(() => {});
          }, delay);
        } else {
          sessionWantedRef.current = false;
          reconnectStartedAtRef.current = null;
          rejoinAttemptsRef.current = 0;
          stopVoiceBackground();
          resetUiState();
          setErrorMessage('Could not reconnect in 1 min — tap Join to get back in.');
          setStatus('error');
        }
      });
    },
    [
      consumeProducer,
      dropConsumerForUser,
      refreshParticipants,
      applyVoiceState,
      teardownMedia,
      closeSocket,
      resetUiState,
    ],
  );

  const join = useCallback(async () => {
    if (joiningRef.current) return;
    joiningRef.current = true;
    void logVoiceJoin(room, 'click');
    sessionWantedRef.current = true;
    setErrorMessage(undefined);
    setStatus('connecting');
    try {
      // Mic first: a denied permission should fail fast, before we have a
      // socket + server-side transports to clean up. Explicit constraints —
      // without echoCancellation the loudspeaker's own output gets picked
      // back up by the mic and bounces back to everyone else in the room.
      // @livekit/react-native-webrtc's MediaTrackConstraints typing hasn't
      // caught up with these (standard WebRTC) constraints — cast past it.
      // AudioSession starts AFTER connected (same as hosted) — starting it
      // here used to overlay OEM dialer UI and crash on return to Join.
      const stream = await mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          // These goog* keys are what react-native-webrtc's ADM actually reads
          // on Android. Without them the speaker plays the room back into the
          // mic and the user hears their own voice repeat.
          googEchoCancellation: true,
          googNoiseSuppression: true,
          googAutoGainControl: true,
          googHighpassFilter: true,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any,
        video: false,
      });
      micStreamRef.current = stream as unknown as typeof micStreamRef.current;
      const track = stream.getAudioTracks()[0] as unknown as MediaStreamTrack;

      // Keep-alive FGS starts from the AppState effect after connected —
      // not here on Join (that was minimizing the app mid-connect).

      const socket = connectVoiceSocket(
        authToken,
        room,
        room === 'direct' ? peerId ?? undefined : undefined,
        room === 'game' ? gameRoomId ?? undefined : undefined,
        room === 'direct' ? isDirectCallVideo() : undefined,
      );
      socketRef.current = socket;
      await new Promise<void>((resolve, reject) => {
        const onConnect = () => {
          cleanup();
          resolve();
        };
        const onError = (err: unknown) => {
          cleanup();
          reject(err instanceof Error ? err : new Error(String((err as any)?.message ?? err)));
        };
        const cleanup = () => {
          socket.off('connect', onConnect);
          socket.off('connect_error', onError);
        };
        socket.once('connect', onConnect);
        socket.once('connect_error', onError);
      });
      attachSocketEvents(socket);

      const routerRtpCapabilities = await emitAsync(socket, 'getRtpCapabilities');
      const device = new Device({ handlerName: 'ReactNative106' });
      await device.load({ routerRtpCapabilities: routerRtpCapabilities as never });
      deviceRef.current = device;

      const sendParams = await emitAsync<mediasoupTypes.TransportOptions>(socket, 'createTransport');
      const sendTransport = device.createSendTransport(sendParams);
      sendTransportRef.current = sendTransport;
      sendTransport.on('connect', ({ dtlsParameters }, callback, errback) => {
        emitAsync(socket, 'connectTransport', { transportId: sendTransport.id, dtlsParameters })
          .then(() => callback())
          .catch(errback);
      });
      sendTransport.on(
        'produce',
        ({ kind, rtpParameters, appData }, callback, errback) => {
          const source =
            appData && typeof appData === 'object' && 'source' in appData
              ? (appData as { source?: string }).source
              : undefined;
          emitAsync<{ id: string }>(socket, 'produce', {
            transportId: sendTransport.id,
            kind,
            rtpParameters,
            source,
          })
            .then((res) => callback({ id: res.id }))
            .catch(errback);
        },
      );

      const recvParams = await emitAsync<mediasoupTypes.TransportOptions>(socket, 'createTransport');
      const recvTransport = device.createRecvTransport(recvParams);
      recvTransport.on('connect', ({ dtlsParameters }, callback, errback) => {
        emitAsync(socket, 'connectTransport', { transportId: recvTransport.id, dtlsParameters })
          .then(() => callback())
          .catch(errback);
      });
      recvTransportRef.current = recvTransport;

      const producer = await sendTransport.produce({
        track,
        encodings: STABLE_MIC_PRODUCE.encodings.map((e) => ({ ...e })),
        codecOptions: { ...STABLE_MIC_PRODUCE.codecOptions },
        appData: { source: 'mic' },
      });
      producerRef.current = producer;
      appliedBitrateRef.current = SELF_HOSTED_BITRATE_GOOD;
      // Carry mute / PTT across a reconnect (deafen does not pause the mic).
      if (isMutedRef.current || isPushToTalkRef.current) {
        producer.pause();
      }

      const existingProducers = await emitAsync<RemoteProducer[]>(socket, 'getProducers');
      for (const p of existingProducers) {
        const kind = p.kind ?? 'audio';
        const source = p.source ?? (kind === 'video' ? 'screen' : 'mic');
        producerOwnersRef.current.set(p.producerId, {
          id: p.userId,
          name: p.userName,
          avatarUrl: p.avatarUrl,
          kind,
          source,
          platform: p.platform,
        });
        roomMembersRef.current.set(p.userId, {
          id: p.userId,
          name: p.userName,
          avatarUrl: p.avatarUrl,
          platform: p.platform,
        });
        if (p.handRaised) handRaisedIdsRef.current.add(p.userId);
      }
      // Pull the socket roster so we know our own user id (needed to show the
      // local camera preview) and, in guild, people who are already in even
      // if their producer handshake is still catching up.
      try {
        applyVoiceState(await emitAsync<GuildVoiceState>(socket, 'getVoiceState'));
      } catch (err) {
        console.warn('getVoiceState failed:', err);
      }
      refreshParticipants();
      for (const p of existingProducers) {
        try {
          const kind = p.kind ?? 'audio';
          const source = p.source ?? (kind === 'video' ? 'screen' : 'mic');
          await consumeProducer(
            recvTransport,
            socket,
            p.producerId,
            p.userId,
            { kind, source },
          );
        } catch (err) {
          console.warn('Failed to consume existing producer:', err);
        }
      }

      if (isLocalHandRaised) {
        emitAsync(socket, 'setHandRaised', { raised: true }).catch(() => {});
      }

      // `leave()` (or a newer `join()`) can land anywhere in the long async
      // chain above — mic permission, socket connect, transport negotiation
      // are each a real round trip. It resets sessionWantedRef/socketRef
      // immediately, but this call was already past that point and would
      // otherwise carry on to set `connected` regardless, silently undoing
      // an explicit Leave (or colliding with the newer session) once it
      // finally finishes. Tear down what this stale attempt just built
      // instead of committing it.
      if (!sessionWantedRef.current || socketRef.current !== socket) {
        try {
          producer.close();
        } catch {
          /* already closed */
        }
        try {
          sendTransport.close();
        } catch {
          /* already closed */
        }
        try {
          recvTransport.close();
        } catch {
          /* already closed */
        }
        try {
          socket.disconnect();
        } catch {
          /* already disconnected */
        }
        try {
          stream.getTracks().forEach((t) => t.stop());
        } catch {
          /* ignore */
        }
        return;
      }

      const wasReconnecting = reconnectStartedAtRef.current !== null;
      rejoinAttemptsRef.current = 0;
      reconnectStartedAtRef.current = null;
      setStatus('connected');
      emitVoiceOccupancyChanged();
      void logVoiceJoin(room, 'connected');
      preloadVoiceCues();
      cuesArmedRef.current = true;

      // Media AudioSession after the socket/media path is up — avoids OEM
      // dialer overlay mid-Join. Speaker forced so media mode isn't earpiece.
      // A failure here used to just be swallowed — the call showed
      // "connected" with the mic/speaker route never actually engaged, which
      // looks exactly like "everyone's joined but nobody can hear anyone".
      // One retry, then surface it instead of staying silent about it.
      try {
        await AudioSession.configureAudio({
          android: androidVoiceAudioConfig(),
        });
        await AudioSession.startAudioSession();
        await AudioSession.selectAudioOutput(
          Platform.OS === 'ios' ? 'force_speaker' : 'speaker',
        ).catch(() => undefined);
      } catch (err) {
        console.warn('AudioSession setup failed, retrying once:', err);
        try {
          await AudioSession.configureAudio({
            android: androidVoiceAudioConfig(),
          });
          await AudioSession.startAudioSession();
          await AudioSession.selectAudioOutput(
            Platform.OS === 'ios' ? 'force_speaker' : 'speaker',
          ).catch(() => undefined);
        } catch (retryErr) {
          console.warn('AudioSession setup failed again (continuing):', retryErr);
          emitToast("Audio didn't start — try leaving and rejoining voice if you can't hear others");
        }
      }
      setTimeout(() => {
        if (socketRef.current === socket) attachVoiceChanger();
      }, 300);
      startStatsMonitor();
    } catch (err: any) {
      // Never leave half a session behind: close whatever got created so
      // "Try Again" starts clean and the mic LED goes off.
      // Still inside the 1 min reconnect window → schedule another attempt.
      const reconnectStarted = reconnectStartedAtRef.current;
      const retryDelay =
        reconnectStarted !== null && sessionWantedRef.current
          ? voiceRejoinDelayMs(
              rejoinAttemptsRef.current + 1,
              Date.now() - reconnectStarted,
            )
          : null;
      stopVoiceBackground();
      teardownMedia();
      closeSocket();
      if (retryDelay !== null) {
        rejoinAttemptsRef.current += 1;
        setStatus('connecting');
        rejoinTimerRef.current = setTimeout(() => {
          rejoinTimerRef.current = null;
          if (sessionWantedRef.current) joinRef.current().catch(() => {});
        }, retryDelay);
        return;
      }
      sessionWantedRef.current = false;
      reconnectStartedAtRef.current = null;
      rejoinAttemptsRef.current = 0;
      setErrorMessage(
        reconnectStarted !== null
          ? 'Could not reconnect in 1 min — tap Join to get back in.'
          : (err?.message ?? 'Could not join voice channel'),
      );
      setStatus('error');
      void logVoiceJoin(
        room,
        'error',
        err?.message ?? 'Could not join voice channel',
      );
    } finally {
      joiningRef.current = false;
    }
  }, [
    authToken,
    room,
    peerId,
    gameRoomId,
    attachSocketEvents,
    consumeProducer,
    refreshParticipants,
    applyVoiceState,
    teardownMedia,
    closeSocket,
    isLocalHandRaised,
    startStatsMonitor,
  ]);
  joinRef.current = join;

  // The hook lives in VoiceContext; unmount == deactivate. Make sure the mic
  // and the socket never outlive it.
  useEffect(() => {
    return () => {
      sessionWantedRef.current = false;
      stopVoiceBackground();
      teardownMedia();
      closeSocket();
    };
  }, [teardownMedia, closeSocket]);

  const toggleMute = useCallback(() => {
    if (isPushToTalkRef.current) return;
    if (isHostMutedRef.current) {
      emitToast('A host muted you. Raise your hand to ask for the mic.');
      return;
    }
    setMicEnabled(isMutedRef.current);
  }, [setMicEnabled]);

  const setParticipantVolume = useCallback(
    (participantId: string, volume: number) => {
      const clamped = Math.max(0, Math.min(1, volume));
      volumesRef.current.set(participantId, clamped);
      applyPlayback(participantId);
      refreshParticipants();
    },
    [applyPlayback, refreshParticipants],
  );

  const toggleParticipantMute = useCallback(
    (participantId: string) => {
      const current = volumesRef.current.get(participantId) ?? 1;
      setParticipantVolume(participantId, current === 0 ? 1 : 0);
    },
    [setParticipantVolume],
  );

  const toggleHandRaise = useCallback(() => {
    setIsLocalHandRaised((prev) => {
      const next = !prev;
      const socket = socketRef.current;
      if (socket?.connected) {
        emitAsync(socket, 'setHandRaised', { raised: next }).catch((err) =>
          console.warn('setHandRaised failed:', err),
        );
      }
      return next;
    });
  }, []);

  const kickParticipant = useCallback((participantId: string) => {
    const socket = socketRef.current;
    if (!socket?.connected) return;
    emitAsync(socket, 'kick', { userId: participantId }).catch((err) =>
      console.warn('kick failed:', err),
    );
  }, []);

  const toggleDeafen = useCallback(() => {
    const next = !isDeafenedRef.current;
    isDeafenedRef.current = next;
    setIsDeafened(next);
    // Deafen only silences incoming audio — mic stays under mute / PTT control.
    for (const userId of userConsumersRef.current.keys()) applyPlayback(userId);
    for (const { consumer } of musicConsumersRef.current.values()) {
      if (next) {
        if (!consumer.paused) consumer.pause();
      } else if (consumer.paused) {
        consumer.resume();
      }
      try {
        (consumer.track as unknown as VolumeTrack)._setVolume?.(next ? 0 : 1);
      } catch {
        /* older webrtc */
      }
    }
  }, [applyPlayback]);

  const togglePushToTalk = useCallback(() => {
    const next = !isPushToTalkRef.current;
    isPushToTalkRef.current = next;
    setIsPushToTalk(next);
    if (next) {
      setMicEnabled(false);
    } else {
      setMicEnabled(true);
    }
  }, [setMicEnabled]);

  const pttStart = useCallback(() => {
    if (!isPushToTalkRef.current) return;
    setMicEnabled(true);
  }, [setMicEnabled]);

  const pttStop = useCallback(() => {
    if (!isPushToTalkRef.current) return;
    setMicEnabled(false);
  }, [setMicEnabled]);

  // Call timer starts as soon as this client is in the room, even alone.
  // Reconnect keeps the original start; leave / fatal error clears it.
  useEffect(() => {
    if (status === 'connected') {
      setConnectedAt((prev) => prev ?? Date.now());
    } else if (status === 'idle' || status === 'error') {
      setConnectedAt(null);
    }
  }, [status]);

  // FGS when connected + background. connectedAt is sticky across mute toggles.
  const voiceBgConnectedAtRef = useRef<number | null>(null);
  const directAnsweredAt = useDirectCallAnsweredAt();
  useEffect(() => {
    if (status !== 'connected') {
      voiceBgConnectedAtRef.current = null;
      stopVoiceBackground();
      return;
    }
    if (voiceBgConnectedAtRef.current == null) {
      voiceBgConnectedAtRef.current = Date.now();
    }
    // 1-on-1: 0 keeps the notification on "Calling…" until the peer picks up.
    const notificationStartMs =
      room === 'direct' ? directAnsweredAt ?? 0 : voiceBgConnectedAtRef.current;
    const peerName = getDirectCallSession().peer?.name ?? '';
    const title =
      room === 'guild'
        ? 'Guild Voice'
        : room === 'organization'
          ? 'Organization Voice'
          : room === 'game'
          ? 'Game Voice'
          : room === 'direct'
            ? peerName || 'Call'
            : 'Team Voice';
    const text =
      room === 'direct'
        ? 'Ongoing call. Tap to return.'
        : 'You are in voice. Tap to return to the voice channel.';
    let graceTimer: ReturnType<typeof setTimeout> | null = null;

    const pushNow = () => {
      startVoiceBackground(title, text, {
        muted: isMuted,
        deafened: isDeafened,
        room,
        gameRoomId: gameRoomId ?? undefined,
        peerId: peerId ?? undefined,
        connectedAtMs: notificationStartMs,
        peerName,
      });
    };
    const pushIfBackgrounded = (appState: AppStateStatus) => {
      // 1-on-1 is a phone call: keep the ongoing notification up even while
      // the call screen is open, so switching to another app never drops it.
      if (room === 'direct') {
        pushNow();
        return;
      }
      if (appState !== 'background') return;
      const startedAt = voiceBgConnectedAtRef.current ?? Date.now();
      const wait = Math.max(0, 2500 - (Date.now() - startedAt));
      if (graceTimer) clearTimeout(graceTimer);
      if (wait === 0) {
        pushNow();
        return;
      }
      // Joined then immediately backgrounded — still show Mute/Unmute after grace.
      graceTimer = setTimeout(() => {
        graceTimer = null;
        if (AppState.currentState === 'background') pushNow();
      }, wait);
    };
    pushIfBackgrounded(AppState.currentState);
    const sub = AppState.addEventListener('change', pushIfBackgrounded);
    return () => {
      sub.remove();
      if (graceTimer) clearTimeout(graceTimer);
    };
  }, [status, isMuted, isDeafened, room, gameRoomId, peerId, directAnsweredAt]);

  // Mute / Deafen / Leave tapped on the notification itself (app backgrounded).
  useEffect(() => {
    return addVoiceNotificationActionListener((action) => {
      if (action === 'mute') toggleMute();
      else if (action === 'deafen') toggleDeafen();
      else if (action === 'leave') leave();
    });
  }, [toggleMute, toggleDeafen, leave]);

  const hostAction = useCallback((event: string, payload?: unknown) => {
    const socket = socketRef.current;
    if (!socket?.connected) return;
    emitAsync(socket, event, payload).catch((err) => {
      console.warn(`${event} failed:`, err);
      emitToast(err instanceof Error && err.message ? err.message : 'Could not do that. Try again.');
    });
  }, []);

  const muteAll = useCallback(() => hostAction('muteAll'), [hostAction]);
  const unmuteAll = useCallback(() => hostAction('unmuteAll'), [hostAction]);
  const setParticipantHostMuted = useCallback(
    (id: string, muted: boolean) => hostAction('muteUser', { userId: id, muted }),
    [hostAction],
  );

  const stopLocalScreenShare = useCallback(async () => {
    const socket = socketRef.current;
    const producer = screenProducerRef.current;
    if (producer && !producer.closed) {
      try {
        if (socket?.connected) {
          await emitAsync(socket, 'closeProducer', { producerId: producer.id });
        }
      } catch {
        /* best-effort */
      }
      try {
        producer.close();
      } catch {
        /* already closed */
      }
    }
    screenProducerRef.current = null;
    try {
      // react-native-webrtc only tears down its MediaProjection foreground
      // service (and dismisses the "screen is being shared" notification)
      // on release() — stop() alone just halts frame capture.
      screenStreamRef.current?.getTracks().forEach((t) => {
        t.stop();
        (t as unknown as { release?: () => void }).release?.();
      });
    } catch {
      /* ignore */
    }
    screenStreamRef.current = null;
    isScreenSharingRef.current = false;
    setIsScreenSharing(false);
    setVoiceScreenSharing(false);
    refreshParticipants();
  }, [refreshParticipants]);

  const stopLocalCamera = useCallback(async () => {
    const socket = socketRef.current;
    const producer = cameraProducerRef.current;
    if (producer && !producer.closed) {
      try {
        if (socket?.connected) {
          await emitAsync(socket, 'closeProducer', { producerId: producer.id });
        }
      } catch {
        /* best-effort */
      }
      try {
        producer.close();
      } catch {
        /* already closed */
      }
    }
    cameraProducerRef.current = null;
    releaseCameraStream(cameraStreamRef.current as unknown as CameraSwitchStream | null);
    cameraStreamRef.current = null;
    localCameraStreamURLRef.current = null;
    cameraFacingRef.current = 'user';
    switchingCameraRef.current = false;
    isCameraOnRef.current = false;
    setIsCameraOn(false);
    setCameraFacing('user');
    refreshParticipants();
  }, [refreshParticipants]);

  const toggleScreenShare = useCallback(() => {
    if (status !== 'connected') {
      emitToast('Join voice first to share your screen');
      return;
    }
    if (Platform.OS === 'web') {
      emitToast('Screen share is available on the Android app');
      return;
    }
    if (isScreenSharingRef.current) {
      void stopLocalScreenShare();
      return;
    }
    if (isLiveStreaming()) {
      emitToast('Stop Go Live before sharing your screen in voice');
      return;
    }
    if (isScreenRecording()) {
      emitToast('Stop screen recording before sharing in voice');
      return;
    }
    const sendTransport = sendTransportRef.current;
    if (!sendTransport) {
      emitToast('Voice is not ready yet');
      return;
    }
    void (async () => {
      try {
        // Camera + screen together is heavy — drop camera first.
        if (isCameraOnRef.current) {
          await stopLocalCamera();
        }
        // RN getDisplayMedia is video-only; mic stays on the separate producer.
        const stream = (await mediaDevices.getDisplayMedia()) as unknown as MediaStream;
        const track = stream.getVideoTracks()[0] as unknown as MediaStreamTrack;
        if (!track) {
          stream.getTracks().forEach((t) => t.stop());
          emitToast('Could not capture screen');
          return;
        }
        track.onended = () => {
          void stopLocalScreenShare();
        };
        const producer = await sendTransport.produce({
          track,
          appData: { source: 'screen' },
        });
        screenStreamRef.current = stream;
        screenProducerRef.current = producer;
        isScreenSharingRef.current = true;
        setIsScreenSharing(true);
        setVoiceScreenSharing(true);
        refreshParticipants();
        emitToast('Sharing screen — others can pick your share to watch');
      } catch (err: unknown) {
        const name =
          err && typeof err === 'object' && 'name' in err
            ? String((err as { name?: unknown }).name ?? '')
            : '';
        const message =
          err && typeof err === 'object' && 'message' in err
            ? String((err as { message?: unknown }).message ?? '')
            : '';
        const cancelled =
          name === 'NotAllowedError' ||
          name === 'AbortError' ||
          /NotAllowed|AbortError|PermissionDenied|denied|cancel/i.test(message);
        if (!cancelled) {
          console.warn('start screen share failed:', err);
          emitToast(message || 'Could not start screen share');
        }
      }
    })();
  }, [status, stopLocalScreenShare, stopLocalCamera, refreshParticipants]);

  const selectScreenShare = useCallback((shareId: string) => {
    selectedShareIdRef.current = shareId;
    setSelectedShareId(shareId);
  }, []);

  const selectCamera = useCallback((shareId: string) => {
    selectedCameraIdRef.current = shareId;
    setSelectedCameraId(shareId);
  }, []);

  const toggleCamera = useCallback(() => {
    if (status !== 'connected') {
      emitToast('Join voice first to turn on video');
      return;
    }
    if (Platform.OS === 'web') {
      emitToast('Video is available on the Android app');
      return;
    }
    if (isCameraOnRef.current) {
      void stopLocalCamera();
      return;
    }
    const sendTransport = sendTransportRef.current;
    if (!sendTransport) {
      emitToast('Voice is not ready yet');
      return;
    }
    void (async () => {
      try {
        if (Platform.OS === 'android') {
          const granted = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.CAMERA,
            {
              title: 'Camera Access',
              message:
                'Sacred Team Coach needs the camera to share video in this call.',
              buttonPositive: 'Allow',
              buttonNegative: 'Not Now',
            },
          );
          if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
            emitToast('Camera permission is required for video');
            return;
          }
        }
        // Screen + camera together is heavy — drop screen share first.
        if (isScreenSharingRef.current) {
          try {
            const screenProducer = screenProducerRef.current;
            const socket = socketRef.current;
            if (screenProducer && !screenProducer.closed && socket?.connected) {
              await emitAsync(socket, 'closeProducer', {
                producerId: screenProducer.id,
              });
            }
            screenProducer?.close();
          } catch {
            /* best-effort */
          }
          screenProducerRef.current = null;
          try {
            screenStreamRef.current?.getTracks().forEach((t) => t.stop());
          } catch {
            /* ignore */
          }
          screenStreamRef.current = null;
          isScreenSharingRef.current = false;
          setIsScreenSharing(false);
          setVoiceScreenSharing(false);
        }

        const stream = (await mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
          } as any,
          audio: false,
        })) as unknown as MediaStream;
        const track = stream.getVideoTracks()[0] as unknown as MediaStreamTrack;
        if (!track) {
          stream.getTracks().forEach((t) => t.stop());
          emitToast('Could not open camera');
          return;
        }
        track.onended = () => {
          void stopLocalCamera();
        };
        const producer = await sendTransport.produce({
          track,
          appData: { source: 'camera' },
        });
        cameraStreamRef.current = stream;
        cameraProducerRef.current = producer;
        localCameraStreamURLRef.current = stream.toURL();
        cameraFacingRef.current = 'user';
        setCameraFacing('user');
        isCameraOnRef.current = true;
        setIsCameraOn(true);
        refreshParticipants();
        emitToast('Camera on — others can select your video');
      } catch (err: unknown) {
        const name =
          err && typeof err === 'object' && 'name' in err
            ? String((err as { name?: unknown }).name ?? '')
            : '';
        const message =
          err && typeof err === 'object' && 'message' in err
            ? String((err as { message?: unknown }).message ?? '')
            : '';
        const cancelled =
          name === 'NotAllowedError' ||
          name === 'AbortError' ||
          /NotAllowed|AbortError|PermissionDenied|denied|cancel/i.test(message);
        if (!cancelled) {
          console.warn('start camera failed:', err);
          emitToast(
            /permission/i.test(message)
              ? 'Camera blocked — allow camera access in settings'
              : message || 'Could not turn camera on',
          );
        }
      }
    })();
  }, [status, stopLocalCamera, refreshParticipants]);

  // Android ignores facingMode changes on an already-open camera track, so
  // flip by re-opening the other lens and replacing the mediasoup producer
  // track. Nothing to do if the camera isn't on.
  const switchCamera = useCallback(() => {
    if (!isCameraOnRef.current || switchingCameraRef.current) return;
    const producer = cameraProducerRef.current;
    if (!producer || producer.closed) return;
    switchingCameraRef.current = true;
    const oldStream = cameraStreamRef.current;
    void (async () => {
      try {
        const result = await switchLocalCamera({
          currentFacing: cameraFacingRef.current,
          oldStream: oldStream as unknown as CameraSwitchStream | null,
          producer: producer as unknown as CameraSwitchProducer,
          getUserMedia: (constraints) =>
            mediaDevices.getUserMedia(constraints as never) as unknown as Promise<CameraSwitchStream>,
          isStillActive: () =>
            isCameraOnRef.current && cameraProducerRef.current === producer,
        });
        if (!result) return;
        if (!isCameraOnRef.current || cameraProducerRef.current !== producer) {
          releaseCameraStream(result.stream);
          return;
        }
        result.track.onended = () => {
          void stopLocalCamera();
        };
        cameraStreamRef.current = result.stream as unknown as MediaStream;
        localCameraStreamURLRef.current = result.streamURL;
        cameraFacingRef.current = result.facing;
        setCameraFacing(result.facing);
        refreshParticipants();
      } catch (err) {
        console.warn('switch camera failed:', err);
        emitToast('Could not flip camera');
        if (isCameraOnRef.current) {
          void stopLocalCamera();
        }
      } finally {
        switchingCameraRef.current = false;
      }
    })();
  }, [refreshParticipants, stopLocalCamera]);

  const startMusicShare = useCallback((_pick: { title: string; mime: string; uri: string }) => {
    emitToast('Music share on self-hosted voice is coming next — screen + camera work now.');
  }, []);

  const stopMusicShare = useCallback(() => {}, []);

  const screenShare = useMemo(() => {
    if (!screenShares.length) return null;
    return (
      screenShares.find((s) => s.shareId === selectedShareId) ??
      screenShares.find((s) => !s.isLocal) ??
      screenShares[0] ??
      null
    );
  }, [screenShares, selectedShareId]);

  const selectedCamera = useMemo(() => {
    if (!cameraShares.length) return null;
    return (
      cameraShares.find((s) => s.shareId === selectedCameraId) ??
      cameraShares.find((s) => !s.isLocal) ??
      cameraShares[0] ??
      null
    );
  }, [cameraShares, selectedCameraId]);

  const localCamera = useMemo(
    () => cameraShares.find((s) => s.isLocal) ?? null,
    [cameraShares],
  );
  const remoteCamera = useMemo(() => {
    if (selectedCamera && !selectedCamera.isLocal) return selectedCamera;
    return cameraShares.find((s) => !s.isLocal) ?? null;
  }, [cameraShares, selectedCamera]);

  return useMemo<VoiceChannelController>(
    () => ({
      status,
      errorMessage,
      connectedAt,
      participants,
      isMuted,
      isLocalHandRaised,
      isDeafened,
      isPushToTalk,
      isScreenSharing,
      screenShares,
      screenShare,
      selectScreenShare,
      isCameraOn,
      cameraFacing,
      localCamera,
      remoteCamera,
      cameraShares,
      cameraShare: selectedCamera,
      selectCamera,
      isUplinkWeak,
      musicShare: null,
      join,
      leave,
      toggleMute,
      toggleScreenShare,
      toggleCamera,
      switchCamera,
      startMusicShare,
      stopMusicShare,
      toggleParticipantMute,
      toggleHandRaise,
      setParticipantVolume,
      kickParticipant,
      toggleDeafen,
      togglePushToTalk,
      pttStart,
      pttStop,
      ...(room === 'guild'
        ? {
            room,
            canModerate,
            isHostMuted,
            isListenOnly,
            roomCount,
            roomMax,
            muteAll,
            unmuteAll,
            setParticipantHostMuted,
          }
        : { room }),
    }),
    [
      status,
      errorMessage,
      connectedAt,
      participants,
      isMuted,
      isLocalHandRaised,
      isDeafened,
      isPushToTalk,
      isScreenSharing,
      screenShares,
      screenShare,
      selectScreenShare,
      isCameraOn,
      cameraFacing,
      localCamera,
      remoteCamera,
      cameraShares,
      selectedCamera,
      selectCamera,
      isUplinkWeak,
      join,
      leave,
      toggleMute,
      toggleScreenShare,
      toggleCamera,
      switchCamera,
      startMusicShare,
      stopMusicShare,
      toggleParticipantMute,
      toggleHandRaise,
      setParticipantVolume,
      kickParticipant,
      toggleDeafen,
      togglePushToTalk,
      pttStart,
      pttStop,
      room,
      canModerate,
      isHostMuted,
      isListenOnly,
      roomCount,
      roomMax,
      muteAll,
      unmuteAll,
      setParticipantHostMuted,
    ],
  );
}
