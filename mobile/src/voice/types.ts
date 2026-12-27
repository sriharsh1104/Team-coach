import type { VideoTrack } from 'livekit-client';
import type { MusicShareInfo } from './musicShare';

export type VoiceChannelStatus = 'idle' | 'connecting' | 'connected' | 'error';

export type { MusicShareInfo };

/**
 * Which room a session is in. 'direct' is an admin-granted 1-on-1 call
 * between two people who both hold the permission — hosted voice only.
 * 'game' is whoever's playing or watching one live Games room — always
 * self-hosted, regardless of how team/guild voice is configured.
 */
export type VoiceRoomKind = 'team' | 'guild' | 'organization' | 'direct' | 'game';

export type ConnectionQualityLevel = 'excellent' | 'good' | 'poor' | 'lost' | 'unknown';

export type VoiceScreenShare = {
  participantId: string;
  participantName: string;
  isLocal: boolean;
  /** LiveKit video track for rendering; null when using mediasoup RTCView. */
  videoTrack: VideoTrack | null;
  /**
   * mediasoup / react-native-webrtc stream URL for RTCView.
   * Local screen shares stay null (mirroring capture causes a black loop);
   * local camera may set a preview URL.
   */
  streamURL?: string | null;
  /** Stable id for picker (producerId or LiveKit publication sid). */
  shareId?: string;
};

/** Client device class — display only, never used for auth. */
export type VoiceClientPlatform = 'mobile' | 'desktop' | 'web';

export interface VoiceParticipant {
  id: string;
  name: string;
  /** Profile photo shown as a small circular avatar in the participant list. */
  avatarUrl?: string | null;
  /** True when this client has locally muted (deafened) that participant. */
  isLocallyMuted: boolean;
  /** True when LiveKit detects this participant is actively speaking. */
  isSpeaking: boolean;
  /** True when this participant has raised their hand. */
  isHandRaised: boolean;
  /** Local playback volume for this participant (0–1). */
  localVolume: number;
  /** Connection quality for this participant. */
  connectionQuality: ConnectionQualityLevel;
  /** True when this participant is publishing a screen share. */
  isScreenSharing?: boolean;
  /** True when this participant is publishing a camera. */
  isCameraOn?: boolean;
  /** True when this participant is sharing music over mediasoup. */
  isPlayingMusic?: boolean;
  /** mobile app | Tauri desktop | browser — small roster badge. */
  platform?: VoiceClientPlatform;
  /** Guild voice: a host muted this person (or listen-only is on). */
  isHostMuted?: boolean;
  /** Guild voice: owner / coach / guild leader. */
  isModerator?: boolean;
}

