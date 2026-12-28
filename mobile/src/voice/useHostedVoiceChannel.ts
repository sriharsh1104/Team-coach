import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  AppStateStatus,
  PermissionsAndroid,
  Platform,
} from 'react-native';
import { AudioSession } from '@livekit/react-native';
import { androidVoiceAudioConfig } from './voiceAudioProfile';
import {
  Room,
  RoomEvent,
  RemoteParticipant,
  Participant,
  ConnectionQuality,
  DisconnectReason,
  Track,
  type VideoTrack,
} from 'livekit-client';
import { getVoiceConfig, logVoiceJoin, moderateVoice } from '../api/voice';
import { isLiveStreaming } from '../media/liveStreamer';
import { isScreenRecording } from '../media/screenRecorder';
import { emitToast } from '../ui/toastBus';
import {
  addVoiceNotificationActionListener,
  startVoiceBackground,
  stopVoiceBackground,
} from './voiceBackground';
import { getDirectCallSession } from './directCallSession';
import { useDirectCallAnsweredAt } from './callDuration';
import {
  VoiceChannelController,
  VoiceChannelStatus,
  VoiceParticipant,
  VoiceScreenShare,
  ConnectionQualityLevel,
  MusicShareInfo,
} from './types';
import type { VoiceRoomKind } from './types';
import { attachVoiceChanger, playHandRaiseCue } from './voiceChanger';
import { playVoiceCue, preloadVoiceCues, unloadVoiceCues } from './voiceCues';
import { setVoiceScreenSharing } from './voiceScreenShareGate';
import { createVoiceReconnectPolicy } from './voiceReconnect';
import {
  STABLE_VOICE_PUBLISH,
  applyMicBitrateForQuality,
} from './voiceAudioStability';
import { isMusicControlMsg, type MusicControlMsg } from './musicShare';
import { createMusicShareEngine, type MusicShareEngine } from './musicShareEngine';
import { emitVoiceOccupancyChanged } from './occupancyBus';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function mapConnectionQuality(q: ConnectionQuality): ConnectionQualityLevel {
  switch (q) {
    case ConnectionQuality.Excellent:
      return 'excellent';
    case ConnectionQuality.Good:
      return 'good';
    case ConnectionQuality.Poor:
      return 'poor';
    case ConnectionQuality.Lost:
      return 'lost';
    default:
      return 'unknown';
  }
}

// Hand-raise + music-share travel as data messages. Kick / mute used to be
// client-sent data messages that any modified client could fake; they now go
// through POST /voice/moderate and are enforced by the server.
type DataMsg = { type: 'hand_raise'; raised: boolean } | MusicControlMsg;

/** Mirror of backend hosted-room-state (kept tiny on purpose). */
type RoomState = { listenOnly: boolean; muted: string[]; speakers: string[] };
const EMPTY_STATE: RoomState = { listenOnly: false, muted: [], speakers: [] };

function parseRoomState(metadata: string | undefined): RoomState {
  if (!metadata) return EMPTY_STATE;
  try {
    const raw = JSON.parse(metadata) as Partial<RoomState>;
    return {
      listenOnly: raw.listenOnly === true,
      muted: Array.isArray(raw.muted) ? raw.muted : [],
      speakers: Array.isArray(raw.speakers) ? raw.speakers : [],
    };
  } catch {
    return EMPTY_STATE;
  }
}

function isModeratorParticipant(p: Participant): boolean {
  return p.attributes?.mod === '1';
}

/** Server mints the access token with `metadata: JSON.stringify({ avatarUrl })`. */
function parseParticipantAvatarUrl(metadata: string | undefined): string | null {
  if (!metadata) return null;
  try {
    const raw = JSON.parse(metadata) as { avatarUrl?: string | null };
    return raw.avatarUrl ?? null;
  } catch {
    return null;
  }
}

function errorText(err: unknown): string {
  const e = err as { response?: { data?: { message?: unknown } }; message?: string };
  const m = e?.response?.data?.message;
  if (typeof m === 'string' && m) return m;
  if (Array.isArray(m) && typeof m[0] === 'string') return m[0];
  return e?.message || 'Could not do that. Try again.';
}

export type HostedVoiceOptions = {
  room?: VoiceRoomKind;
  /** From the server's token response — never derived on the client. */
  canModerate?: boolean;
  max?: number;
  /** 1-on-1 only — needed to mint a fresh token on Join. */
  peerId?: string;
};

