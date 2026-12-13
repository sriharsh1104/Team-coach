import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Device, types as mediasoupTypes } from 'mediasoup-client';
import type { Socket } from 'socket.io-client';
import {
  connectVoiceSocket,
  logVoiceJoin,
  VoiceRoomKind,
} from '../api/voice';
import type {
  VoiceChannelController,
  VoiceClientPlatform,
  VoiceMusicShare,
  VoiceParticipant,
  VoiceVideoShare,
} from './types';

function emitAsync<T = unknown>(
  socket: Socket,
  event: string,
  payload?: unknown,
): Promise<T> {
  return new Promise((resolve, reject) => {
    socket.timeout(8000).emit(event, payload, (err: unknown, response: T) => {
      if (err) reject(err);
      else resolve(response);
    });
  });
}

type ProducerSource = 'mic' | 'screen' | 'camera' | 'music';

type RemoteProducer = {
  producerId: string;
  userId: string;
  userName: string;
  avatarUrl?: string | null;
  handRaised?: boolean;
  kind?: 'audio' | 'video';
  source?: ProducerSource;
  platform?: VoiceClientPlatform;
};

type ProducerOwner = {
  id: string;
  name: string;
  avatarUrl?: string | null;
  kind: 'audio' | 'video';
  source: ProducerSource;
  platform?: VoiceClientPlatform;
};

type RoomMember = {
  id: string;
  name: string;
  avatarUrl?: string | null;
  platform?: VoiceClientPlatform;
};

type GuildVoiceState = {
  listenOnly: boolean;
  mutedIds: string[];
  moderatorIds: string[];
  members?: RoomMember[];
  count: number;
  max: number;
  userId?: string;
  canModerate?: boolean;
};

type AudioConsumerEntry = {
  consumer: mediasoupTypes.Consumer;
  userId: string;
  source: 'mic' | 'music';
  audio: HTMLAudioElement;
};

type VideoConsumerEntry = {
  consumer: mediasoupTypes.Consumer;
  userId: string;
  stream: MediaStream;
};

function canCaptureDisplay(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices?.getDisplayMedia
  );
}

function canCaptureCamera(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia
  );
}

function mediaErrorName(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    return String((err as { name?: unknown }).name ?? '');
  }
  return '';
}

/** Map Chromium/WebView2 getUserMedia errors to actionable copy (esp. Windows). */
function friendlyMicError(err: unknown): string {
  const name = mediaErrorName(err);
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (
    name === 'NotFoundError' ||
    /requested device not found/i.test(raw) ||
    /device not found/i.test(raw)
  ) {
    return 'No microphone found. On Windows: Settings → Privacy & security → Microphone — allow desktop apps, then plug in or enable a mic and retry. You can still join listen-only.';
  }
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Microphone permission denied. Allow mic access for Sacred Esports in the OS / browser prompt, then retry.';
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return 'Microphone is busy or unavailable (another app may be using it). Close other call apps and retry.';
  }
  if (name === 'OverconstrainedError') {
    return 'Could not open the microphone with the requested settings. Retrying with defaults…';
  }
  return raw || 'Could not access microphone';
}

/**
 * Acquire a mic track with progressive fallbacks.
 * Returns null when no audioinput exists — caller may join listen-only.
 */
async function acquireMicStream(): Promise<MediaStream | null> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone APIs are not available in this environment');
  }

  let inputs = 0;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    inputs = devices.filter((d) => d.kind === 'audioinput').length;
  } catch {
    // enumerateDevices can throw before permission — continue to getUserMedia.
  }

  const attempts: MediaStreamConstraints[] = [
    {
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    },
    { audio: true, video: false },
  ];

  let lastErr: unknown;
  for (const constraints of attempts) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      if (stream.getAudioTracks()[0]) return stream;
      stream.getTracks().forEach((t) => t.stop());
    } catch (err) {
      lastErr = err;
      const name = mediaErrorName(err);
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        throw err;
      }
    }
  }

  if (
    inputs === 0 ||
    mediaErrorName(lastErr) === 'NotFoundError' ||
    /requested device not found/i.test(
      lastErr instanceof Error ? lastErr.message : '',
    )
  ) {
    return null;
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error(friendlyMicError(lastErr));
}

/**
 * Browser / Tauri mediasoup voice — same Contabo SFU as the mobile app.
 * Mic + camera + screen + music (file → Web Audio producer).
 */
