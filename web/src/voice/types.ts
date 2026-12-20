export type VoiceChannelStatus = 'idle' | 'connecting' | 'connected' | 'error';

export type VoiceRoomKind = 'team' | 'guild' | 'organization' | 'direct' | 'game';

/** Client device class — display only. */
export type VoiceClientPlatform = 'mobile' | 'desktop' | 'web';

export type VoiceVideoShare = {
  participantId: string;
  participantName: string;
  isLocal: boolean;
  /** MediaStream for <video> — local camera preview or remote consumer. */
  stream: MediaStream | null;
  shareId: string;
};

export type VoiceMusicShare = {
  title: string;
  isLocal: boolean;
  fromName: string;
  status: 'playing';
};

export type VoiceParticipant = {
  id: string;
  name: string;
  avatarUrl?: string | null;
  isSpeaking: boolean;
  isHandRaised: boolean;
  isHostMuted?: boolean;
  isModerator?: boolean;
  isScreenSharing?: boolean;
  isCameraOn?: boolean;
  isPlayingMusic?: boolean;
  platform?: VoiceClientPlatform;
};

export type VoiceChannelController = {
  status: VoiceChannelStatus;
  errorMessage?: string;
  participants: VoiceParticipant[];
  isMuted: boolean;
  isDeafened: boolean;
  isLocalHandRaised: boolean;
  isScreenSharing: boolean;
  screenShares: VoiceVideoShare[];
  screenShare: VoiceVideoShare | null;
  selectScreenShare: (shareId: string) => void;
  isCameraOn: boolean;
  localCamera: VoiceVideoShare | null;
  remoteCamera: VoiceVideoShare | null;
  cameraShares: VoiceVideoShare[];
  /**
   * Currently selected camera for the big viewer — symmetric with
   * `screenShare` (can resolve to your own camera or anyone else's), unlike
   * `remoteCamera` which only ever picks a peer's and ignores an explicit
   * self-selection.
   */
  cameraShare?: VoiceVideoShare | null;
  selectCamera: (shareId: string) => void;
  musicShare: VoiceMusicShare | null;
  canShareScreen: boolean;
  canUseCamera: boolean;
  canShareMusic: boolean;
  room: VoiceRoomKind;
  canModerate?: boolean;
  isHostMuted?: boolean;
  isListenOnly?: boolean;
  roomCount?: number;
  roomMax?: number;
  join: () => Promise<void>;
  leave: () => void;
  toggleMute: () => void;
  toggleDeafen: () => void;
  toggleHandRaise: () => void;
  toggleScreenShare: () => void;
  toggleCamera: () => void;
  /** Flips front/back on a device with more than one camera; no-op otherwise. */
  switchCamera?: () => void;
  startMusicShare: (file: File) => void;
  stopMusicShare: () => void;
  muteAll?: () => void;
  unmuteAll?: () => void;
  setParticipantHostMuted?: (id: string, muted: boolean) => void;
  kickParticipant?: (id: string) => void;
};
