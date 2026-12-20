import React, { useRef, useState } from 'react';
import {
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  Text,
  View,
} from 'react-native';
import type { ChatTeammate } from '../../api/types';
import { ThemeColors } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { AppIcon } from '../../ui/AppIcon';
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
  const scrollRef = useRef<ScrollView>(null);
  const offsetRef = useRef(0);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [contentWidth, setContentWidth] = useState(0);
  const [offset, setOffset] = useState(0);

  if (users.length === 0) return null;

  const overflows = contentWidth > viewportWidth + 4;
  const canScrollLeft = overflows && offset > 4;
  const canScrollRight = overflows && offset + viewportWidth < contentWidth - 4;

  const move = (direction: -1 | 1) => {
    const step = Math.max(viewportWidth * 0.75, 76);
    const max = Math.max(contentWidth - viewportWidth, 0);
    const next = Math.min(Math.max(offsetRef.current + direction * step, 0), max);
    offsetRef.current = next;
    setOffset(next);
    scrollRef.current?.scrollTo({ x: next, animated: true });
  };

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = event.nativeEvent.contentOffset.x;
    offsetRef.current = x;
    setOffset(x);
  };

  return (
    <View style={styles.wrap} accessibilityRole="summary">
      <Text style={[styles.label, { color: colors.textMuted }]}>Online</Text>
      <View style={styles.rail}>
        <ScrollView
          ref={scrollRef}
          horizontal
          style={styles.scroller}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.row}
          accessibilityLabel={`${users.length} online`}
          onLayout={(event) => setViewportWidth(event.nativeEvent.layout.width)}
          onContentSizeChange={(width) => setContentWidth(width)}
          onScroll={onScroll}
          scrollEventThrottle={16}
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
        {canScrollLeft ? (
          <SoftPressable
            style={[
              styles.arrow,
              styles.arrowLeft,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            onPress={() => move(-1)}
            pressScale={0.92}
            accessibilityRole="button"
            accessibilityLabel="Show previous online people"
          >
            <AppIcon name="chevron-back" size={18} color={colors.text} />
          </SoftPressable>
        ) : null}
        {canScrollRight ? (
          <SoftPressable
            style={[
              styles.arrow,
              styles.arrowRight,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            onPress={() => move(1)}
            pressScale={0.92}
            accessibilityRole="button"
            accessibilityLabel="Show more online people"
          >
            <View style={styles.arrowFlip}>
              <AppIcon name="chevron-back" size={18} color={colors.text} />
            </View>
          </SoftPressable>
        ) : null}
      </View>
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
      flexGrow: 0,
      flexShrink: 0,
    },
    label: {
      fontSize: 11,
      fontWeight: '700' as const,
      letterSpacing: 0.6,
      textTransform: 'uppercase' as const,
      paddingHorizontal: 16,
      marginBottom: 6,
    },
    rail: {
      position: 'relative' as const,
    },
    scroller: {
      flexGrow: 0,
      flexShrink: 0,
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
    arrow: {
      position: 'absolute' as const,
      top: 18,
      width: 32,
      height: 32,
      borderRadius: 16,
      borderWidth: 1,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      zIndex: 2,
      elevation: 3,
    },
    arrowLeft: { left: 6 },
    arrowRight: { right: 6 },
    arrowFlip: { transform: [{ rotate: '180deg' }] },
  };
}