export function useSelfHostedVoiceChannel(
  authToken: string,
  room: VoiceRoomKind = 'team',
  selfUserId?: string | null,
  peerId?: string | null,
  gameRoomId?: string | null,
): VoiceChannelController {
  const [status, setStatus] = useState<VoiceChannelController['status']>('idle');
  const [errorMessage, setErrorMessage] = useState<string | undefined>();
  const [participants, setParticipants] = useState<VoiceParticipant[]>([]);
  const [isMuted, setIsMuted] = useState(false);
  const [isDeafened, setIsDeafened] = useState(false);
  const [isLocalHandRaised, setIsLocalHandRaised] = useState(false);
  const [canModerate, setCanModerate] = useState(false);
  const [isHostMuted, setIsHostMuted] = useState(false);
  const [isListenOnly, setIsListenOnly] = useState(false);
  const [roomCount, setRoomCount] = useState<number | undefined>();
  const [roomMax, setRoomMax] = useState<number | undefined>();
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [screenShares, setScreenShares] = useState<VoiceVideoShare[]>([]);
  const [cameraShares, setCameraShares] = useState<VoiceVideoShare[]>([]);
  const [selectedShareId, setSelectedShareId] = useState<string | null>(null);
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(null);
  const [musicShare, setMusicShare] = useState<VoiceMusicShare | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const deviceRef = useRef<Device | null>(null);
  const sendTransportRef = useRef<mediasoupTypes.Transport | null>(null);
  const recvTransportRef = useRef<mediasoupTypes.Transport | null>(null);
  const producerRef = useRef<mediasoupTypes.Producer | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const screenProducerRef = useRef<mediasoupTypes.Producer | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const cameraProducerRef = useRef<mediasoupTypes.Producer | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const musicProducerRef = useRef<mediasoupTypes.Producer | null>(null);
  const musicAudioRef = useRef<HTMLAudioElement | null>(null);
  const musicCtxRef = useRef<AudioContext | null>(null);
  const musicObjectUrlRef = useRef<string | null>(null);
  const musicTitleRef = useRef<string | null>(null);
  const isScreenSharingRef = useRef(false);
  const isCameraOnRef = useRef(false);
  const isMusicSharingRef = useRef(false);
  const selectedShareIdRef = useRef<string | null>(null);
  const selectedCameraIdRef = useRef<string | null>(null);
  const selfIdRef = useRef<string | null>(null);
  const audioConsumersRef = useRef<Map<string, AudioConsumerEntry>>(new Map());
  const micByUserRef = useRef<Map<string, string>>(new Map());
  const musicByProducerRef = useRef<Map<string, string>>(new Map());
  const videoConsumersRef = useRef<Map<string, VideoConsumerEntry>>(new Map());
  const producerOwnersRef = useRef<Map<string, ProducerOwner>>(new Map());
  const roomMembersRef = useRef<Map<string, RoomMember>>(new Map());
  const speakingIdsRef = useRef<Set<string>>(new Set());
  const handRaisedIdsRef = useRef<Set<string>>(new Set());
  const hostMutedIdsRef = useRef<Set<string>>(new Set());
  const moderatorIdsRef = useRef<Set<string>>(new Set());
  const sessionWantedRef = useRef(false);
  const joiningRef = useRef(false);
  const isMutedRef = useRef(false);
  const isDeafenedRef = useRef(false);
  const isHostMutedRef = useRef(false);

  const refreshVideoShares = useCallback(
    (
      source: 'screen' | 'camera',
      setList: (v: VoiceVideoShare[]) => void,
      selectedRef: { current: string | null },
      setSelected: (v: string | null) => void,
      localOn: boolean,
      localProducerId: string | undefined,
      localStream: MediaStream | null,
    ) => {
      const self = selfIdRef.current;
      const next: VoiceVideoShare[] = [];
      if (localOn && self) {
        next.push({
          participantId: self,
          participantName: 'You',
          isLocal: true,
          stream: source === 'camera' ? localStream : null,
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
          stream: video?.stream ?? null,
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
      cameraStreamRef.current,
    );
  }, [refreshVideoShares]);

  const refreshMusicShare = useCallback(() => {
    if (isMusicSharingRef.current) {
      setMusicShare({
        title: musicTitleRef.current || 'Music',
        isLocal: true,
        fromName: 'You',
        status: 'playing',
      });
      return;
    }
    for (const owner of producerOwnersRef.current.values()) {
      if (owner.source !== 'music') continue;
      if (selfIdRef.current && owner.id === selfIdRef.current) continue;
      setMusicShare({
        title: 'Shared music',
        isLocal: false,
        fromName: owner.name || 'Member',
        status: 'playing',
      });
      return;
    }
    setMusicShare(null);
  }, []);

  const refreshParticipants = useCallback(() => {
    const list: VoiceParticipant[] = [];
    const screenIds = new Set<string>();
    const cameraIds = new Set<string>();
    const musicIds = new Set<string>();
    for (const owner of producerOwnersRef.current.values()) {
      if (owner.source === 'screen') screenIds.add(owner.id);
      if (owner.source === 'camera') cameraIds.add(owner.id);
      if (owner.source === 'music') musicIds.add(owner.id);
    }
    const self = selfIdRef.current;
    if (isScreenSharingRef.current && self) screenIds.add(self);
    if (isCameraOnRef.current && self) cameraIds.add(self);
    if (isMusicSharingRef.current && self) musicIds.add(self);

    for (const member of roomMembersRef.current.values()) {
      list.push({
        id: member.id,
        name: member.name,
        avatarUrl: member.avatarUrl,
        isSpeaking: speakingIdsRef.current.has(member.id),
        isHandRaised: handRaisedIdsRef.current.has(member.id),
        isHostMuted: hostMutedIdsRef.current.has(member.id),
        isModerator: moderatorIdsRef.current.has(member.id),
        isScreenSharing: screenIds.has(member.id),
        isCameraOn: cameraIds.has(member.id),
        isPlayingMusic: musicIds.has(member.id),
        platform: member.platform,
      });
    }
    list.sort((a, b) => a.name.localeCompare(b.name));
    setParticipants(list);
    refreshScreenShares();
    refreshCameraShares();
    refreshMusicShare();
  }, [refreshScreenShares, refreshCameraShares, refreshMusicShare]);

  const applyPlayback = useCallback((consumerId: string) => {
    const entry = audioConsumersRef.current.get(consumerId);
    if (!entry) return;
    const track = entry.consumer.track;
    if (!track) return;
    entry.audio.srcObject = new MediaStream([track]);
    entry.audio.muted = isDeafenedRef.current;
    entry.audio.volume = isDeafenedRef.current ? 0 : 1;
    void entry.audio.play().catch(() => undefined);
  }, []);

  const dropMicForUser = useCallback((userId: string) => {
    const consumerId = micByUserRef.current.get(userId);
    if (!consumerId) return;
    const entry = audioConsumersRef.current.get(consumerId);
    if (entry) {
      try {
        entry.consumer.close();
      } catch {
        /* already closed */
      }
      entry.audio.pause();
      entry.audio.srcObject = null;
      audioConsumersRef.current.delete(consumerId);
    }
    micByUserRef.current.delete(userId);
  }, []);

  const dropMusicProducer = useCallback((producerId: string) => {
    const consumerId = musicByProducerRef.current.get(producerId);
    if (!consumerId) return;
    const entry = audioConsumersRef.current.get(consumerId);
    if (entry) {
      try {
        entry.consumer.close();
      } catch {
        /* already closed */
      }
      entry.audio.pause();
      entry.audio.srcObject = null;
      audioConsumersRef.current.delete(consumerId);
    }
    musicByProducerRef.current.delete(producerId);
  }, []);

  const dropVideoProducer = useCallback((producerId: string) => {
    const entry = videoConsumersRef.current.get(producerId);
    if (!entry) return;
    try {
      entry.consumer.close();
    } catch {
      /* already closed */
    }
    entry.stream.getTracks().forEach((t) => t.stop());
    videoConsumersRef.current.delete(producerId);
  }, []);

  const stopLocalMusicMedia = useCallback(() => {
    try {
      musicProducerRef.current?.close();
    } catch {
      /* ignore */
    }
    musicProducerRef.current = null;
    if (musicAudioRef.current) {
      musicAudioRef.current.pause();
      musicAudioRef.current.src = '';
      musicAudioRef.current = null;
    }
    if (musicObjectUrlRef.current) {
      URL.revokeObjectURL(musicObjectUrlRef.current);
      musicObjectUrlRef.current = null;
    }
    if (musicCtxRef.current) {
      void musicCtxRef.current.close().catch(() => undefined);
      musicCtxRef.current = null;
    }
    musicTitleRef.current = null;
    isMusicSharingRef.current = false;
  }, []);

  const teardownMedia = useCallback(() => {
    for (const entry of audioConsumersRef.current.values()) {
      try {
        entry.consumer.close();
      } catch {
        /* ignore */
      }
      entry.audio.pause();
      entry.audio.srcObject = null;
    }
    audioConsumersRef.current.clear();
    micByUserRef.current.clear();
    musicByProducerRef.current.clear();
    for (const entry of videoConsumersRef.current.values()) {
      try {
        entry.consumer.close();
      } catch {
        /* ignore */
      }
      entry.stream.getTracks().forEach((t) => t.stop());
    }
    videoConsumersRef.current.clear();
    producerOwnersRef.current.clear();
    roomMembersRef.current.clear();
    speakingIdsRef.current.clear();
    handRaisedIdsRef.current.clear();
    try {
      producerRef.current?.close();
    } catch {
      /* ignore */
    }
    producerRef.current = null;
    try {
      screenProducerRef.current?.close();
    } catch {
      /* ignore */
    }
    screenProducerRef.current = null;
    try {
      cameraProducerRef.current?.close();
    } catch {
      /* ignore */
    }
    cameraProducerRef.current = null;
    stopLocalMusicMedia();
    try {
      sendTransportRef.current?.close();
    } catch {
      /* ignore */
    }
    try {
      recvTransportRef.current?.close();
    } catch {
      /* ignore */
    }
    sendTransportRef.current = null;
    recvTransportRef.current = null;
    deviceRef.current = null;
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    cameraStreamRef.current = null;
    isScreenSharingRef.current = false;
    isCameraOnRef.current = false;
    selfIdRef.current = null;
  }, [stopLocalMusicMedia]);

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
    setIsDeafened(false);
    setIsLocalHandRaised(false);
    setIsScreenSharing(false);
    setIsCameraOn(false);
    setScreenShares([]);
    setCameraShares([]);
    setSelectedShareId(null);
    setSelectedCameraId(null);
    setMusicShare(null);
    isMutedRef.current = false;
    isDeafenedRef.current = false;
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
    teardownMedia();
    closeSocket();
    resetUiState();
    setErrorMessage(undefined);
    setStatus('idle');
  }, [teardownMedia, closeSocket, resetUiState]);

  const applyVoiceState = useCallback(
    (state: GuildVoiceState) => {
      hostMutedIdsRef.current = new Set(state.mutedIds ?? []);
      moderatorIdsRef.current = new Set(state.moderatorIds ?? []);
      setIsListenOnly(!!state.listenOnly);
      setRoomCount(state.count);
      setRoomMax(state.max);
      if (typeof state.canModerate === 'boolean') {
        setCanModerate(state.canModerate);
      }
      if (state.userId) {
        selfIdRef.current = state.userId;
        const muted = hostMutedIdsRef.current.has(state.userId);
        isHostMutedRef.current = muted;
        setIsHostMuted(muted);
        const producer = producerRef.current;
        if (producer) {
          if (muted || isMutedRef.current) producer.pause();
          else producer.resume();
        }
      }
      if (state.members) {
        for (const m of state.members) {
          roomMembersRef.current.set(m.id, {
            id: m.id,
            name: m.name,
            avatarUrl: m.avatarUrl,
            platform: m.platform,
          });
        }
      }
      refreshParticipants();
    },
    [refreshParticipants],
  );

  const rememberMember = useCallback((payload: {
    userId: string;
    userName: string;
    avatarUrl?: string | null;
    platform?: VoiceClientPlatform;
  }) => {
    const prev = roomMembersRef.current.get(payload.userId);
    roomMembersRef.current.set(payload.userId, {
      id: payload.userId,
      name: payload.userName,
      avatarUrl: payload.avatarUrl,
      platform: payload.platform ?? prev?.platform,
    });
  }, []);

  const consumeProducer = useCallback(
    async (
      recvTransport: mediasoupTypes.Transport,
      socket: Socket,
      producerId: string,
      ownerUserId: string,
      meta?: {
        kind?: 'audio' | 'video';
        source?: ProducerSource;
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

      // Never play your own mic — that delayed copy is the self-echo.
      if (
        !isVideo &&
        !isMusic &&
        selfIdRef.current &&
        ownerUserId === selfIdRef.current
      ) {
        return;
      }

      const previousConsumerId = isVideo
        ? videoConsumersRef.current.get(producerId)?.consumer.id
        : isMusic
          ? musicByProducerRef.current.get(producerId)
          : micByUserRef.current.get(ownerUserId);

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
          dropVideoProducer(producerId);
        } else if (isMusic) {
          dropMusicProducer(producerId);
        } else {
          dropMicForUser(ownerUserId);
        }
      }

      await emitAsync(socket, 'resumeConsumer', { consumerId: consumer.id });

      if (isVideo) {
        const stream = new MediaStream([consumer.track]);
        videoConsumersRef.current.set(producerId, {
          consumer,
          userId: ownerUserId,
          stream,
        });
        refreshParticipants();
        return;
      }

      const audio = document.createElement('audio');
      audio.autoplay = true;
      audio.setAttribute('playsinline', 'true');
      audioConsumersRef.current.set(consumer.id, {
        consumer,
        userId: ownerUserId,
        source: isMusic ? 'music' : 'mic',
        audio,
      });
      if (isMusic) musicByProducerRef.current.set(producerId, consumer.id);
      else micByUserRef.current.set(ownerUserId, consumer.id);
      applyPlayback(consumer.id);
      refreshParticipants();
    },
    [
      applyPlayback,
      dropMicForUser,
      dropMusicProducer,
      dropVideoProducer,
      refreshParticipants,
    ],
  );

  const attachSocketEvents = useCallback(
    (socket: Socket) => {
      socket.on('newProducer', (payload: RemoteProducer) => {
        const kind = payload.kind ?? 'audio';
        const source =
          payload.source ?? (kind === 'video' ? 'screen' : 'mic');
        producerOwnersRef.current.set(payload.producerId, {
          id: payload.userId,
          name: payload.userName,
          avatarUrl: payload.avatarUrl,
          kind,
          source,
          platform: payload.platform,
        });
        rememberMember(payload);
        refreshParticipants();
        const recvTransport = recvTransportRef.current;
        if (recvTransport) {
          consumeProducer(
            recvTransport,
            socket,
            payload.producerId,
            payload.userId,
            { kind, source },
          ).catch((err) => console.warn('Failed to consume new producer:', err));
        }
      });

      socket.on('producerClosed', (payload: { producerId: string }) => {
        const owner = producerOwnersRef.current.get(payload.producerId);
        producerOwnersRef.current.delete(payload.producerId);
        if (videoConsumersRef.current.has(payload.producerId)) {
          dropVideoProducer(payload.producerId);
        } else if (musicByProducerRef.current.has(payload.producerId)) {
          dropMusicProducer(payload.producerId);
        } else if (owner && owner.source === 'mic') {
          dropMicForUser(owner.id);
        }
        refreshParticipants();
      });

      socket.on('peerLeft', (payload: { userId: string }) => {
        for (const [producerId, owner] of [...producerOwnersRef.current]) {
          if (owner.id !== payload.userId) continue;
          producerOwnersRef.current.delete(producerId);
          dropVideoProducer(producerId);
          dropMusicProducer(producerId);
        }
        roomMembersRef.current.delete(payload.userId);
        dropMicForUser(payload.userId);
        handRaisedIdsRef.current.delete(payload.userId);
        speakingIdsRef.current.delete(payload.userId);
        refreshParticipants();
      });

      socket.on('handRaised', (payload: { userId: string; raised: boolean }) => {
        if (payload.raised) handRaisedIdsRef.current.add(payload.userId);
        else handRaisedIdsRef.current.delete(payload.userId);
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

      socket.on('disconnect', () => {
        if (!sessionWantedRef.current) return;
        teardownMedia();
        closeSocket();
        sessionWantedRef.current = false;
        resetUiState();
        setErrorMessage('Disconnected from voice — tap Join to get back in.');
        setStatus('error');
      });
    },
    [
      applyVoiceState,
      closeSocket,
      consumeProducer,
      dropMicForUser,
      dropMusicProducer,
      dropVideoProducer,
      refreshParticipants,
      rememberMember,
      resetUiState,
      teardownMedia,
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
      let micWarning: string | undefined;
      let track: MediaStreamTrack | null = null;
      try {
        const stream = await acquireMicStream();
        if (stream) {
          micStreamRef.current = stream;
          track = stream.getAudioTracks()[0] ?? null;
          if (!track) {
            stream.getTracks().forEach((t) => t.stop());
            micStreamRef.current = null;
          }
        } else {
          micWarning =
            'No microphone found — joined listen-only. Enable a mic in Windows Privacy settings to speak.';
        }
      } catch (micErr: unknown) {
        const name = mediaErrorName(micErr);
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          throw new Error(friendlyMicError(micErr));
        }
        // Other mic failures: still join so the user can hear the room.
        micWarning = `${friendlyMicError(micErr)} Joined listen-only.`;
      }

      const socket = connectVoiceSocket(
        authToken,
        room,
        room === 'direct' ? peerId ?? undefined : undefined,
        room === 'game' ? gameRoomId ?? undefined : undefined,
      );
      socketRef.current = socket;
      await new Promise<void>((resolve, reject) => {
        const onConnect = () => {
          cleanup();
          resolve();
        };
        const onError = (err: unknown) => {
          cleanup();
          reject(
            err instanceof Error
              ? err
              : new Error(String((err as { message?: string })?.message ?? err)),
          );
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
      const device = new Device();
      await device.load({
        routerRtpCapabilities: routerRtpCapabilities as never,
      });
      deviceRef.current = device;

      const sendParams = await emitAsync<mediasoupTypes.TransportOptions>(
        socket,
        'createTransport',
      );
      const sendTransport = device.createSendTransport(sendParams);
      sendTransportRef.current = sendTransport;
      sendTransport.on('connect', ({ dtlsParameters }, callback, errback) => {
        emitAsync(socket, 'connectTransport', {
          transportId: sendTransport.id,
          dtlsParameters,
        })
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

      const recvParams = await emitAsync<mediasoupTypes.TransportOptions>(
        socket,
        'createTransport',
      );
      const recvTransport = device.createRecvTransport(recvParams);
      recvTransportRef.current = recvTransport;
      recvTransport.on('connect', ({ dtlsParameters }, callback, errback) => {
        emitAsync(socket, 'connectTransport', {
          transportId: recvTransport.id,
          dtlsParameters,
        })
          .then(() => callback())
          .catch(errback);
      });

      if (track) {
        const producer = await sendTransport.produce({
          track,
          appData: { source: 'mic' },
        });
        producerRef.current = producer;
        if (isMutedRef.current) producer.pause();
      } else {
        // No mic — stay muted so UI matches listen-only join.
        isMutedRef.current = true;
        setIsMuted(true);
      }

      const existingProducers = await emitAsync<RemoteProducer[]>(
        socket,
        'getProducers',
      );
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
        rememberMember(p);
        if (p.handRaised) handRaisedIdsRef.current.add(p.userId);
      }
      if (room === 'guild') {
        try {
          applyVoiceState(
            await emitAsync<GuildVoiceState>(socket, 'getVoiceState'),
          );
        } catch (err) {
          console.warn('getVoiceState failed:', err);
        }
      }
      refreshParticipants();
      for (const p of existingProducers) {
        const kind = p.kind ?? 'audio';
        const source = p.source ?? (kind === 'video' ? 'screen' : 'mic');
        try {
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

      setStatus('connected');
      if (micWarning) setErrorMessage(micWarning);
      void logVoiceJoin(room, 'connected');
    } catch (err: unknown) {
      teardownMedia();
      closeSocket();
      sessionWantedRef.current = false;
      const message =
        err instanceof Error ? err.message : 'Could not join voice channel';
      const mapped =
        /device not found|NotFoundError|Permission|microphone/i.test(message)
          ? friendlyMicError(err)
          : message;
      setErrorMessage(mapped);
      setStatus('error');
      void logVoiceJoin(room, 'error', mapped);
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
    rememberMember,
    teardownMedia,
    closeSocket,
  ]);

  useEffect(() => {
    if (selfUserId) selfIdRef.current = selfUserId;
  }, [selfUserId]);

  useEffect(() => {
    return () => {
      sessionWantedRef.current = false;
      teardownMedia();
      closeSocket();
    };
  }, [teardownMedia, closeSocket]);

  const toggleMute = useCallback(() => {
    const next = !isMutedRef.current;
    isMutedRef.current = next;
    setIsMuted(next);
    const producer = producerRef.current;
    if (!producer || isHostMutedRef.current) return;
    if (next) producer.pause();
    else producer.resume();
  }, []);

  const toggleDeafen = useCallback(() => {
    const next = !isDeafenedRef.current;
    isDeafenedRef.current = next;
    setIsDeafened(next);
    for (const entry of audioConsumersRef.current.values()) {
      entry.audio.muted = next;
      entry.audio.volume = next ? 0 : 1;
    }
  }, []);

  const toggleHandRaise = useCallback(() => {
    setIsLocalHandRaised((prev) => {
      const next = !prev;
      const socket = socketRef.current;
      if (socket) {
        emitAsync(socket, 'setHandRaised', { raised: next }).catch(() => undefined);
      }
      return next;
    });
  }, []);

  const stopLocalScreenShare = useCallback(async () => {
    const producer = screenProducerRef.current;
    const socket = socketRef.current;
    if (producer && !producer.closed && socket?.connected) {
      try {
        await emitAsync(socket, 'closeProducer', { producerId: producer.id });
      } catch {
        /* best-effort */
      }
    }
    try {
      producer?.close();
    } catch {
      /* already closed */
    }
    screenProducerRef.current = null;
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    isScreenSharingRef.current = false;
    setIsScreenSharing(false);
    refreshParticipants();
  }, [refreshParticipants]);

  const stopLocalCamera = useCallback(async () => {
    const producer = cameraProducerRef.current;
    const socket = socketRef.current;
    if (producer && !producer.closed && socket?.connected) {
      try {
        await emitAsync(socket, 'closeProducer', { producerId: producer.id });
      } catch {
        /* best-effort */
      }
    }
    try {
      producer?.close();
    } catch {
      /* already closed */
    }
    cameraProducerRef.current = null;
    cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    cameraStreamRef.current = null;
    isCameraOnRef.current = false;
    setIsCameraOn(false);
    refreshParticipants();
  }, [refreshParticipants]);

  const stopMusicShare = useCallback(() => {
    const producer = musicProducerRef.current;
    const socket = socketRef.current;
    if (producer && !producer.closed && socket?.connected) {
      emitAsync(socket, 'closeProducer', { producerId: producer.id }).catch(
        () => undefined,
      );
    }
    stopLocalMusicMedia();
    refreshParticipants();
  }, [refreshParticipants, stopLocalMusicMedia]);

  const toggleScreenShare = useCallback(() => {
    if (status !== 'connected') return;
    if (isScreenSharingRef.current) {
      void stopLocalScreenShare();
      return;
    }
    if (!canCaptureDisplay()) {
      setErrorMessage('Screen share is not available in this environment.');
      return;
    }
    const sendTransport = sendTransportRef.current;
    if (!sendTransport) return;
    void (async () => {
      try {
        if (isCameraOnRef.current) await stopLocalCamera();
        const stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: false,
        });
        const track = stream.getVideoTracks()[0];
        if (!track) {
          stream.getTracks().forEach((t) => t.stop());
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
        refreshParticipants();
      } catch (err: unknown) {
        const name =
          err && typeof err === 'object' && 'name' in err
            ? String((err as { name?: unknown }).name ?? '')
            : '';
        if (name !== 'NotAllowedError' && name !== 'AbortError') {
          console.warn('start screen share failed:', err);
          setErrorMessage(
            err instanceof Error ? err.message : 'Could not start screen share',
          );
        }
      }
    })();
  }, [
    status,
    stopLocalScreenShare,
    stopLocalCamera,
    refreshParticipants,
  ]);

  const toggleCamera = useCallback(() => {
    if (status !== 'connected') return;
    if (isCameraOnRef.current) {
      void stopLocalCamera();
      return;
    }
    if (!canCaptureCamera()) {
      setErrorMessage('Camera is not available in this environment.');
      return;
    }
    const sendTransport = sendTransportRef.current;
    if (!sendTransport) return;
    void (async () => {
      try {
        if (isScreenSharingRef.current) await stopLocalScreenShare();
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user' },
          audio: false,
        });
        const track = stream.getVideoTracks()[0];
        if (!track) {
          stream.getTracks().forEach((t) => t.stop());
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
        isCameraOnRef.current = true;
        setIsCameraOn(true);
        refreshParticipants();
      } catch (err: unknown) {
        const name =
          err && typeof err === 'object' && 'name' in err
            ? String((err as { name?: unknown }).name ?? '')
            : '';
        if (name !== 'NotAllowedError' && name !== 'AbortError') {
          console.warn('start camera failed:', err);
          setErrorMessage(
            err instanceof Error ? err.message : 'Could not turn camera on',
          );
        }
      }
    })();
  }, [status, stopLocalCamera, stopLocalScreenShare, refreshParticipants]);

  // Re-acquires getUserMedia with the facing mode flipped and hands the new
  // track to the existing producer via replaceTrack — no renegotiation, same
  // pattern as the mobile self-hosted hook's `_switchCamera`. Harmless no-op
  // on a single-camera desktop: the browser just hands back the one camera
  // again for either facingMode value.
  const switchCamera = useCallback(() => {
    if (!isCameraOnRef.current) return;
    const producer = cameraProducerRef.current;
    const oldStream = cameraStreamRef.current;
    if (!producer || !oldStream) return;
    const oldTrack = oldStream.getVideoTracks()[0];
    const currentFacing = oldTrack?.getSettings().facingMode;
    const nextFacing = currentFacing === 'environment' ? 'user' : 'environment';
    void (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: nextFacing },
          audio: false,
        });
        const track = stream.getVideoTracks()[0];
        if (!track) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        await producer.replaceTrack({ track });
        track.onended = () => {
          void stopLocalCamera();
        };
        oldStream.getTracks().forEach((t) => t.stop());
        cameraStreamRef.current = stream;
        refreshParticipants();
      } catch (err) {
        console.warn('switch camera failed:', err);
        setErrorMessage(
          err instanceof Error ? err.message : 'Could not flip camera',
        );
      }
    })();
  }, [refreshParticipants, stopLocalCamera]);

  const startMusicShare = useCallback(
    (file: File) => {
      if (status !== 'connected') return;
      if (isMusicSharingRef.current) stopMusicShare();
      const sendTransport = sendTransportRef.current;
      if (!sendTransport) return;
      void (async () => {
        try {
          const objectUrl = URL.createObjectURL(file);
          const audioEl = new Audio(objectUrl);
          audioEl.loop = true;
          audioEl.crossOrigin = 'anonymous';
          const ctx = new AudioContext();
          const sourceNode = ctx.createMediaElementSource(audioEl);
          const dest = ctx.createMediaStreamDestination();
          sourceNode.connect(dest);
          // Local preview so the sharer hears the track too.
          sourceNode.connect(ctx.destination);
          await ctx.resume();
          await audioEl.play();
          const track = dest.stream.getAudioTracks()[0];
          if (!track) {
            URL.revokeObjectURL(objectUrl);
            await ctx.close();
            throw new Error('Could not capture music track');
          }
          const producer = await sendTransport.produce({
            track,
            appData: { source: 'music' },
          });
          musicObjectUrlRef.current = objectUrl;
          musicAudioRef.current = audioEl;
          musicCtxRef.current = ctx;
          musicProducerRef.current = producer;
          musicTitleRef.current = file.name.replace(/\.[^.]+$/, '') || 'Music';
          isMusicSharingRef.current = true;
          audioEl.onended = () => stopMusicShare();
          refreshParticipants();
        } catch (err) {
          console.warn('start music share failed:', err);
          stopLocalMusicMedia();
          setErrorMessage(
            err instanceof Error ? err.message : 'Could not share music',
          );
        }
      })();
    },
    [status, stopMusicShare, stopLocalMusicMedia, refreshParticipants],
  );

  const selectScreenShare = useCallback((shareId: string) => {
    selectedShareIdRef.current = shareId;
    setSelectedShareId(shareId);
  }, []);

  const selectCamera = useCallback((shareId: string) => {
    selectedCameraIdRef.current = shareId;
    setSelectedCameraId(shareId);
  }, []);

  const muteAll = useCallback(() => {
    const socket = socketRef.current;
    if (!socket) return;
    emitAsync(socket, 'muteAll').catch(() => undefined);
  }, []);

  const unmuteAll = useCallback(() => {
    const socket = socketRef.current;
    if (!socket) return;
    emitAsync(socket, 'unmuteAll').catch(() => undefined);
  }, []);

  const setParticipantHostMuted = useCallback((id: string, muted: boolean) => {
    const socket = socketRef.current;
    if (!socket) return;
    emitAsync(socket, 'muteUser', { userId: id, muted }).catch(() => undefined);
  }, []);

  const kickParticipant = useCallback((id: string) => {
    const socket = socketRef.current;
    if (!socket) return;
    emitAsync(socket, 'kick', { userId: id }).catch(() => undefined);
  }, []);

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

  return {
    status,
    errorMessage,
    participants,
    isMuted,
    isDeafened,
    isLocalHandRaised,
    isScreenSharing,
    screenShares,
    screenShare,
    selectScreenShare,
    isCameraOn,
    localCamera,
    remoteCamera,
    cameraShares,
    cameraShare: selectedCamera,
    selectCamera,
    musicShare,
    canShareScreen: canCaptureDisplay(),
    canUseCamera: canCaptureCamera(),
    canShareMusic: true,
    room,
    canModerate,
    isHostMuted,
    isListenOnly,
    roomCount,
    roomMax,
    join,
    leave,
    toggleMute,
    toggleDeafen,
    toggleHandRaise,
    toggleScreenShare,
    toggleCamera,
    switchCamera,
    startMusicShare,
    stopMusicShare,
    muteAll: room === 'guild' ? muteAll : undefined,
    unmuteAll: room === 'guild' ? unmuteAll : undefined,
    setParticipantHostMuted:
      room === 'guild' ? setParticipantHostMuted : undefined,
    kickParticipant,
  };
}
