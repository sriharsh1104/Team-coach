import React, { useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { resolveMediaUrl } from '../../api/client';
import { ThemeColors } from '../../theme';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { SoftPressable } from '../../ui/SoftPressable';

type Props = {
  uri: string | null | undefined;
  size?: number;
  fallback?: string;
  /** When true, tap opens a full-screen preview (group banner / photo). */
  previewable?: boolean;
  /** Live presence — small green pip on the bottom-right (DM / member rows). */
  online?: boolean;
};

/**
 * Signed avatar URLs rotate `?token=` / `?sig=` on every inbox/profile fetch.
 * Strip the query so expo-image keeps the same disk entry across remints.
 */
export function avatarCacheKey(uri: string | null | undefined): string | undefined {
  if (!uri) return undefined;
  const bare = uri.split('?')[0]?.trim();
  return bare || undefined;
}

/** Circular channel / group avatar with optional full-screen preview. */
export function ChannelAvatar({
  uri,
  size = 36,
  fallback = '◈',
  previewable = true,
  online = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const styles = useThemedStyles(avatarStyles);
  const resolved = resolveMediaUrl(uri);
  const cacheKey = useMemo(
    () => avatarCacheKey(uri) ?? avatarCacheKey(resolved),
    [uri, resolved],
  );
  const radius = size / 2;
  const dot = Math.max(8, Math.round(size * 0.28));

  const body = (
    <View style={{ width: size, height: size }}>
      <View
        style={[
          staticStyles.circle,
          {
            width: size,
            height: size,
            borderRadius: radius,
          },
        ]}
      >
        {/* Initials show through immediately and stay underneath until the
            image finishes loading, so a slow network never shows a blank
            circle — the photo just crossfades in over them. */}
        <Text style={[styles.fallback, { fontSize: size * 0.38 }]}>
          {fallback}
        </Text>
        {resolved ? (
          <Image
            source={{ uri: resolved, cacheKey }}
            style={[staticStyles.img, staticStyles.imgOverlay]}
            contentFit="cover"
            cachePolicy="memory-disk"
            recyclingKey={cacheKey}
            // Cached hits should not flash a fade every list recycle.
            transition={0}
          />
        ) : null}
      </View>
      {online ? (
        <View
          style={[
            staticStyles.onlineDot,
            {
              width: dot,
              height: dot,
              borderRadius: dot / 2,
              right: -1,
              bottom: -1,
            },
          ]}
          accessibilityLabel="Online"
        />
      ) : null}
    </View>
  );

  if (!previewable || !resolved) {
    return body;
  }

  return (
    <>
      <SoftPressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel="View group photo"
        hitSlop={6}
        pressScale={0.94}
      >
        {body}
      </SoftPressable>
      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <View style={staticStyles.backdrop}>
          <Pressable
            style={staticStyles.closeBtn}
            onPress={() => setOpen(false)}
            accessibilityLabel="Close"
            hitSlop={12}
          >
            <Text style={staticStyles.closeIcon}>✕</Text>
          </Pressable>
          <Image
            source={{ uri: resolved, cacheKey }}
            style={staticStyles.full}
            contentFit="contain"
            cachePolicy="memory-disk"
            recyclingKey={cacheKey}
          />
        </View>
      </Modal>
    </>
  );
}

/** Layout-only — identical across every theme, safe as a static StyleSheet. */
const staticStyles = StyleSheet.create({
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: 'rgba(201,204,209,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  img: { width: '100%', height: '100%' },
  imgOverlay: { position: 'absolute', top: 0, left: 0 },
  onlineDot: {
    position: 'absolute',
    backgroundColor: '#22c55e',
    borderWidth: 2,
    borderColor: '#0a0a0c',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtn: {
    position: 'absolute',
    top: 48,
    right: 20,
    zIndex: 1,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeIcon: { color: '#fff', fontSize: 18, fontWeight: '700' },
  full: { width: '100%', height: '80%' },
});

/** Theme-dependent — rebuilt live by useThemedStyles() on every theme change. */
function avatarStyles(c: ThemeColors) {
  return {
    fallback: { color: c.chrome, fontWeight: '700' as const },
  };
}
