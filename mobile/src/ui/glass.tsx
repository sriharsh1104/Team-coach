import React from 'react';
import {
  Platform,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { BrandWatermark } from '../brand/BrandWatermark';
import { useTheme } from '../theme/ThemeContext';

type GlassTone = 'chrome' | 'strong';

/**
 * Shared frosted panel. Blur sits behind a theme fill so Android fallback
 * and Jest still read as the same material when native blur is unavailable.
 */
export function GlassSurface({
  children,
  style,
  tone = 'chrome',
  intensity = 36,
  pointerEvents,
}: {
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  tone?: GlassTone;
  intensity?: number;
  pointerEvents?: 'auto' | 'none' | 'box-none' | 'box-only';
}) {
  const { colors } = useTheme();
  const fill = tone === 'strong' ? colors.glassFillStrong : colors.glassFill;
  return (
    <View pointerEvents={pointerEvents} style={[styles.clip, style]}>
      <BlurView
        pointerEvents="none"
        intensity={intensity}
        tint={colors.blurTint}
        experimentalBlurMethod={
          Platform.OS === 'android' ? 'dimezisBlurView' : undefined
        }
        style={StyleSheet.absoluteFill}
      />
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: fill }]}
      />
      {children}
    </View>
  );
}

/** Window-level atmosphere: orbs + Sacred mark. One recipe everywhere. */
export function GlassBackdrop({
  variant = 'subtle',
}: {
  variant?: 'subtle' | 'auth';
}) {
  const { colors } = useTheme();
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View
        style={[
          styles.orb,
          styles.orbA,
          { backgroundColor: colors.glassOrbA },
        ]}
      />
      <View
        style={[
          styles.orb,
          styles.orbB,
          { backgroundColor: colors.glassOrbB },
        ]}
      />
      <BrandWatermark variant={variant} />
    </View>
  );
}

/** Full-screen themed canvas used by Screen, auth, and modal pages. */
export function GlassCanvas({
  children,
  variant = 'subtle',
  style,
}: {
  children: React.ReactNode;
  variant?: 'subtle' | 'auth';
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.canvas, { backgroundColor: colors.bg }, style]}>
      <GlassBackdrop variant={variant} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
  },
  canvas: { flex: 1 },
  orb: {
    position: 'absolute',
    borderRadius: 999,
  },
  orbA: {
    width: 280,
    height: 280,
    top: -80,
    right: -70,
  },
  orbB: {
    width: 240,
    height: 240,
    bottom: 40,
    left: -80,
  },
});
