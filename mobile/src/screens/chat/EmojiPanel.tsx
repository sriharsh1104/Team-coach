import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { AppIcon } from '../../ui/AppIcon';
import { StickerPicker } from './StickerPicker';
import { GifPicker } from './GifPicker';
import { CustomSticker } from './stickerStorage';
import { GifResult } from '../../api/types';
import { ThemeColors } from '../../theme';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { useTheme } from '../../theme/ThemeContext';

const EMOJIS = [
  '😀', '😂', '😍', '🔥', '👏', '💪', '🎯', '🏆',
  '😎', '🤝', '✅', '❌', '⚡', '🎮', '💬', '❤️',
  '👍', '👎', '🙌', '😅', '🥲', '🫡', '💀', '👀',
  '🥳', '😤', '🥺', '💯', '⭐', '🚀', '😭', '🤔',
  '😴', '🤯', '😈', '👻', '🤖', '💥', '✨', '🙏',
  '🫶', '😜', '😇', '🤢', '🥶', '🫠', '🫂', '🎉',
  '😢', '😡', '🤩', '😏', '🙈', '🍕', '☕', '🎵',
];

type Tab = 'emoji' | 'stickers' | 'gifs';

type Props = {
  onPickEmoji: (emoji: string) => void;
  onPickStickerEmoji: (emoji: string) => void;
  onPickCustomSticker: (sticker: CustomSticker) => void;
  onPickGif: (gif: GifResult) => void;
  onBackspace?: () => void;
};

/**
 * Keyboard-replacement panel (WhatsApp pattern): tabs for Emoji / Stickers /
 * GIFs, search, grid, backspace — not nested inside the attach sheet.
 */
export function EmojiPanel({
  onPickEmoji,
  onPickStickerEmoji,
  onPickCustomSticker,
  onPickGif,
  onBackspace,
}: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(panelStyles);
  const [tab, setTab] = useState<Tab>('emoji');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) return EMOJIS;
    // Emoji search is lightweight — keep matches that include the typed char
    // or show all when the query is empty.
    return EMOJIS.filter((e) => e.includes(q));
  }, [query]);

  return (
    <View style={styles.panel} accessibilityLabel="Emoji panel">
      <View style={styles.tabs}>
        <Pressable
          style={styles.searchWrap}
          accessibilityLabel={tab === 'gifs' ? 'Search GIFs' : 'Search emoji'}
        >
          <AppIcon name="search" size={16} color={colors.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={tab === 'gifs' ? 'Search GIFs' : 'Search'}
            placeholderTextColor={colors.textDim}
            style={styles.searchInput}
            autoCorrect={false}
          />
        </Pressable>
        <Pressable
          onPress={() => setTab('emoji')}
          style={[styles.tab, tab === 'emoji' && styles.tabOn]}
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === 'emoji' }}
          accessibilityLabel="Emoji"
        >
          <AppIcon
            name="happy-outline"
            size={20}
            color={tab === 'emoji' ? colors.link : colors.textMuted}
          />
        </Pressable>
        <Pressable
          onPress={() => setTab('stickers')}
          style={[styles.tab, tab === 'stickers' && styles.tabOn]}
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === 'stickers' }}
          accessibilityLabel="Stickers"
        >
          <AppIcon
            name="sparkles-outline"
            size={20}
            color={tab === 'stickers' ? colors.link : colors.textMuted}
          />
        </Pressable>
        <Pressable
          onPress={() => setTab('gifs')}
          style={[styles.tab, tab === 'gifs' && styles.tabOn]}
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === 'gifs' }}
          accessibilityLabel="GIFs"
        >
          <AppIcon
            name="images-outline"
            size={20}
            color={tab === 'gifs' ? colors.link : colors.textMuted}
          />
        </Pressable>
        {onBackspace ? (
          <Pressable
            onPress={onBackspace}
            hitSlop={8}
            accessibilityLabel="Delete"
            style={styles.backspace}
          >
            <Text style={styles.backspaceGlyph}>⌫</Text>
          </Pressable>
        ) : null}
      </View>

      {tab === 'emoji' ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.grid}
        >
          <Text style={styles.section}>Smileys & people</Text>
          <View style={styles.emojiGrid}>
            {filtered.map((emoji) => (
              <Pressable
                key={emoji}
                onPress={() => onPickEmoji(emoji)}
                style={styles.emojiBtn}
                accessibilityLabel={`Emoji ${emoji}`}
              >
                <Text style={styles.emoji}>{emoji}</Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      ) : tab === 'stickers' ? (
        <StickerPicker
          onPickBuiltin={onPickStickerEmoji}
          onPickCustom={onPickCustomSticker}
        />
      ) : (
        <GifPicker query={query} onPick={onPickGif} />
      )}
    </View>
  );
}

function panelStyles(c: ThemeColors) {
  return {
    panel: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: c.border,
      backgroundColor: c.surface,
      maxHeight: 280,
      minHeight: 220,
    },
    tabs: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.border,
    },
    searchWrap: {
      flex: 1,
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 6,
      backgroundColor: c.surface,
      borderRadius: 16,
      paddingHorizontal: 10,
      minHeight: 34,
    },
    searchInput: {
      flex: 1,
      color: c.text,
      fontSize: 14,
      paddingVertical: 4,
    },
    tab: {
      width: 36,
      height: 36,
      borderRadius: 10,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
    },
    tabOn: {
      backgroundColor: 'rgba(168,176,255,0.14)',
    },
    backspace: {
      width: 36,
      height: 36,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
    },
    backspaceGlyph: {
      color: c.textMuted,
      fontSize: 18,
      fontWeight: '600' as const,
    },
    grid: { paddingHorizontal: 10, paddingBottom: 12 },
    section: {
      color: c.textMuted,
      fontSize: 12,
      fontWeight: '700' as const,
      marginTop: 8,
      marginBottom: 6,
      marginLeft: 4,
    },
    emojiGrid: {
      flexDirection: 'row' as const,
      flexWrap: 'wrap' as const,
    },
    emojiBtn: {
      width: '12.5%' as const,
      aspectRatio: 1,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
    },
    emoji: { fontSize: 26 },
  };
}
