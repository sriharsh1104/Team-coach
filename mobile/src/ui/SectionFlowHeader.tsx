import React, { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppIcon } from './AppIcon';
import { SoftPressable } from './SoftPressable';
import { useTheme } from '../theme/ThemeContext';
import { GlassSurface } from './glass';

type Props = {
  title: string;
  subtitle?: string;
  onBack: () => void;
  onTitlePress?: () => void;
  titleAccessibilityLabel?: string;
  leading?: ReactNode;
  /** Sits in front of the title, same row. */
  titleAdornment?: ReactNode;
  trailing?: ReactNode;
  /** False when nested inside SectionStackHeader, which already frosts the chrome. */
  frosted?: boolean;
};

/**
 * Sub-header under the shell (hamburger · org · settings): back chevron +
 * section/conversation title — same layout ChatHub uses when a thread is open.
 */
export function SectionFlowHeader({
  title,
  subtitle,
  onBack,
  onTitlePress,
  titleAccessibilityLabel,
  leading,
  titleAdornment,
  trailing,
  frosted = true,
}: Props) {
  const { colors } = useTheme();
  const chrome = [
    styles.header,
    { borderBottomColor: colors.glassBorder },
  ];

  const body = (
    <>
      <SoftPressable
        onPress={onBack}
        style={styles.backBtn}
        accessibilityRole="button"
        accessibilityLabel="Back"
        hitSlop={10}
        pressScale={0.92}
      >
        <AppIcon name="chevron-back" size={26} color={colors.icon} />
      </SoftPressable>

      {leading}

      <View style={styles.titleBlock}>
        {onTitlePress ? (
          <SoftPressable
            onPress={onTitlePress}
            accessibilityRole="button"
            accessibilityLabel={titleAccessibilityLabel ?? title}
            pressScale={0.98}
          >
            <View style={styles.titleLine}>
              {titleAdornment}
              <Text
                style={[styles.title, styles.titleFlex, { color: colors.text }]}
                numberOfLines={1}
              >
                {title}
              </Text>
            </View>
            {subtitle ? (
              <Text
                style={[styles.subtitle, { color: colors.textDim }]}
                numberOfLines={1}
              >
                {subtitle}
              </Text>
            ) : null}
          </SoftPressable>
        ) : (
          <>
            <View style={styles.titleLine}>
              {titleAdornment}
              <Text
                style={[styles.title, styles.titleFlex, { color: colors.text }]}
                numberOfLines={1}
              >
                {title}
              </Text>
            </View>
            {subtitle ? (
              <Text
                style={[styles.subtitle, { color: colors.textDim }]}
                numberOfLines={1}
              >
                {subtitle}
              </Text>
            ) : null}
          </>
        )}
      </View>

      {trailing ? (
        <View style={styles.trailing}>{trailing}</View>
      ) : null}
    </>
  );

  if (!frosted) {
    return <View style={chrome}>{body}</View>;
  }

  return (
    <GlassSurface intensity={32} style={chrome}>
      {body}
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    // Same 12px as AppShellHeader / SectionStackHeader — back sits under menu.
    paddingHorizontal: 12,
    paddingTop: 6,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 8,
    justifyContent: 'center',
  },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  titleFlex: {
    flexShrink: 1,
  },
  trailing: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    gap: 2,
  },
  title: {
    fontWeight: '700',
    fontSize: 17,
  },
  subtitle: {
    fontSize: 11,
    marginTop: 2,
  },
});
