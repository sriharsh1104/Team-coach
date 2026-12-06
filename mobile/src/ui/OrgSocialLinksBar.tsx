import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { OrgSocialHandles } from '../api/types';
import { ThemeColors } from '../theme';
import { useTheme } from '../theme/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import { AppIcon, AppIconName } from './AppIcon';
import { SoftPressable } from './SoftPressable';

type Chip = {
  key: string;
  label: string;
  icon: AppIconName;
};

const CHIP_DEFS: Array<{
  field: keyof OrgSocialHandles;
  label: string;
  icon: AppIconName;
}> = [
  { field: 'contactEmail', label: 'Email', icon: 'mail-outline' },
  { field: 'instagramUrl', label: 'Instagram', icon: 'image-outline' },
  { field: 'discordUrl', label: 'Discord', icon: 'chatbubble-outline' },
  { field: 'youtubeUrl', label: 'YouTube', icon: 'play' },
  { field: 'kickUrl', label: 'Kick', icon: 'videocam-outline' },
  { field: 'telegramUrl', label: 'Telegram', icon: 'send' },
];

function filledChips(handles: OrgSocialHandles | null | undefined): Chip[] {
  if (!handles) return [];
  return CHIP_DEFS.filter((d) => !!(handles[d.field] ?? '').trim()).map(
    (d) => ({ key: d.field, label: d.label, icon: d.icon }),
  );
}

type Props = {
  handles: OrgSocialHandles | null | undefined;
  onPress: () => void;
};

/**
 * Compact org-home strip — opens the full Org Links screen.
 * Hidden when the org has no public handles yet.
 */
export function OrgSocialLinksBar({ handles, onPress }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const chips = useMemo(() => filledChips(handles), [handles]);

  if (chips.length === 0) return null;

  return (
    <SoftPressable
      style={styles.bar}
      onPress={onPress}
      pressScale={0.99}
      accessibilityRole="button"
      accessibilityLabel="Org Links"
    >
      <Text style={styles.title}>Org Links</Text>
      <View style={styles.chips}>
        {chips.map((chip) => (
          <View
            key={chip.key}
            style={styles.chip}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <AppIcon name={chip.icon} size={14} color={colors.link} />
            <Text style={styles.chipLabel} numberOfLines={1}>
              {chip.label}
            </Text>
          </View>
        ))}
      </View>
      <Text style={styles.chevron}>›</Text>
    </SoftPressable>
  );
}

function makeStyles(c: ThemeColors) {
  return {
    bar: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 10,
      marginHorizontal: 12,
      marginBottom: 8,
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    title: {
      color: c.textMuted,
      fontSize: 11,
      fontWeight: '700' as const,
      letterSpacing: 0.4,
      textTransform: 'uppercase' as const,
    },
    chips: {
      flex: 1,
      flexDirection: 'row' as const,
      flexWrap: 'wrap' as const,
      gap: 6,
      minWidth: 0,
    },
    chip: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 8,
      backgroundColor: c.bg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.border,
      maxWidth: '48%' as unknown as number,
    },
    chipLabel: {
      color: c.text,
      fontSize: 12,
      fontWeight: '600' as const,
      maxWidth: 72,
    },
    chevron: {
      color: c.textDim,
      fontSize: 20,
      fontWeight: '300' as const,
      lineHeight: 22,
    },
  };
}
