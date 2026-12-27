import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { ResizeMode, Video } from 'expo-av';
import { AppIcon } from '../../ui/AppIcon';
import {
  ensureChatImageDownloaded,
  peekChatMediaLocalUri,
  subscribeChatImageProgress,
} from '../../chat/chatImageDownload';

type Props = {
  uri: string;
  style?: StyleProp<ViewStyle>;
  /** Compact tiles (gallery / feed) skip the "Video" caption. */
  compact?: boolean;
};

function formatDuration(ms: number) {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const total = Math.round(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Chat / gallery video tile: first frame as the poster, a centred play
 * badge, and a duration chip so a sent clip is obviously a video.
 */
export function ChatVideoThumb({ uri, style, compact = false }: Props) {
  const videoRef = useRef<Video>(null);
  const [localUri, setLocalUri] = useState(uri);
  const [ready, setReady] = useState(false);
  const [duration, setDuration] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setDuration(null);
    const cached = peekChatMediaLocalUri(uri);
    setLocalUri(cached ?? uri);
    if (/^(file|content|ph|assets-library|data|blob):/i.test(uri)) {
      return;
    }
    const unsub = subscribeChatImageProgress(uri, (progress) => {
      if (progress < 1) return;
      const file = peekChatMediaLocalUri(uri);
      if (!cancelled && file) setLocalUri(file);
    });
    void ensureChatImageDownloaded(uri)
      .then((file) => {
        if (!cancelled) setLocalUri(file);
      })
      .catch(() => {
        if (!cancelled) setLocalUri(uri);
      });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [uri]);

  return (
    <View style={[styles.wrap, style]}>
      <Video
        ref={videoRef}
        source={{ uri: localUri }}
        style={StyleSheet.absoluteFill}
        resizeMode={ResizeMode.COVER}
        shouldPlay={false}
        isMuted
        useNativeControls={false}
        onLoad={(status) => {
          if (!status.isLoaded) return;
          setReady(true);
          setDuration(formatDuration(status.durationMillis ?? 0));
          // Some Android decoders stay black at t=0 until a tiny seek.
          void videoRef.current?.setPositionAsync(1).catch(() => undefined);
        }}
        onError={() => setReady(true)}
      />
      {!ready ? (
        <View style={styles.loading} pointerEvents="none">
          <ActivityIndicator color="#fff" />
        </View>
      ) : null}
      <View
        style={[styles.playBadge, compact && styles.playBadgeCompact]}
        pointerEvents="none"
      >
        <AppIcon name="play" size={compact ? 16 : 26} color="#fff" />
      </View>
      {!compact ? (
        <View style={styles.caption} pointerEvents="none">
          <AppIcon name="videocam-outline" size={12} color="#fff" />
          <Text style={styles.captionText}>
            {duration ? `Video · ${duration}` : 'Video'}
          </Text>
        </View>
      ) : duration ? (
        <View style={styles.durationChip} pointerEvents="none">
          <Text style={styles.captionText}>{duration}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    backgroundColor: '#111318',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loading: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  playBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 3,
  },
  playBadgeCompact: {
    width: 32,
    height: 32,
    borderRadius: 16,
    paddingLeft: 2,
  },
  caption: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  durationChip: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  captionText: { color: '#fff', fontSize: 11, fontWeight: '700' },
});
