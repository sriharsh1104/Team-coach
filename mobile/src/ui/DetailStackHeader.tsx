import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { NativeStackHeaderProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from './AppIcon';
import { SoftPressable } from './SoftPressable';
import { GlassSurface } from './glass';
import { useTheme } from '../theme/ThemeContext';
import { useReportSectionHeaderHeight } from '../layout/SectionChromeContext';

function headerTitle(options: NativeStackHeaderProps['options'], routeName: string) {
  if (typeof options.headerTitle === 'string') return options.headerTitle;
  if (typeof options.title === 'string') return options.title;
  return routeName;
}

/**
 * JS header for nested drill-downs so Icon Rail can measure it and keep
 * the org / screen title full-width above the rail.
 */
export function DetailStackHeader({
  navigation,
  options,
  route,
}: NativeStackHeaderProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const [height, setHeight] = useState(0);
  useReportSectionHeaderHeight(height);
  const title = headerTitle(options, route.name);
  const canGoBack = navigation.canGoBack();

  return (
    <View onLayout={(event) => setHeight(event.nativeEvent.layout.height)}>
      <GlassSurface
        intensity={32}
        style={[
          styles.root,
          {
            paddingTop: insets.top,
            borderBottomColor: colors.glassBorder,
          },
        ]}
      >
        <View style={styles.row}>
          {canGoBack ? (
            <SoftPressable
              onPress={() => navigation.goBack()}
              style={styles.backBtn}
              accessibilityRole="button"
              accessibilityLabel="Back"
              hitSlop={10}
              pressScale={0.92}
            >
              <AppIcon name="chevron-back" size={26} color={colors.icon} />
            </SoftPressable>
          ) : (
            <View style={styles.backBtn} />
          )}
          <Text
            style={[styles.title, { color: colors.text }]}
            numberOfLines={1}
          >
            {title}
          </Text>
        </View>
      </GlassSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    gap: 4,
  },
  backBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: 17,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
});
