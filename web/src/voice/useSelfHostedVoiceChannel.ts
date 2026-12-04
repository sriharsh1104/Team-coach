import { useCallback, useEffect, useRef, useState } from 'react';
import { Device, types as mediasoupTypes } from 'mediasoup-client';
import type { Socket } from 'socket.io-client';
import {
  connectVoiceSocket,
  logVoiceJoin,
  VoiceRoomKind,
} from '../api/voice';
import type { VoiceChannelController, VoiceParticipant } from './types';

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

type RemoteProducer = {
  producerId: string;
  userId: string;
  userName: string;
  avatarUrl?: string | null;
  handRaised?: boolean;
};

type GuildVoiceState = {
  listenOnly: boolean;
  mutedIds: string[];
  moderatorIds: string[];
  members?: Array<{ id: string; name: string; avatarUrl?: string | null }>;
  count: number;
  max: number;
  userId?: string;
  canModerate?: boolean;
};

type ConsumerEntry = {
  consumer: mediasoupTypes.Consumer;
  userId: string;
  audio: HTMLAudioElement;
};

/**
 * Browser mediasoup voice — same Contabo SFU as the mobile app, so phone and
 * desktop can share a team/guild room. No music share / screen share / PTT in v1.
 */
export function useSelfHostedVoiceChannel(
  authToken: string,
  room: VoiceRoomKind = 'team',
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

  const socketRef = useRef<Socket | null>(null);
  const deviceRef = useRef<Device | null>(null);
  const sendTransportRef = useRef<mediasoupTypes.Transport | null>(null);
  const recvTransportRef = useRef<mediasoupTypes.Transport | null>(null);
  const producerRef = useRef<mediasoupTypes.Producer | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const consumersRef = useRef<Map<string, ConsumerEntry>>(new Map());
  const userConsumersRef = useRef<Map<string, string>>(new Map());
  const producerOwnersRef = useRef<
    Map<string, { id: string; name: string; avatarUrl?: string | null }>
  >(new Map());
  const roomMembersRef = useRef<
    Map<string, { id: string; name: string; avatarUrl?: string | null }>
  >(new Map());
  const speakingIdsRef = useRef<Set<string>>(new Set());
  const handRaisedIdsRef = useRef<Set<string>>(new Set());
  const hostMutedIdsRef = useRef<Set<string>>(new Set());
  const moderatorIdsRef = useRef<Set<string>>(new Set());
  const sessionWantedRef = useRef(false);
  const joiningRef = useRef(false);
  const isMutedRef = useRef(false);
  const isDeafenedRef = useRef(false);
  const isHostMutedRef = useRef(false);
  const joinRef = useRef<() => Promise<void>>(async () => undefined);

  const refreshParticipants = useCallback(() => {
    const list: VoiceParticipant[] = [];
    for (const member of roomMembersRef.current.values()) {
      list.push({
        id: member.id,
        name: member.name,
        avatarUrl: member.avatarUrl,
        isSpeaking: speakingIdsRef.current.has(member.id),
        isHandRaised: handRaisedIdsRef.current.has(member.id),
        isHostMuted: hostMutedIdsRef.current.has(member.id),
        isModerator: moderatorIdsRef.current.has(member.id),
      });
    }
    list.sort((a, b) => a.name.localeCompare(b.name));
    setParticipants(list);
  }, []);

  const applyPlayback = useCallback((userId: string) => {
    const consumerId = userConsumersRef.current.get(userId);
    if (!consumerId) return;
    const entry = consumersRef.current.get(consumerId);
    if (!entry) return;
    const track = entry.consumer.track;
    if (!track) return;
    entry.audio.srcObject = new MediaStream([track]);
    entry.audio.muted = isDeafenedRef.current;
    entry.audio.volume = isDeafenedRef.current ? 0 : 1;
    void entry.audio.play().catch(() => undefined);
  }, []);

  const dropConsumerForUser = useCallback((userId: string) => {
    const consumerId = userConsumersRef.current.get(userId);
    if (!consumerId) return;
    const entry = consumersRef.current.get(consumerId);
    if (entry) {
      try {
        entry.consumer.close();
      } catch {
        /* already closed */
      }
      entry.audio.pause();
      entry.audio.srcObject = null;
      consumersRef.current.delete(consumerId);
    }
    userConsumersRef.current.delete(userId);
  }, []);

  const teardownMedia = useCallback(() => {
    for (const entry of consumersRef.current.values()) {
      try {
        entry.consumer.close();
      } catch {
        /* ignore */
      }
      entry.audio.pause();
      entry.audio.srcObject = null;
    }
    consumersRef.current.clear();
    userConsumersRef.current.clear();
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
  }, []);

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
          });
        }
      }
      refreshParticipants();
    },
    [refreshParticipants],
  );

  const consumeProducer = useCallback(
    async (
      recvTransport: mediasoupTypes.Transport,
      socket: Socket,
      producerId: string,
      ownerUserId: string,
    ) => {
      const device = deviceRef.current;
      if (!device) return;
      const previousConsumerId = userConsumersRef.current.get(ownerUserId);

      const params = await emitAsync<{
        id: string;
        producerId: string;
        kind: 'audio';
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
        const old = consumersRef.current.get(previousConsumerId);
        if (old) {
          try {
            old.consumer.close();
          } catch {
            /* ignore */
          }
          old.audio.pause();
          old.audio.srcObject = null;
          consumersRef.current.delete(previousConsumerId);
        }
      }

      const audio = document.createElement('audio');
      audio.autoplay = true;
      audio.setAttribute('playsinline', 'true');
      consumersRef.current.set(consumer.id, { consumer, userId: ownerUserId, audio });
      userConsumersRef.current.set(ownerUserId, consumer.id);

      await emitAsync(socket, 'resumeConsumer', { consumerId: consumer.id });
      applyPlayback(ownerUserId);
    },
    [applyPlayback],
  );

  const attachSocketEvents = useCallback(
    (socket: Socket) => {
      socket.on('newProducer', (payload: RemoteProducer) => {
        producerOwnersRef.current.set(payload.producerId, {
          id: payload.userId,
          name: payload.userName,
          avatarUrl: payload.avatarUrl,
        });
        roomMembersRef.current.set(payload.userId, {
          id: payload.userId,
          name: payload.userName,
          avatarUrl: payload.avatarUrl,
        });
        refreshParticipants();
        const recvTransport = recvTransportRef.current;
        if (recvTransport) {
          consumeProducer(
            recvTransport,
            socket,
            payload.producerId,
            payload.userId,
          ).catch((err) => console.warn('Failed to consume new producer:', err));
        }
      });

      socket.on('producerClosed', (payload: { producerId: string }) => {
        const owner = producerOwnersRef.current.get(payload.producerId);
        producerOwnersRef.current.delete(payload.producerId);
        if (owner) dropConsumerForUser(owner.id);
        refreshParticipants();
      });

      socket.on('peerLeft', (payload: { userId: string }) => {
        for (const [producerId, owner] of producerOwnersRef.current) {
          if (owner.id === payload.userId) {
            producerOwnersRef.current.delete(producerId);
          }
        }
        roomMembersRef.current.delete(payload.userId);
        dropConsumerForUser(payload.userId);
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

      socket.on('kicked', (payload: { by?: string }) => {
        sessionWantedRef.current = false;
        teardownMedia();
        closeSocket();
        resetUiState();
        setErrorMessage(
          payload?.by === 'another device'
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
      dropConsumerForUser,
      refreshParticipants,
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
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      micStreamRef.current = stream;
      const track = stream.getAudioTracks()[0];
      if (!track) throw new Error('No microphone track available');

      const socket = connectVoiceSocket(authToken, room);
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
      sendTransport.on('produce', ({ kind, rtpParameters }, callback, errback) => {
        emitAsync<{ id: string }>(socket, 'produce', {
          transportId: sendTransport.id,
          kind,
          rtpParameters,
        })
          .then((res) => callback({ id: res.id }))
          .catch(errback);
      });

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

      const producer = await sendTransport.produce({ track });
      producerRef.current = producer;
      if (isMutedRef.current) producer.pause();

      const existingProducers = await emitAsync<RemoteProducer[]>(
        socket,
        'getProducers',
      );
      for (const p of existingProducers) {
        producerOwnersRef.current.set(p.producerId, {
          id: p.userId,
          name: p.userName,
          avatarUrl: p.avatarUrl,
        });
        roomMembersRef.current.set(p.userId, {
          id: p.userId,
          name: p.userName,
          avatarUrl: p.avatarUrl,
        });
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
        try {
          await consumeProducer(
            recvTransport,
            socket,
            p.producerId,
            p.userId,
          );
        } catch (err) {
          console.warn('Failed to consume existing producer:', err);
        }
      }

      setStatus('connected');
      void logVoiceJoin(room, 'connected');
    } catch (err: unknown) {
      teardownMedia();
      closeSocket();
      sessionWantedRef.current = false;
      const message =
        err instanceof Error ? err.message : 'Could not join voice channel';
      setErrorMessage(message);
      setStatus('error');
      void logVoiceJoin(room, 'error', message);
    } finally {
      joiningRef.current = false;
    }
  }, [
    authToken,
    room,
    attachSocketEvents,
    consumeProducer,
    refreshParticipants,
    applyVoiceState,
    teardownMedia,
    closeSocket,
  ]);
  joinRef.current = join;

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
    for (const entry of consumersRef.current.values()) {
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

  return {
    status,
    errorMessage,
    participants,
    isMuted,
    isDeafened,
    isLocalHandRaised,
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
    muteAll: room === 'guild' ? muteAll : undefined,
    unmuteAll: room === 'guild' ? unmuteAll : undefined,
    setParticipantHostMuted:
      room === 'guild' ? setParticipantHostMuted : undefined,
    kickParticipant,
  };
}
