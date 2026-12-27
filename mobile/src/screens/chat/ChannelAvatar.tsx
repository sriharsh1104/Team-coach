import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { resolveMediaUrl } from '../../api/client';
import { ThemeColors } from '../../theme';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { AppIcon } from '../../ui/AppIcon';
import { SoftPressable } from '../../ui/SoftPressable';

type Props = {
  uri: string | null | undefined;
  size?: number;
  fallback?: string;
  /** When true, tap opens a circular photo preview. */
  previewable?: boolean;
  /** Live presence — small green pip on the bottom-right (DM / member rows). */
  online?: boolean;
  /** When set, the preview shows an edit control that can replace the photo. */
  onEditPress?: () => void;
  editAccessibilityLabel?: string;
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
  onEditPress,
  editAccessibilityLabel = 'Edit photo',
}: Props) {
  const [open, setOpen] = useState(false);
  const styles = useThemedStyles(avatarStyles);
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const previewSize = Math.round(
    Math.min(windowWidth, windowHeight) * 0.72,
  );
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

  if ((!previewable && !onEditPress) || (!resolved && !onEditPress)) {
    return body;
  }

  return (
    <>
      <SoftPressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={resolved ? 'View photo' : editAccessibilityLabel}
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
        <Pressable
          style={staticStyles.backdrop}
          onPress={() => setOpen(false)}
          accessibilityLabel="Close photo"
        >
          <Pressable
            style={staticStyles.closeBtn}
            onPress={() => setOpen(false)}
            accessibilityLabel="Close"
            hitSlop={12}
          >
            <Text style={staticStyles.closeIcon}>✕</Text>
          </Pressable>
          {onEditPress ? (
            <Pressable
              style={staticStyles.editBtn}
              onPress={() => {
                setOpen(false);
                // Android drops the next activity if it launches while this
                // Modal window is still dismissing.
                setTimeout(() => onEditPress(), 350);
              }}
              accessibilityRole="button"
              accessibilityLabel={editAccessibilityLabel}
              hitSlop={8}
            >
              <AppIcon name="pencil-outline" size={20} color="#fff" />
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => undefined}
            accessibilityRole="image"
            accessibilityLabel="Profile photo"
          >
            <View
              style={[
                staticStyles.previewCircle,
                {
                  width: previewSize,
                  height: previewSize,
                  borderRadius: previewSize / 2,
                },
              ]}
            >
              {resolved ? (
                <Image
                  source={{ uri: resolved, cacheKey }}
                  style={staticStyles.previewImg}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  recyclingKey={cacheKey}
                />
              ) : (
                <Text style={[styles.fallback, { fontSize: previewSize * 0.32 }]}>
                  {fallback}
                </Text>
              )}
            </View>
          </Pressable>
        </Pressable>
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
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  editBtn: {
    position: 'absolute',
    top: 48,
    right: 76,
    zIndex: 1,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeIcon: { color: '#fff', fontSize: 18, fontWeight: '700' },
  previewCircle: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(201,204,209,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  previewImg: { width: '100%', height: '100%' },
});

/** Theme-dependent — rebuilt live by useThemedStyles() on every theme change. */
function avatarStyles(c: ThemeColors) {
  return {
    fallback: { color: c.chrome, fontWeight: '700' as const },
  };
}
