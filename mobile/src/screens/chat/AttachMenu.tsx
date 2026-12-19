import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { AppIcon, AppIconName } from '../../ui/AppIcon';
import { ThemeColors } from '../../theme';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { useTheme } from '../../theme/ThemeContext';

export type AttachOption =
  | 'photo'
  | 'viewOnce'
  | 'video'
  | 'camera'
  | 'document'
  | 'record'
  | 'voiceNote'
  | 'reminder'
  | 'screenShare'
  | 'points'
  | 'poll';

interface Props {
  onPickMedia: (option: AttachOption) => void;
}

/**
 * WhatsApp-style attachment sheet: circular icon grid for media / tools only.
 * Emoji & stickers live in the separate keyboard-replacement EmojiPanel.
 */
export function AttachMenu({ onPickMedia }: Props) {
  const styles = useThemedStyles(attachMenuStyles);

  const options: Array<{
    key: AttachOption;
    label: string;
    icon: AppIconName;
    tint: string;
  }> = [
    { key: 'photo', label: 'Gallery', icon: 'images-outline', tint: '#5b8def' },
    { key: 'viewOnce', label: 'View once', icon: 'eye-off-outline', tint: '#25D366' },
    { key: 'camera', label: 'Camera', icon: 'camera-outline', tint: '#4aa3ff' },
    { key: 'video', label: 'Video', icon: 'videocam-outline', tint: '#e05c6c' },
    { key: 'document', label: 'Document', icon: 'book-outline', tint: '#7d8ca8' },
    { key: 'poll', label: 'Poll', icon: 'bar-chart-outline', tint: '#f0a202' },
    { key: 'voiceNote', label: 'Audio', icon: 'mic-outline', tint: '#e05c6c' },
    { key: 'record', label: 'Record', icon: 'stop-circle', tint: '#c0392b' },
    { key: 'screenShare', label: 'Screen', icon: 'phone-portrait-outline', tint: '#e67e22' },
    { key: 'reminder', label: 'Reminder', icon: 'alarm-outline', tint: '#e8c547' },
    { key: 'points', label: 'Points', icon: 'trophy-outline', tint: '#2ecc71' },
  ];

  return (
    <View style={styles.panel} accessibilityLabel="Attachment options">
      <View style={styles.handle} />
      <View style={staticStyles.grid}>
        {options.map((opt) => (
          <Pressable
            key={opt.key}
            style={staticStyles.gridItem}
            onPress={() => onPickMedia(opt.key)}
            accessibilityLabel={opt.label}
          >
            <View
              style={[staticStyles.gridIcon, { backgroundColor: `${opt.tint}22` }]}
            >
              <View
                style={[staticStyles.gridIconInner, { backgroundColor: opt.tint }]}
              >
                <AppIcon name={opt.icon} size={22} color="#fff" />
              </View>
            </View>
            <Text style={styles.gridLabel}>{opt.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const staticStyles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    paddingBottom: 8,
    gap: 12,
    justifyContent: 'flex-start',
  },
  gridItem: { alignItems: 'center', width: '22%', minWidth: 72 },
  gridIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  gridIconInner: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

function attachMenuStyles(c: ThemeColors) {
  return {
    panel: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: c.border,
      backgroundColor: c.surface,
      paddingTop: 8,
      paddingBottom: 14,
      borderTopLeftRadius: 16,
      borderTopRightRadius: 16,
    },
    handle: {
      alignSelf: 'center' as const,
      width: 36,
      height: 4,
      borderRadius: 2,
      backgroundColor: c.border,
      marginBottom: 12,
    },
    gridLabel: {
      color: c.text,
      fontSize: 12,
      fontWeight: '600' as const,
      textAlign: 'center' as const,
    },
  };
}
