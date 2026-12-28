import React, { createContext, useContext } from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { GlassBackdrop } from '../ui/glass';
import { useSectionChromeOptional } from '../layout/SectionChromeContext';

const InsideScreenContext = createContext(false);

/** Sacred shell with glass atmosphere — wrap any in-app screen content. */
export function Screen({
  children,
  style,
  /** Extra top inset when the screen has no stack header (e.g. OrgHome). */
  padTop = false,
  /** Bottom home-indicator inset (default on). */
  padBottom = true,
}: {
  children: React.ReactNode;
  style?: ViewStyle;
  padTop?: boolean;
  padBottom?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const chrome = useSectionChromeOptional();
  const nested = useContext(InsideScreenContext);
  const padLeft = !nested && chrome?.rail ? chrome.contentInset : 0;
  return (
    <InsideScreenContext.Provider value={true}>
      <View
        style={[
          styles.root,
          { backgroundColor: colors.bg },
          padTop ? { paddingTop: insets.top } : null,
          padBottom ? { paddingBottom: insets.bottom } : null,
          padLeft ? { paddingLeft: padLeft } : null,
          style,
        ]}
      >
        <GlassBackdrop variant="subtle" />
        <View style={styles.content}>{children}</View>
      </View>
    </InsideScreenContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { flex: 1 },
});