export function useHostedVoiceChannel(
  url: string,
  token: string,
  options: HostedVoiceOptions = {},
): VoiceChannelController {
  const voiceRoom = options.room ?? 'team';
  const peerId = options.peerId;
  const isGuild = voiceRoom === 'guild';
  const isDirect = voiceRoom === 'direct';
  const [status, setStatus] = useState<VoiceChannelStatus>('idle');
  const [connectedAt, setConnectedAt] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>();
  const [participants, setParticipants] = useState<VoiceParticipant[]>([]);
  const [isMuted, setIsMuted] = useState(false);
  const [isLocalHandRaised, setIsLocalHandRaised] = useState(false);
  const [isDeafened, setIsDeafened] = useState(false);
  const [isPushToTalk, setIsPushToTalk] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [screenShare, setScreenShare] = useState<VoiceScreenShare | null>(null);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [localCamera, setLocalCamera] = useState<VoiceScreenShare | null>(null);
  const [remoteCamera, setRemoteCamera] = useState<VoiceScreenShare | null>(null);
  const [musicShare, setMusicShare] = useState<MusicShareInfo | null>(null);
  // Guild voice: host-mute state, derived from room metadata + server permissions.
  const [roomState, setRoomState] = useState<RoomState>(EMPTY_STATE);
  const [isHostMuted, setIsHostMuted] = useState(false);
  const isHostMutedRef = useRef(false);
  const isMutedRef = useRef(false);
  const roomStateRef = useRef<RoomState>(EMPTY_STATE);
  const isScreenSharingRef = useRef(false);
  const isCameraOnRef = useRef(false);
  const cameraFacingRef = useRef<'user' | 'environment'>('user');
  const musicEngineRef = useRef<MusicShareEngine | null>(null);
  isMutedRef.current = isMuted;

  const roomRef = useRef<Room | null>(null);
  /**
   * Gates the join/leave beeps until our own connect has finished. LiveKit
   * hands us the existing roster during connect; without this, walking into a
   * busy channel would fire a beep per person already in it.
   */
  const cuesArmedRef = useRef(false);
  /** Avoid toast spam while LiveKit keeps firing Reconnecting. */
  const reconnectToastShownRef = useRef(false);
  // Per-participant local volumes (0-1); default 1 until changed
  const localVolumesRef = useRef<Map<string, number>>(new Map());
  // Participants who have raised their hand
  const handRaisedIdsRef = useRef<Set<string>>(new Set());
  // Active speaking participants
  const speakingIdsRef = useRef<Set<string>>(new Set());
  // Per-participant connection quality
  const connectionQualitiesRef = useRef<Map<string, ConnectionQualityLevel>>(new Map());
  // Track deafen state in a ref for use inside callbacks
  const isDeafenedRef = useRef(false);
  const isPushToTalkRef = useRef(false);

  /**
   * Playback state lives on the RemoteParticipant object, and LiveKit builds a
   * fresh one for every join and every reconnect. Deafen and per-person volume
   * therefore have to be re-applied to each arrival — looping the roster once
   * when the user hits deafen only covers whoever was already in the room.
   */
  const applyPlaybackTo = useCallback((participant: RemoteParticipant) => {
    const volume = isDeafenedRef.current
      ? 0
      : (localVolumesRef.current.get(participant.identity) ?? 1);
    try {
      participant.setVolume(volume);
    } catch (err) {
      console.warn('setVolume failed:', err);
    }
  }, []);

  /** Re-applies playback to everyone currently in the room. */
  const applyPlaybackToAll = useCallback(
    (room: Room) => {
      for (const p of room.remoteParticipants.values()) applyPlaybackTo(p);
    },
    [applyPlaybackTo],
  );

  // Last value actually pushed to setScreenShare. Resync runs on every
  // TrackPublished/Subscribed/ActiveSpeakersChanged tick (several times a
  // second), and handing VideoView a brand-new object each time — even one
  // wrapping the exact same track — made some devices detach/reattach the
  // native surface on every tick, which is what showed up as the remote
  // video flickering between visible and blank instead of staying up.
  const screenShareRef = useRef<VoiceScreenShare | null>(null);
  const setScreenShareStable = useCallback((next: VoiceScreenShare | null) => {
    const prev = screenShareRef.current;
    const same =
      prev === next ||
      (!!prev &&
        !!next &&
        prev.participantId === next.participantId &&
        prev.isLocal === next.isLocal &&
        prev.videoTrack === next.videoTrack);
    if (same) return;
    screenShareRef.current = next;
    setScreenShare(next);
  }, []);

  const refreshScreenShare = useCallback((room: Room) => {
    const localPub = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
    const localTrack = localPub?.track;
    if (localTrack && localTrack.kind === Track.Kind.Video) {
      setScreenShareStable({
        participantId: room.localParticipant.identity,
        participantName: room.localParticipant.name || 'You',
        isLocal: true,
        videoTrack: localTrack as VideoTrack,
      });
      isScreenSharingRef.current = true;
      setIsScreenSharing(true);
      setVoiceScreenSharing(true);
      return;
    }

    for (const p of room.remoteParticipants.values()) {
      // The PUBLICATION is what says "this person is sharing" — it exists the
      // moment they start. `pub.track` only appears once we have subscribed,
      // which lags behind and can fail outright. Keying the whole viewer off
      // the track meant a watcher saw nothing at all: no video, and no sign
      // that anyone was sharing in the first place.
      const pub = p.getTrackPublication(Track.Source.ScreenShare);
      if (!pub) continue;

      // Rescue a publication nothing subscribed us to (server-side subscribe
      // settings, or it appeared while we were reconnecting). No-op when we
      // are already subscribed.
      if (!pub.isSubscribed) {
        try {
          pub.setSubscribed(true);
        } catch (err) {
          console.warn('subscribe to screen share failed:', err);
        }
      }

      const track = pub.track;
      setScreenShareStable({
        participantId: p.identity,
        participantName: p.name || p.identity,
        isLocal: false,
        // Null until the track lands — the viewer shows "Waiting for video…".
        videoTrack:
          track && track.kind === Track.Kind.Video ? (track as VideoTrack) : null,
      });
      isScreenSharingRef.current = false;
      setIsScreenSharing(false);
      setVoiceScreenSharing(false);
      return;
    }

    setScreenShareStable(null);
    if (isScreenSharingRef.current) {
      isScreenSharingRef.current = false;
      setIsScreenSharing(false);
      setVoiceScreenSharing(false);
    }
  }, [setScreenShareStable]);

  // Same stabilization as screen share — without it the 1-on-1 video stage
  // re-subscribed its VideoView on every resync tick, which is what made the
  // other person's camera look like it kept cutting in and out.
  const localCameraRef = useRef<VoiceScreenShare | null>(null);
  const remoteCameraRef = useRef<VoiceScreenShare | null>(null);
  const sameShare = (a: VoiceScreenShare | null, b: VoiceScreenShare | null) =>
    a === b ||
    (!!a &&
      !!b &&
      a.participantId === b.participantId &&
      a.isLocal === b.isLocal &&
      a.videoTrack === b.videoTrack);

  const refreshCameras = useCallback((room: Room) => {
    const localPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
    const localTrack = localPub?.track;
    if (localTrack && localTrack.kind === Track.Kind.Video) {
      const next: VoiceScreenShare = {
        participantId: room.localParticipant.identity,
        participantName: room.localParticipant.name || 'You',
        isLocal: true,
        videoTrack: localTrack as VideoTrack,
      };
      if (!sameShare(localCameraRef.current, next)) {
        localCameraRef.current = next;
        setLocalCamera(next);
      }
      isCameraOnRef.current = true;
      setIsCameraOn(true);
    } else {
      if (localCameraRef.current !== null) {
        localCameraRef.current = null;
        setLocalCamera(null);
      }
      if (isCameraOnRef.current) {
        isCameraOnRef.current = false;
        setIsCameraOn(false);
      }
    }

    let foundRemote = false;
    for (const p of room.remoteParticipants.values()) {
      const pub = p.getTrackPublication(Track.Source.Camera);
      if (!pub) continue;
      foundRemote = true;
      if (!pub.isSubscribed) {
        try {
          pub.setSubscribed(true);
        } catch (err) {
          console.warn('subscribe to camera failed:', err);
        }
      }
      const track = pub.track;
      const next: VoiceScreenShare = {
        participantId: p.identity,
        participantName: p.name || p.identity,
        isLocal: false,
        videoTrack:
          track && track.kind === Track.Kind.Video ? (track as VideoTrack) : null,
      };
      if (!sameShare(remoteCameraRef.current, next)) {
        remoteCameraRef.current = next;
        setRemoteCamera(next);
      }
      break;
    }
    if (!foundRemote && remoteCameraRef.current !== null) {
      remoteCameraRef.current = null;
      setRemoteCamera(null);
    }
  }, []);

  const syncParticipants = useCallback((room: Room) => {
    setParticipants(
      [...room.remoteParticipants.values()].map((p: RemoteParticipant) => {
        const vol = localVolumesRef.current.get(p.identity) ?? 1;
        // Publication, not track — see refreshScreenShare.
        const sharing = !!p.getTrackPublication(Track.Source.ScreenShare);
        return {
          id: p.identity,
          name: p.name || p.identity,
          avatarUrl: parseParticipantAvatarUrl(p.metadata),
          isLocallyMuted: vol === 0,
          isSpeaking: speakingIdsRef.current.has(p.identity),
          isHandRaised: handRaisedIdsRef.current.has(p.identity),
          localVolume: vol,
          connectionQuality: connectionQualitiesRef.current.get(p.identity) ?? 'unknown',
          isScreenSharing: sharing,
          ...(isGuild
            ? {
                isModerator: isModeratorParticipant(p),
                isHostMuted:
                  !isModeratorParticipant(p) &&
                  (roomStateRef.current.muted.includes(p.identity) ||
                    (roomStateRef.current.listenOnly &&
                      !roomStateRef.current.speakers.includes(p.identity))),
              }
            : {}),
        };
      }),
    );
    refreshScreenShare(room);
    refreshCameras(room);
  }, [isGuild, refreshScreenShare, refreshCameras]);

  const publishData = useCallback((msg: DataMsg, destinationIdentities?: string[]) => {
    const room = roomRef.current;
    if (!room) return;
    const opts: { reliable: boolean; destinationIdentities?: string[] } = { reliable: true };
    if (destinationIdentities) opts.destinationIdentities = destinationIdentities;
    room.localParticipant
      .publishData(encoder.encode(JSON.stringify(msg)), opts)
      .catch((err) => console.warn('publishData error:', err));
  }, []);

  const ensureMusicEngine = useCallback((): MusicShareEngine => {
    if (musicEngineRef.current) return musicEngineRef.current;
    const engine = createMusicShareEngine({
      publish: (msg) => publishData(msg),
      onChange: (next) => setMusicShare(next),
      getLocalName: () => roomRef.current?.localParticipant.name || 'You',
    });
    engine.setDeafened(isDeafenedRef.current);
    musicEngineRef.current = engine;
    return engine;
  }, [publishData]);

  const leave = useCallback(() => {
    // Ref first, disconnect second: RoomEvent.Disconnected fires after this
    // returns, and it uses `roomRef.current !== room` to tell "the user left"
    // from "the connection died".
    const room = roomRef.current;
    roomRef.current = null;
    cuesArmedRef.current = false;
    void unloadVoiceCues();
    musicEngineRef.current?.dispose();
    musicEngineRef.current = null;
    setMusicShare(null);
    if (isScreenSharingRef.current) {
      room?.localParticipant.setScreenShareEnabled(false).catch(() => undefined);
    }
    if (isCameraOnRef.current) {
      room?.localParticipant.setCameraEnabled(false).catch(() => undefined);
    }
    room?.disconnect();
    stopVoiceBackground();
    AudioSession.stopAudioSession().catch(() => {});
    localVolumesRef.current.clear();
    handRaisedIdsRef.current.clear();
    speakingIdsRef.current.clear();
    connectionQualitiesRef.current.clear();
    setStatus('idle');
    setParticipants([]);
    setIsMuted(false);
    setIsLocalHandRaised(false);
    setIsDeafened(false);
    emitVoiceOccupancyChanged();
    setIsPushToTalk(false);
    isDeafenedRef.current = false;
    isPushToTalkRef.current = false;
    isScreenSharingRef.current = false;
    setIsScreenSharing(false);
    screenShareRef.current = null;
    setScreenShare(null);
    setVoiceScreenSharing(false);
    isCameraOnRef.current = false;
    setIsCameraOn(false);
    localCameraRef.current = null;
    remoteCameraRef.current = null;
    setLocalCamera(null);
    setRemoteCamera(null);
    roomStateRef.current = EMPTY_STATE;
    isHostMutedRef.current = false;
    setRoomState(EMPTY_STATE);
    setIsHostMuted(false);
  }, []);

  const joiningRef = useRef(false);

  const join = useCallback(async () => {
    // A double tap used to open two Rooms that fought over the mic.
    if (joiningRef.current) return;
    joiningRef.current = true;
    // Stage tags show in adb logcat (ReactNativeJS) when a silent native kill
    // leaves no ErrorBoundary UI — correlate with POST /voice/join-log phases.
    console.log(`[voice-join] click room=${voiceRoom}`);
    void logVoiceJoin(voiceRoom, 'click');
    // Rejoin (after an error / kick): close the old Room before opening a new one.
    if (roomRef.current) {
      roomRef.current.removeAllListeners();
      await roomRef.current.disconnect().catch(() => undefined);
      roomRef.current = null;
    }
    setStatus('connecting');
    localVolumesRef.current.clear();
    handRaisedIdsRef.current.clear();
    speakingIdsRef.current.clear();
    connectionQualitiesRef.current.clear();
    setIsLocalHandRaised(false);
    setIsDeafened(false);
    setIsPushToTalk(false);
    setIsScreenSharing(false);
    screenShareRef.current = null;
    setScreenShare(null);
    isCameraOnRef.current = false;
    setIsCameraOn(false);
    localCameraRef.current = null;
    remoteCameraRef.current = null;
    setLocalCamera(null);
    setRemoteCamera(null);
    musicEngineRef.current?.dispose();
    musicEngineRef.current = null;
    setMusicShare(null);
    isDeafenedRef.current = false;
    isPushToTalkRef.current = false;
    isScreenSharingRef.current = false;
    setVoiceScreenSharing(false);
    try {
      // Explicit, not just relying on LiveKit's own defaults — without
      // echoCancellation the loudspeaker's own output gets picked back up
      // by the mic and bounces back to everyone else in the room.
      const room = new Room({
        audioCaptureDefaults: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          // Android ADM reads the goog* names; without them speaker playback
          // folds back into the mic and you hear your own voice repeat.
          googEchoCancellation: true,
          googNoiseSuppression: true,
          googAutoGainControl: true,
          googHighpassFilter: true,
        } as never,
        publishDefaults: {
          // Speech + RED + no DTX: half the music bitrate so weak uplinks
          // don't shred packets; RED rebuilds gaps; DTX stays off (speech+DTX
          // was chopping mid-words into a "ghrr ghrr" rumble on some Androids).
          ...STABLE_VOICE_PUBLISH,
        },
        // Network drops: keep retrying the same call for ~1 min, then exit.
        reconnectPolicy: createVoiceReconnectPolicy(),
      });
      roomRef.current = room;

      room.on(RoomEvent.ParticipantConnected, (p: RemoteParticipant) => {
        // Someone joining while you are deafened used to come in audible.
        applyPlaybackTo(p);
        // Deafen means "silence everything", so it mutes the cues too —
        // same rule the hand-raise beep already follows.
        if (cuesArmedRef.current && !isDeafenedRef.current) playVoiceCue('join');
        syncParticipants(room);
      });
      // Some Android devices populate remotes a tick after connect — keep the
      // roster in sync when tracks arrive too. The track is also the first
      // point at which setVolume has anything to act on, so re-apply here.
      room.on(RoomEvent.TrackSubscribed, (_track, _pub, p: RemoteParticipant) => {
        applyPlaybackTo(p);
        syncParticipants(room);
      });
      room.on(RoomEvent.TrackUnsubscribed, () => {
        syncParticipants(room);
      });
      // A remote screen share is announced by TrackPublished well before
      // TrackSubscribed fires — and if the subscription never completes,
      // TrackSubscribed never fires at all. Without these the watcher's
      // screen stayed blank through the entire share.
      room.on(RoomEvent.TrackPublished, () => {
        syncParticipants(room);
      });
      room.on(RoomEvent.TrackUnpublished, () => {
        syncParticipants(room);
      });
      room.on(RoomEvent.LocalTrackPublished, () => {
        syncParticipants(room);
      });
      room.on(RoomEvent.LocalTrackUnpublished, () => {
        syncParticipants(room);
      });
      room.on(RoomEvent.ParticipantDisconnected, (p: RemoteParticipant) => {
        if (cuesArmedRef.current && !isDeafenedRef.current) playVoiceCue('leave');
        localVolumesRef.current.delete(p.identity);
        handRaisedIdsRef.current.delete(p.identity);
        speakingIdsRef.current.delete(p.identity);
        connectionQualitiesRef.current.delete(p.identity);
        syncParticipants(room);
        // A 1-on-1 call with nobody left on the other end is over — close the
        // call UI ourselves instead of leaving it sitting on an empty room,
        // which used to need a force-close/app restart to get out of.
        if (isDirect && roomRef.current === room && room.remoteParticipants.size === 0) {
          emitToast(`${p.name || 'They'} left the call`);
          leave();
        }
      });
      // LiveKit retries a dropped connection on its own. Without these two
      // the UI kept claiming "connected" with dead audio for the whole retry,
      // and the user had no idea anything had happened.
      room.on(RoomEvent.Reconnecting, () => {
        if (roomRef.current !== room) return;
        setStatus('connecting');
        if (!reconnectToastShownRef.current) {
          reconnectToastShownRef.current = true;
          emitToast('Network dropped — reconnecting for up to 1 min…');
        }
      });
      room.on(RoomEvent.Reconnected, () => {
        if (roomRef.current !== room) return;
        // Remote participants are rebuilt by the reconnect, so deafen and
        // per-person volumes have to be re-applied or everyone comes back
        // at full volume.
        applyPlaybackToAll(room);
        syncParticipants(room);
        setStatus('connected');
        emitVoiceOccupancyChanged();
        reconnectToastShownRef.current = false;
      });

      room.on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
        // Our own leave() already cleared the ref and reset the UI.
        const wasLeave = roomRef.current !== room;
        roomRef.current = null;
        reconnectToastShownRef.current = false;
        // Dropping out ourselves is the one the user is most likely to miss,
        // since the screen may not even be open — beep before the toast.
        if (cuesArmedRef.current && !wasLeave) playVoiceCue('leave');
        cuesArmedRef.current = false;
        if (reason === DisconnectReason.PARTICIPANT_REMOVED) {
          emitToast('You were removed from the voice channel by a host.');
        } else if (reason === DisconnectReason.DUPLICATE_IDENTITY) {
          emitToast('You joined voice from another device, so this one left.');
        } else if (!wasLeave) {
          // Retries exhausted (~1 min) — leave the session so Join works again.
          emitToast('Could not reconnect in 1 min — tap Join to get back in.');
        }
        stopVoiceBackground();
        // join() starts a fresh session; without this the audio route stays
        // in call mode and the mic indicator can hang around.
        AudioSession.stopAudioSession().catch(() => {});
        setStatus('idle');
        setParticipants([]);
        setIsMuted(false);
        setIsLocalHandRaised(false);
        setIsDeafened(false);
        setIsPushToTalk(false);
        isDeafenedRef.current = false;
        isPushToTalkRef.current = false;
        speakingIdsRef.current.clear();
        connectionQualitiesRef.current.clear();
      });
      room.on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => {
        speakingIdsRef.current = new Set(
          speakers
            .filter((s) => !s.isLocal)
            .map((s) => s.identity),
        );
        syncParticipants(room);
      });
      room.on(
        RoomEvent.ConnectionQualityChanged,
        (quality: ConnectionQuality, participant: Participant) => {
          if (participant.isLocal) {
            // Shrink mic packets on Poor/Lost so speech still lands; expand
            // again when the link recovers.
            // Quiet adapt — no toast when bitrate drops for weak links.
            void applyMicBitrateForQuality(room, quality);
            return;
          }
          connectionQualitiesRef.current.set(
            participant.identity,
            mapConnectionQuality(quality),
          );
          syncParticipants(room);
        },
      );
      // Guild host-mute: the room metadata carries the mute list, permissions
      // carry the server-enforced result for this device.
      const refreshHostMuted = () => {
        const canPublish = room.localParticipant.permissions?.canPublish !== false;
        const muted = !canPublish;
        if (muted && !isHostMutedRef.current) {
          // Server just revoked our mic — reflect it locally.
          setIsMuted(true);
          emitToast('A host muted you. Raise your hand to ask for the mic.');
        }
        isHostMutedRef.current = muted;
        setIsHostMuted(muted);
      };
      if (isGuild) {
        room.on(RoomEvent.RoomMetadataChanged, (metadata: string) => {
          const next = parseRoomState(metadata);
          roomStateRef.current = next;
          setRoomState(next);
          syncParticipants(room);
        });
        room.on(RoomEvent.ParticipantAttributesChanged, () => syncParticipants(room));
        room.on(RoomEvent.ParticipantPermissionsChanged, (_prev, participant) => {
          if (participant?.isLocal) refreshHostMuted();
          syncParticipants(room);
        });
      }
      room.on(
        RoomEvent.DataReceived,
        (payload: Uint8Array, participant?: RemoteParticipant) => {
          try {
            const raw = JSON.parse(decoder.decode(payload)) as unknown;
            if (isMusicControlMsg(raw)) {
              ensureMusicEngine().handleMessage(raw);
              return;
            }
            const msg = raw as DataMsg;
            if (msg.type === 'hand_raise' && participant) {
              if (msg.raised) {
                // Beep once when a hand goes up (not on repeats / when deafened).
                if (
                  !handRaisedIdsRef.current.has(participant.identity) &&
                  !isDeafenedRef.current
                ) {
                  playHandRaiseCue();
                }
                handRaisedIdsRef.current.add(participant.identity);
              } else {
                handRaisedIdsRef.current.delete(participant.identity);
              }
              syncParticipants(room);
            }
          } catch {
            // Ignore malformed data messages
          }
        },
      );

      // Fresh createRoom + token right before connect. Opening the voice
      // screen mints a room that LiveKit deletes after emptyTimeout if nobody
      // has connected yet — without this re-fetch (and roomCreate on the
      // token), Join fails while chat occupancy logs "room does not exist".
      let connectUrl = url;
      let connectToken = token;
      try {
        console.log(`[voice-join] refresh-config room=${voiceRoom}`);
        const cfg = await getVoiceConfig(voiceRoom, peerId);
        if (cfg.mode === 'hosted' && cfg.url && cfg.token) {
          connectUrl = cfg.url;
          connectToken = cfg.token;
        }
      } catch (err) {
        console.warn(
          '[voice-join] refresh-config failed (using screen token):',
          err,
        );
      }

      // Minimal Join path: connect → show in-call UI → mic later.
      // AudioSession + immediate mic publish were killing the process on some
      // OEMs mid-Join — user only ever saw the Join lobby again after reopen.
      console.log(`[voice-join] connect room=${voiceRoom}`);
      await room.connect(connectUrl, connectToken);
      if (roomRef.current !== room) {
        // Left (or unmounted) while we were still connecting.
        console.log(`[voice-join] aborted-after-connect room=${voiceRoom}`);
        room.removeAllListeners();
        await room.disconnect().catch(() => undefined);
        return;
      }
      if (isGuild) {
        const initial = parseRoomState(room.metadata);
        roomStateRef.current = initial;
        setRoomState(initial);
      }

      // Host-muted (no publish right) OR Android: enter muted so WebRTC does
      // not open AudioRecord during the fragile connect window. Android unmutes
      // a moment later once the in-call screen is up and AppState is active.
      const hostMuted = room.localParticipant.permissions?.canPublish === false;
      const enterMuted = hostMuted || Platform.OS === 'android';
      isHostMutedRef.current = hostMuted;
      setIsHostMuted(hostMuted);
      setIsMuted(enterMuted);
      syncParticipants(room);
      setStatus('connected');
      emitVoiceOccupancyChanged();
      console.log(`[voice-join] connected room=${voiceRoom} muted=${enterMuted}`);
      void logVoiceJoin(voiceRoom, 'connected');
      preloadVoiceCues();
      cuesArmedRef.current = true;

      // Soft audio routing after UI is connected — never block Join on this.
      console.log(`[voice-join] audio-session room=${voiceRoom}`);
      void (async () => {
        try {
          await AudioSession.configureAudio({
            android: androidVoiceAudioConfig(),
          });
          await AudioSession.startAudioSession();
          await AudioSession.selectAudioOutput(
            Platform.OS === 'ios' ? 'force_speaker' : 'speaker',
          ).catch(() => undefined);
        } catch (err) {
          console.warn('AudioSession setup failed (continuing):', err);
        }
      })();

      if (!hostMuted && Platform.OS === 'android') {
        // Delay mic until the activity is foreground again — opening AudioRecord
        // during OEM overlays was the silent process kill after Join.
        setTimeout(() => {
          if (roomRef.current !== room) return;
          if (AppState.currentState !== 'active') {
            console.log(`[voice-join] mic-deferred-inactive room=${voiceRoom}`);
            return;
          }
          console.log(`[voice-join] mic-on room=${voiceRoom}`);
          room.localParticipant
            .setMicrophoneEnabled(true)
            .then(() => {
              if (roomRef.current === room) {
                setIsMuted(false);
                attachVoiceChanger();
              }
            })
            .catch((err) => console.warn('delayed mic failed:', err));
        }, 1200);
      } else if (!hostMuted) {
        console.log(`[voice-join] mic-on room=${voiceRoom}`);
        await room.localParticipant.setMicrophoneEnabled(true);
        attachVoiceChanger();
      } else {
        console.log(`[voice-join] mic-skipped-host-muted room=${voiceRoom}`);
      }
      // Late roster sync: LiveKit can still be hydrating remoteParticipants
      // right after connect on older phones.
      setTimeout(() => {
        if (roomRef.current === room) syncParticipants(room);
      }, 250);
      setTimeout(() => {
        if (roomRef.current === room) syncParticipants(room);
      }, 1000);
    } catch (err: any) {
      // Don't leave a half-connected Room holding the mic / audio session.
      const failed = roomRef.current;
      roomRef.current = null;
      failed?.removeAllListeners();
      // disconnect() may not return a Promise on every native stub — never throw here.
      await Promise.resolve(failed?.disconnect()).catch(() => undefined);
      await Promise.resolve(AudioSession.stopAudioSession()).catch(() => undefined);
      const detail = err?.message ?? 'Could not join voice channel';
      console.log(`[voice-join] error room=${voiceRoom} detail=${detail}`);
      setErrorMessage(detail);
      setStatus('error');
      void logVoiceJoin(voiceRoom, 'error', detail);
    } finally {
      joiningRef.current = false;
    }
    // Both playback helpers are stable (no changing deps), so listing them
    // doesn't churn `join` — it just keeps the lint rule honest.
  }, [
    url,
    token,
    voiceRoom,
    peerId,
    isGuild,
    isDirect,
    syncParticipants,
    applyPlaybackTo,
    applyPlaybackToAll,
    ensureMusicEngine,
    leave,
  ]);

  const toggleMute = useCallback(() => {
    const room = roomRef.current;
    if (!room) return;
    // Don't toggle mic in PTT mode; pttStart/pttStop control it
    if (isPushToTalkRef.current) return;
    if (isHostMutedRef.current) {
      emitToast('A host muted you. Raise your hand to ask for the mic.');
      return;
    }
    setIsMuted((prev) => {
      const nextMuted = !prev;
      room.localParticipant.setMicrophoneEnabled(!nextMuted).then(
        () => {
          if (!nextMuted) attachVoiceChanger();
        },
        (err) => console.warn('mic toggle failed:', err),
      );
      return nextMuted;
    });
  }, []);

  const setParticipantVolume = useCallback(
    (participantId: string, volume: number) => {
      const room = roomRef.current;
      if (!room) return;
      const participant = room.remoteParticipants.get(participantId);
      const clamped = Math.max(0, Math.min(1, volume));
      localVolumesRef.current.set(participantId, clamped);
      if (participant && !isDeafenedRef.current) {
        participant.setVolume(clamped);
      }
      syncParticipants(room);
    },
    [syncParticipants],
  );

  const toggleParticipantMute = useCallback(
    (participantId: string) => {
      const currentVol = localVolumesRef.current.get(participantId) ?? 1;
      const nextVol = currentVol === 0 ? 1 : 0;
      setParticipantVolume(participantId, nextVol);
    },
    [setParticipantVolume],
  );

  const toggleHandRaise = useCallback(() => {
    setIsLocalHandRaised((prev) => {
      const next = !prev;
      publishData({ type: 'hand_raise', raised: next });
      return next;
    });
  }, [publishData]);

  const hostAction = useCallback(
    (action: 'muteAll' | 'unmuteAll' | 'mute' | 'unmute' | 'kick', userId?: string) => {
      moderateVoice(voiceRoom, action, userId).catch((err) => {
        console.warn(`voice ${action} failed:`, err);
        emitToast(errorText(err));
      });
    },
    [voiceRoom],
  );

  const kickParticipant = useCallback(
    (participantId: string) => hostAction('kick', participantId),
    [hostAction],
  );
  const muteAll = useCallback(() => hostAction('muteAll'), [hostAction]);
  const unmuteAll = useCallback(() => hostAction('unmuteAll'), [hostAction]);
  const setParticipantHostMuted = useCallback(
    (id: string, muted: boolean) => hostAction(muted ? 'mute' : 'unmute', id),
    [hostAction],
  );

  const toggleDeafen = useCallback(() => {
    const room = roomRef.current;
    if (!room) return;
    setIsDeafened((prev) => {
      const nextDeafened = !prev;
      isDeafenedRef.current = nextDeafened;
      // Deafen only silences incoming audio — mic stays under mute / PTT control.
      applyPlaybackToAll(room);
      musicEngineRef.current?.setDeafened(nextDeafened);
      return nextDeafened;
    });
  }, [applyPlaybackToAll]);

  const startMusicShare = useCallback(
    (pick: { title: string; mime: string; uri: string }) => {
      if (status !== 'connected' || !roomRef.current) {
        emitToast('Join voice first to share music');
        return;
      }
      void ensureMusicEngine()
        .startLocalShare(pick)
        .then(() => {
          emitToast('Sharing music — nothing is uploaded to our servers');
        })
        .catch((err: unknown) => {
          const message = err instanceof Error ? err.message : 'Could not share music';
          emitToast(message);
        });
    },
    [status, ensureMusicEngine],
  );

  const stopMusicShare = useCallback(() => {
    musicEngineRef.current?.stop(true);
    setMusicShare(null);
  }, []);

  const toggleScreenShare = useCallback(() => {
    const room = roomRef.current;
    if (!room || status !== 'connected') return;
    if (Platform.OS === 'web') {
      emitToast('Screen share is available on the Android app');
      return;
    }
    if (isScreenSharingRef.current) {
      const screenTrack = room.localParticipant.getTrackPublication(
        Track.Source.ScreenShare,
      )?.track?.mediaStreamTrack;
      room.localParticipant.setScreenShareEnabled(false).then(
        () => {
          isScreenSharingRef.current = false;
          setIsScreenSharing(false);
          setVoiceScreenSharing(false);
          refreshScreenShare(room);
          // livekit-client only stop()s the underlying track, which halts
          // capture but leaves Android's MediaProjection foreground service
          // (and its "screen is being shared" notification) running —
          // release() is what actually tears that down.
          (screenTrack as unknown as { release?: () => void })?.release?.();
        },
        (err) => {
          console.warn('stop screen share failed:', err);
          emitToast('Could not stop screen share');
        },
      );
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
    // Someone else already sharing — avoid stacking two shares. Checked on
    // the publication so a share we have not finished subscribing to still
    // counts.
    for (const p of room.remoteParticipants.values()) {
      if (p.getTrackPublication(Track.Source.ScreenShare)) {
        emitToast(`${p.name || p.identity} is already sharing`);
        return;
      }
    }
    // RN Android getDisplayMedia is video-only; mic stays a separate LiveKit track.
    room.localParticipant
      .setScreenShareEnabled(true, { audio: false, contentHint: 'motion' })
      .then(
        async () => {
          isScreenSharingRef.current = true;
          setIsScreenSharing(true);
          setVoiceScreenSharing(true);
          // Keep mic live while sharing so voice continues alongside the video.
          if (
            !isMutedRef.current &&
            !isPushToTalkRef.current &&
            !isHostMutedRef.current &&
            room.localParticipant.permissions?.canPublish !== false
          ) {
            try {
              await room.localParticipant.setMicrophoneEnabled(true);
              attachVoiceChanger();
            } catch (err) {
              console.warn('re-enable mic during screen share failed:', err);
            }
          }
          refreshScreenShare(room);
          emitToast('Sharing screen — others in this voice call can see it');
        },
        (err: unknown) => {
          console.warn('start screen share failed:', err);
          const name =
            err && typeof err === 'object' && 'name' in err
              ? String((err as { name?: unknown }).name ?? '')
              : '';
          const message =
            err && typeof err === 'object' && 'message' in err
              ? String((err as { message?: unknown }).message ?? '')
              : '';
          // User closed / dismissed the Android share sheet — not a failure
          // worth toasting ("blocked" / "not allowed" reads as an error).
          const cancelled =
            name === 'NotAllowedError' ||
            name === 'AbortError' ||
            /NotAllowed|AbortError|PermissionDenied|denied|cancel/i.test(
              message,
            );
          if (cancelled) return;
          emitToast(message || 'Could not start screen share');
        },
      );
  }, [status, refreshScreenShare]);

  const toggleCamera = useCallback(() => {
    const room = roomRef.current;
    if (!room || status !== 'connected') return;
    if (!isDirect) {
      emitToast('Video is only available on 1-on-1 calls');
      return;
    }
    if (Platform.OS === 'web') {
      emitToast('Video calls are available on the mobile app');
      return;
    }
    if (isCameraOnRef.current) {
      room.localParticipant.setCameraEnabled(false).then(
        () => {
          isCameraOnRef.current = false;
          setIsCameraOn(false);
          refreshCameras(room);
          emitToast('Camera off — back to voice');
        },
        (err) => {
          console.warn('stop camera failed:', err);
          emitToast('Could not turn camera off');
        },
      );
      return;
    }

    const startCamera = async () => {
      if (Platform.OS === 'android') {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.CAMERA,
          {
            title: 'Camera Access',
            message:
              'Sacred Team Coach needs the camera to switch this 1-on-1 call to video.',
            buttonPositive: 'Allow',
            buttonNegative: 'Not Now',
          },
        );
        if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
          emitToast('Camera permission is required for video');
          return;
        }
      }
      // Screen + camera at once is heavy on mid-range phones — drop share first.
      if (isScreenSharingRef.current) {
        try {
          await room.localParticipant.setScreenShareEnabled(false);
          isScreenSharingRef.current = false;
          setIsScreenSharing(false);
          setVoiceScreenSharing(false);
        } catch (err) {
          console.warn('stop screen share before camera failed:', err);
        }
      }
      await room.localParticipant.setCameraEnabled(true, {
        facingMode: 'user',
      });
      isCameraOnRef.current = true;
      setIsCameraOn(true);
      refreshCameras(room);
      emitToast('Video on — they can see you now');
    };

    void startCamera().catch((err: unknown) => {
      console.warn('start camera failed:', err);
      const message =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message?: unknown }).message ?? '')
          : '';
      // Narrow on purpose. The old test was /NotAllowed|PermissionDenied|
      // permission/i, and the bare word "permission" appears in plenty of
      // unrelated WebRTC errors — so a camera that failed for some other
      // reason told the user to "allow camera access in settings", which they
      // had already done. On Android we have just confirmed the grant above,
      // so a denial here can only mean the OS revoked it mid-call.
      const denied = /NotAllowedError|PermissionDenied|NotReadableError/i.test(
        message,
      );
      emitToast(
        denied
          ? 'Camera blocked — allow camera access in settings'
          : message
            ? `Could not start video: ${message}`
            : 'Could not start video',
      );
    });
  }, [status, isDirect, refreshCameras]);

  // LiveKit re-acquires the camera track with the new facing mode — same
  // call as starting it, just flipped. No-op while the camera is off.
  const switchCamera = useCallback(() => {
    const room = roomRef.current;
    if (!room || !isCameraOnRef.current) return;
    cameraFacingRef.current = cameraFacingRef.current === 'user' ? 'environment' : 'user';
    room.localParticipant
      .setCameraEnabled(true, { facingMode: cameraFacingRef.current })
      .catch((err: unknown) => {
        console.warn('switch camera failed:', err);
        emitToast('Could not flip camera');
      });
  }, []);

  const togglePushToTalk = useCallback(() => {
    const room = roomRef.current;
    if (!room) return;
    setIsPushToTalk((prev) => {
      const nextPTT = !prev;
      isPushToTalkRef.current = nextPTT;
      if (nextPTT) {
        // Entering PTT mode: mute mic immediately
        room.localParticipant.setMicrophoneEnabled(false);
        setIsMuted(true);
      } else {
        // Leaving PTT mode: restore mic (unless host-muted)
        if (!isHostMutedRef.current) {
          room.localParticipant.setMicrophoneEnabled(true);
          setIsMuted(false);
        }
      }
      return nextPTT;
    });
  }, []);

  const pttStart = useCallback(() => {
    const room = roomRef.current;
    if (!room || !isPushToTalkRef.current) return;
    if (isHostMutedRef.current) {
      emitToast('A host muted you. Raise your hand to ask for the mic.');
      return;
    }
    room.localParticipant.setMicrophoneEnabled(true);
    setIsMuted(false);
  }, []);

  const pttStop = useCallback(() => {
    const room = roomRef.current;
    if (!room || !isPushToTalkRef.current) return;
    room.localParticipant.setMicrophoneEnabled(false);
    setIsMuted(true);
  }, []);

  // Keep voice alive in background — WebRTC audio runs natively, we just
  // prevent any JS-side auto-disconnect logic from firing.
  useEffect(() => {
    const handleAppState = (_nextState: AppStateStatus) => {
      // Intentionally no-op: do not disconnect when backgrounded.
      // On iOS, UIBackgroundModes audio+voip (in app.config.ts) keeps the
      // process alive. On Android, the native WebRTC module keeps audio running.
    };
    const sub = AppState.addEventListener('change', handleAppState);
    return () => sub.remove();
  }, []);

  // The hook lives in VoiceContext; unmount == deactivate (or switching
  // team <-> guild). Never leave the mic / room connection behind.
  useEffect(() => {
    return () => {
      musicEngineRef.current?.dispose();
      musicEngineRef.current = null;
      roomRef.current?.disconnect();
      roomRef.current = null;
      stopVoiceBackground();
      AudioSession.stopAudioSession().catch(() => {});
    };
  }, []);

  // Call timer starts as soon as this client is in the room, even alone.
  // Reconnect keeps the original start; leave / fatal error clears it.
  useEffect(() => {
    if (status === 'connected') {
      setConnectedAt((prev) => prev ?? Date.now());
    } else if (status === 'idle' || status === 'error') {
      setConnectedAt(null);
    }
  }, [status]);

  // Keep-alive FGS after connected + background. Never start on Join.
  // connectedAt sticky so mute toggles don't reset the grace window.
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
    const notificationStartMs = isDirect
      ? directAnsweredAt ?? 0
      : voiceBgConnectedAtRef.current;
    const peerName = getDirectCallSession().peer?.name ?? '';
    const title = isGuild ? 'Guild Voice' : isDirect ? peerName || 'Call' : 'Team Voice';
    const text = isDirect
      ? 'Ongoing call. Tap to return.'
      : 'You are in voice. Tap to return to the voice channel.';
    // This used to always collapse to 'team'/'guild' — a Direct call's
    // notification said "Team Voice" and tapping it opened Team Voice
    // instead of the actual 1-on-1 call.
    const room = voiceRoom;
    let graceTimer: ReturnType<typeof setTimeout> | null = null;

    const pushNow = () => {
      startVoiceBackground(title, text, {
        muted: isMuted,
        deafened: isDeafened,
        room,
        peerId,
        connectedAtMs: notificationStartMs,
        peerName,
      });
    };
    const pushIfBackgrounded = (appState: AppStateStatus) => {
      if (isDirect) {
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
  }, [status, isMuted, isDeafened, isGuild, isDirect, voiceRoom, peerId, directAnsweredAt]);

  // Mute / Deafen / Leave tapped on the notification itself (app backgrounded).
  useEffect(() => {
    return addVoiceNotificationActionListener((action) => {
      if (action === 'mute') toggleMute();
      else if (action === 'deafen') toggleDeafen();
      else if (action === 'leave') leave();
    });
  }, [toggleMute, toggleDeafen, leave]);

  const roomCount =
    status === 'connected' ? participants.length + 1 : undefined;
  const canModerate = !!options.canModerate;
  const roomMax = options.max;
  const isListenOnly = roomState.listenOnly;

  // Stable identity until something actually changes: VoiceProvider stores
  // this in state, so a fresh object per render looped forever (app hang).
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
      screenShares: screenShare
        ? [
            {
              ...screenShare,
              shareId:
                screenShare.shareId ??
                `${screenShare.participantId}:screen`,
            },
          ]
        : [],
      screenShare,
      selectScreenShare: () => undefined,
      isCameraOn,
      localCamera,
      remoteCamera,
      // No picker on Direct/hosted — a 1-on-1 call only ever has the one
      // other camera, so the big viewer just prefers it over your own.
      cameraShare: remoteCamera ?? localCamera,
      musicShare,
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
      room: voiceRoom,
      roomCount,
      roomMax,
      ...(isGuild
        ? {
            canModerate,
            isHostMuted,
            isListenOnly,
            muteAll,
            unmuteAll,
            setParticipantHostMuted,
          }
        : {}),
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
      screenShare,
      isCameraOn,
      localCamera,
      remoteCamera,
      musicShare,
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
      isGuild,
      voiceRoom,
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
