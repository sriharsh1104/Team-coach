export type VoiceChannelStatus = 'idle' | 'connecting' | 'connected' | 'error';

export type VoiceRoomKind = 'team' | 'guild';

export type VoiceParticipant = {
  id: string;
  name: string;
  avatarUrl?: string | null;
  isSpeaking: boolean;
  isHandRaised: boolean;
  isHostMuted?: boolean;
  isModerator?: boolean;
};

export type VoiceChannelController = {
  status: VoiceChannelStatus;
  errorMessage?: string;
  participants: VoiceParticipant[];
  isMuted: boolean;
  isDeafened: boolean;
  isLocalHandRaised: boolean;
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
  muteAll?: () => void;
  unmuteAll?: () => void;
  setParticipantHostMuted?: (id: string, muted: boolean) => void;
  kickParticipant?: (id: string) => void;
};
