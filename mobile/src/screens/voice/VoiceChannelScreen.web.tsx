import React from 'react';
import { View, Text } from 'react-native';
import { useSharedStyles } from '../shared';
import { useTheme } from '../../theme/ThemeContext';
import type { VoiceRoomKind } from '../../api/voice';

// Metro picks this file automatically when bundling for web (the .web.tsx
// extension wins over the plain .tsx for this import path). It deliberately
// never imports '@livekit/react-native-webrtc' or 'mediasoup-client' —
// both throw at import time when their native module isn't present, which
// would crash the entire app bundle on web, not just this screen.

/** Web has no native video view; callers already treat null as "skip preview". */
export function loadVideoView(): React.ComponentType<{
  videoTrack?: unknown;
  style?: object;
  objectFit?: 'cover' | 'contain';
  mirror?: boolean;
}> | null {
  return null;
}

export function loadRtcView(): React.ComponentType<{
  streamURL: string;
  style?: object;
  objectFit?: 'cover' | 'contain';
  mirror?: boolean;
  zOrder?: number;
}> | null {
  return null;
}

export function VoiceScreenRoot({
  room,
}: {
  room: VoiceRoomKind;
  peer?: { id: string; name: string };
}) {
  const shared = useSharedStyles();
  const { colors } = useTheme();
  const title =
    room === 'guild'
      ? 'Guild Voice'
      : room === 'organization'
        ? 'Organization Voice'
        : room === 'direct'
          ? 'Direct Voice'
          : room === 'game'
            ? 'Game Voice'
            : 'Team Voice';
  return (
    <View style={shared.container}>
      <Text style={shared.title}>{title}</Text>
      <Text style={{ textAlign: 'center', color: colors.textMuted }}>
        Voice channels need the native Android/iOS app — they're not available in this
        web preview.
      </Text>
    </View>
  );
}

export function VoiceChannelScreen() {
  const shared = useSharedStyles();
  const { colors } = useTheme();
  return (
    <View style={shared.container}>
      <Text style={shared.title}>Team Voice</Text>
      <Text style={{ textAlign: 'center', color: colors.textMuted }}>
        Voice channels need the native Android/iOS app — they're not available in this
        web preview.
      </Text>
    </View>
  );
}

export function GuildVoiceScreen() {
  return <VoiceScreenRoot room="guild" />;
}

export function OrganizationVoiceScreen() {
  return <VoiceScreenRoot room="organization" />;
}
