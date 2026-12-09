import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { AppIcon } from '../../ui/AppIcon';
import { ChannelAvatar } from '../chat/ChannelAvatar';
import { GameRoomStatus, useGameVoice } from '../../games/useGameVoice';
import { ThemeColors } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';

type Props = {
  roomId: string;
  status: GameRoomStatus;
};

/**
 * Compact voice strip for a live Games room — players and spectators alike
 * can join. Sits above the board, not inside it, so every game picks it up
 * the same way regardless of whether that board brings its own chrome.
 */
export function GameVoiceBar({ roomId, status }: Props) {
  const styles = useThemedStyles(voiceBarStyles);
  const { colors } = useTheme();
  const { controller, inOtherCall, autoJoin, toggleAutoJoin, join, leave, live } =
    useGameVoice(roomId, status);

  // Game voice is its own channel — only while playing or watching.
  if (!live) return null;

  if (!controller || controller.status === 'idle') {
    return (
      <View style={styles.bar}>
        <Pressable
          onPress={() => void join()}
          disabled={inOtherCall}
          style={styles.joinBtn}
          accessibilityRole="button"
          accessibilityLabel={
            inOtherCall ? 'Busy in another voice call' : 'Join game voice'
          }
        >
          <AppIcon name="headset" size={16} color={inOtherCall ? colors.textMuted : colors.link} />
          <Text style={[styles.joinText, inOtherCall && { color: colors.textMuted }]}>
            {inOtherCall ? 'Busy in another call' : 'Join game voice'}
          </Text>
        </Pressable>
        <Pressable
          onPress={toggleAutoJoin}
          style={styles.autoBtn}
          accessibilityRole="switch"
          accessibilityState={{ checked: autoJoin }}
          accessibilityLabel="Auto-join game voice when a match starts"
        >
          <Text style={styles.autoText}>Auto-join {autoJoin ? 'on' : 'off'}</Text>
        </Pressable>
      </View>
    );
  }

  const { status: connStatus, participants, isMuted, toggleMute } = controller;
  const speaking = new Set(participants.filter((p) => p.isSpeaking).map((p) => p.id));

  return (
    <View style={styles.bar}>
      <View style={styles.participants}>
        {participants.slice(0, 5).map((p, i) => (
          <View
            key={p.id}
            style={[
              styles.avatarWrap,
              {
                marginLeft: i === 0 ? 0 : -8,
                zIndex: 5 - i,
                borderColor: speaking.has(p.id) ? '#22c55e' : colors.bg,
              },
            ]}
          >
            <ChannelAvatar
              uri={p.avatarUrl}
              size={22}
              fallback={(p.name[0] ?? '?').toUpperCase()}
              previewable={false}
            />
          </View>
        ))}
        <Text style={styles.statusText} numberOfLines={1}>
          {connStatus === 'connecting'
            ? 'Connecting…'
            : `${participants.length} in voice`}
        </Text>
      </View>
      <View style={styles.actions}>
        <Pressable
          onPress={toggleMute}
          style={styles.iconBtn}
          accessibilityRole="button"
          accessibilityLabel={isMuted ? 'Unmute microphone' : 'Mute microphone'}
        >
          <AppIcon name={isMuted ? 'mic-off' : 'mic'} size={18} color={isMuted ? colors.danger : colors.text} />
        </Pressable>
        <Pressable
          onPress={leave}
          style={styles.iconBtn}
          accessibilityRole="button"
          accessibilityLabel="Leave game voice"
        >
          <AppIcon name="headset-off" size={18} color={colors.danger} />
        </Pressable>
      </View>
    </View>
  );
}

function voiceBarStyles(c: ThemeColors) {
  return {
    bar: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'space-between' as const,
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 6,
      backgroundColor: c.surface,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    joinBtn: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 6,
    },
    joinText: { color: c.link, fontSize: 12, fontWeight: '800' as const },
    autoBtn: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 999,
      backgroundColor: c.bg,
      borderWidth: 1,
      borderColor: c.border,
    },
    autoText: { color: c.textMuted, fontSize: 10, fontWeight: '700' as const },

    participants: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 6, flexShrink: 1 },
    avatarWrap: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, overflow: 'hidden' as const },
    statusText: { color: c.textMuted, fontSize: 11, fontWeight: '700' as const, marginLeft: 4 },

    actions: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 4 },
    iconBtn: { width: 30, height: 30, alignItems: 'center' as const, justifyContent: 'center' as const },
  };
}