// Both the self-hosted (mediasoup) and hosted (LiveKit) implementations
// expose this same shape so VoiceChannelScreen doesn't need to know which
// one is active.
export interface VoiceChannelController {
  status: VoiceChannelStatus;
  errorMessage?: string;
  /**
   * When this client joined the current session. Null until connected.
   * Sticky across a reconnect so the on-screen timer does not restart.
   */
  connectedAt?: number | null;
  participants: VoiceParticipant[];
  isMuted: boolean;
  /** Whether the local user has raised their hand. */
  isLocalHandRaised: boolean;
  /** Whether the local user is deafened (all remote audio muted; mic unchanged). */
  isDeafened: boolean;
  /** Whether push-to-talk mode is active (mic only opens while holding PTT). */
  isPushToTalk: boolean;
  /** Whether this client is currently sharing its screen. */
  isScreenSharing: boolean;
  /** All active screen shares in the room (multi-share on mediasoup). */
  screenShares?: VoiceScreenShare[];
  /** Currently selected share for the big viewer (defaults to first remote). */
  screenShare: VoiceScreenShare | null;
  /** Pick whose screen to watch when several people are sharing. */
  selectScreenShare?: (shareId: string) => void;
  /**
   * Local front-camera published (1-on-1 direct, or team/guild on mediasoup).
   */
  isCameraOn: boolean;
  /** Our own camera track for local preview / PiP. */
  localCamera: VoiceScreenShare | null;
  /** Peer camera track in a 1-on-1 call, if they switched to video. */
  remoteCamera: VoiceScreenShare | null;
  /** All active cameras in the room (mediasoup multi-cam). */
  cameraShares?: VoiceScreenShare[];
  /**
   * Currently selected camera for the big single-camera viewer — symmetric
   * with `screenShare` (can resolve to your own camera or anyone else's,
   * unlike `remoteCamera` which only ever picks a peer's). Falls back to
   * `remoteCamera ?? localCamera` on hosted/Direct voice, which has no
   * picker since a 1-on-1 call only ever has the one other camera to show.
   */
  cameraShare?: VoiceScreenShare | null;
  /** Pick whose camera to watch when several are on. */
  selectCamera?: (shareId: string) => void;
  /**
   * Active music share (peer-to-peer over the voice data channel — not stored
   * in our DB). Null when nobody is sharing.
   */
  musicShare: MusicShareInfo | null;
  join: () => Promise<void>;
  leave: () => void;
  toggleMute: () => void;
  /** Start/stop sharing this device's screen with others in the voice call. */
  toggleScreenShare: () => void;
  /** Publish / unpublish the front camera mid-call (direct hosted, or mediasoup). */
  toggleCamera: () => void;
  /** Flip between front and back camera while it's on. No-op if it's off. */
  switchCamera?: () => void;
  /** Which local lens is live. Used so the back-camera preview is not mirrored. */
  cameraFacing?: 'user' | 'environment';
  /**
   * Self-hosted: local uplink looks weak (loss/RTT). UI can warn to turn off
   * camera/screen — we never force-stop video.
   */
  isUplinkWeak?: boolean;
  /**
   * Share a local audio file with everyone in the call (peer-to-peer data
   * channel — nothing is saved on our servers / DB).
   */
  startMusicShare: (pick: { title: string; mime: string; uri: string }) => void;
  /** Stop the active music share (broadcasts stop if we started it). */
  stopMusicShare: () => void;
  /** Mute/unmute another person in your own ears only (Discord-style). Kept for backwards compat — calls setParticipantVolume(id, 0). */
  toggleParticipantMute: (participantId: string) => void;
  /** Toggle local hand raise on/off, broadcasting to all participants. */
  toggleHandRaise: () => void;
  /** Set per-participant local playback volume (0–1). */
  setParticipantVolume: (id: string, volume: number) => void;
  /** Kick a participant from the voice channel (admin/coach only). */
  kickParticipant: (id: string) => void;
  /** Toggle deafen: silences all remote audio in your ears. Mic stays independent. */
  toggleDeafen: () => void;
  // ---- Guild voice (self-hosted only; undefined on team / hosted voice) ----
  /** Which room this session is in. */
  room?: VoiceRoomKind;
  /** You are a host: can mute/unmute everyone and remove people. */
  canModerate?: boolean;
  /** A host muted you — your mic is silent for others until they unmute you. */
  isHostMuted?: boolean;
  /** "Mute all" is on: only hosts (and people they unmuted) can speak. */
  isListenOnly?: boolean;
  /** People in the room right now / maximum allowed. */
  roomCount?: number;
  roomMax?: number;
  /** Host: silence everyone except hosts. */
  muteAll?: () => void;
  /** Host: let everyone talk again. */
  unmuteAll?: () => void;
  /** Host: mute or unmute one person for the whole room. */
  setParticipantHostMuted?: (id: string, muted: boolean) => void;
  /** Toggle push-to-talk mode on/off. When entering PTT mode, mic is muted immediately. */
  togglePushToTalk: () => void;
  /** Unmute mic while holding in PTT mode. */
  pttStart: () => void;
  /** Re-mute mic when releasing in PTT mode. */
  pttStop: () => void;
}
