import React, { useState } from 'react';
import { Modal, Pressable, StatusBar, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../../ui/AppIcon';
import { ThemeColors } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';

type Props = {
  children: React.ReactNode;
};

/**
 * Drop-in "Full Screen" toggle for a game board — same pattern as the
 * screen-share / camera stage in VoiceChannelScreen.tsx. Renders the board
 * exactly once, either inline (with a small expand button under it) or
 * inside a fullscreen Modal (with an exit button) — never both at once, so
 * a board with its own gesture/animation state is never mounted twice.
 */
export function FullscreenBoardWrapper({ children }: Props) {
  const [fullscreen, setFullscreen] = useState(false);
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(wrapperStyles);

  if (fullscreen) {
    return (
      <Modal
        visible
        animationType="fade"
        supportedOrientations={['portrait', 'landscape']}
        onRequestClose={() => setFullscreen(false)}
      >
        <StatusBar hidden />
        <View style={[styles.fullRoot, { paddingTop: insets.top }]}>
          <View style={styles.fullBody}>{children}</View>
          <Pressable
            style={[styles.exitBtn, { paddingBottom: Math.max(insets.bottom, 12) }]}
            onPress={() => setFullscreen(false)}
            accessibilityRole="button"
            accessibilityLabel="Exit full screen"
          >
            <AppIcon name="contract" size={18} color="#fff" />
            <Text style={styles.exitText}>Exit Full Screen</Text>
          </Pressable>
        </View>
      </Modal>
    );
  }

  return (
    <View>
      {children}
      <Pressable
        style={styles.expandBtn}
        onPress={() => setFullscreen(true)}
        accessibilityRole="button"
        accessibilityLabel="Open full screen"
      >
        <AppIcon name="expand" size={14} color={colors.link} />
        <Text style={styles.expandText}>Full Screen</Text>
      </Pressable>
    </View>
  );
}

function wrapperStyles(c: ThemeColors) {
  return {
    expandBtn: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      alignSelf: 'center' as const,
      gap: 6,
      marginTop: 8,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
    },
    expandText: { color: c.link, fontSize: 12, fontWeight: '700' as const },
    fullRoot: { flex: 1, backgroundColor: '#000' },
    fullBody: { flex: 1, justifyContent: 'center' as const },
    exitBtn: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      gap: 8,
      paddingVertical: 12,
    },
    exitText: { color: '#fff', fontWeight: '700' as const, fontSize: 14 },
  };
}
