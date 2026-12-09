import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text } from 'react-native';
import { Image } from 'expo-image';
import * as chatApi from '../../api/chat';
import { apiErrorMessage } from '../../api/apiErrorMessage';
import { GifResult } from '../../api/types';
import { ThemeColors } from '../../theme';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { useTheme } from '../../theme/ThemeContext';

type Props = {
  /** Shared with the panel's search box — blank shows trending. */
  query: string;
  onPick: (gif: GifResult) => void;
};

const NUM_COLUMNS = 3;
const SEARCH_DEBOUNCE_MS = 350;

/** Famous/trending GIFs (Giphy, proxied by the backend) — tap to send. */
export function GifPicker({ query, onPick }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(gifPickerStyles);
  const [gifs, setGifs] = useState<GifResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    const id = ++requestId.current;
    const trimmed = query.trim();
    setLoading(true);
    const timer = setTimeout(
      () => {
        const fetcher = trimmed ? chatApi.searchGifs(trimmed) : chatApi.getTrendingGifs();
        fetcher
          .then((result) => {
            if (requestId.current !== id) return;
            setGifs(result);
            setError(null);
          })
          .catch((err: unknown) => {
            if (requestId.current !== id) return;
            setGifs([]);
            setError(apiErrorMessage(err, 'Could not load GIFs'));
          })
          .finally(() => {
            if (requestId.current === id) setLoading(false);
          });
      },
      trimmed ? SEARCH_DEBOUNCE_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [query]);

  if (loading && gifs.length === 0 && !error) {
    return <ActivityIndicator color={colors.chrome} style={staticStyles.spinner} />;
  }
  if (error) {
    return <Text style={styles.empty}>{error}</Text>;
  }
  if (gifs.length === 0) {
    return (
      <Text style={styles.empty}>
        {query.trim() ? 'No GIFs found. Try another search.' : 'No trending GIFs right now.'}
      </Text>
    );
  }

  return (
    <FlatList
      data={gifs}
      keyExtractor={(g) => g.id}
      numColumns={NUM_COLUMNS}
      contentContainerStyle={staticStyles.content}
      columnWrapperStyle={staticStyles.row}
      keyboardShouldPersistTaps="handled"
      renderItem={({ item }) => (
        <Pressable
          onPress={() => onPick(item)}
          style={styles.cell}
          accessibilityLabel="GIF"
        >
          <Image source={{ uri: item.previewUrl }} style={staticStyles.thumb} contentFit="cover" />
        </Pressable>
      )}
    />
  );
}

/** Layout-only — identical across every theme, safe as a static StyleSheet. */
const staticStyles = StyleSheet.create({
  spinner: { marginVertical: 24 },
  content: { paddingHorizontal: 10, paddingBottom: 8 },
  row: { gap: 6 },
  thumb: { width: '100%', height: '100%' },
});

/** Theme-dependent — rebuilt live by useThemedStyles() on every theme change. */
function gifPickerStyles(c: ThemeColors) {
  return {
    cell: {
      flex: 1 / NUM_COLUMNS,
      aspectRatio: 1,
      marginBottom: 6,
      borderRadius: 10,
      overflow: 'hidden' as const,
      backgroundColor: c.surface,
    },
    empty: {
      color: c.textDim,
      fontSize: 12,
      lineHeight: 18,
      textAlign: 'center' as const,
      marginTop: 24,
      marginHorizontal: 16,
    },
  };
}
