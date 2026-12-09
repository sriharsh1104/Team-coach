import React from 'react';
import { ScrollView, Text, View } from 'react-native';
import type { ChatTeammate } from '../../api/types';
import { ThemeColors } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { SoftPressable } from '../../ui/SoftPressable';
import { ChannelAvatar } from './ChannelAvatar';

type Props = {
  users: ChatTeammate[];
  onPressUser: (mate: ChatTeammate) => void;
};

/**
 * WhatsApp-style online rail under the inbox search: every teammate who is
 * online right now (even with no DM yet), horizontal scroll when they
 * overflow the screen.
 */
export function OnlineNowStrip({ users, onPressUser }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);

  if (users.length === 0) return null;

  return (
    <View style={styles.wrap} accessibilityRole="summary">
      <Text style={[styles.label, { color: colors.textMuted }]}>Online</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
        accessibilityLabel={`${users.length} online`}
      >
        {users.map((mate) => {
          const label = shortName(mate.name);
          return (
            <SoftPressable
              key={mate.userId}
              style={styles.item}
              onPress={() => onPressUser(mate)}
              pressScale={0.94}
              accessibilityRole="button"
              accessibilityLabel={`${mate.name}, online`}
            >
              <ChannelAvatar
                uri={mate.avatarUrl}
                size={52}
                fallback={(mate.name || '?').slice(0, 1).toUpperCase()}
                previewable={false}
                online
              />
              <Text
                style={[styles.name, { color: colors.text }]}
                numberOfLines={1}
              >
                {label}
              </Text>
            </SoftPressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

function shortName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  const first = trimmed.split(/\s+/)[0] ?? trimmed;
  return first.length > 10 ? `${first.slice(0, 9)}…` : first;
}

function makeStyles(_c: ThemeColors) {
  return {
    wrap: {
      paddingTop: 4,
      paddingBottom: 2,
    },
    label: {
      fontSize: 11,
      fontWeight: '700' as const,
      letterSpacing: 0.6,
      textTransform: 'uppercase' as const,
      paddingHorizontal: 16,
      marginBottom: 6,
    },
    row: {
      paddingHorizontal: 12,
      gap: 4,
      alignItems: 'flex-start' as const,
    },
    item: {
      width: 72,
      alignItems: 'center' as const,
      paddingVertical: 4,
      paddingHorizontal: 4,
    },
    name: {
      marginTop: 6,
      fontSize: 11,
      fontWeight: '600' as const,
      textAlign: 'center' as const,
      width: '100%' as const,
    },
  };
}
