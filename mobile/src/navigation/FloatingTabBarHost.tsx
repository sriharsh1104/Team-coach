import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { FloatingMainTabBar } from '../ui/FloatingMainTabBar';
import { GlassBackdrop } from '../ui/glass';
import { useTheme } from '../theme/ThemeContext';
import { useSectionChromeOptional } from '../layout/SectionChromeContext';
import { navigationRef, subscribeToFocusedRoute } from './navigationRef';
import {
  floatingTabActiveForRoute,
  showFloatingTabForRoute,
  useFloatingTabChatOpen,
} from './floatingTabVisibility';

type Home = 'OrgHome' | 'GuildHome';

/**
 * Docks the floating tab bar under the main stack for the Chat · Status ·
 * Games · Go Live · Call hubs only. Hides while a chat conversation is open,
 * or on any other section (Profile, Roster, Settings, …).
 */
export function FloatingTabBarHost({
  home,
  routeName,
  children,
}: {
  home: Home;
  routeName: string | null;
  children: React.ReactNode;
}) {
  const chatOpen = useFloatingTabChatOpen();
  const [leaf, setLeaf] = useState<string | null>(
    () => navigationRef.getCurrentRoute()?.name ?? routeName,
  );

  useEffect(() => {
    setLeaf(navigationRef.getCurrentRoute()?.name ?? routeName);
  }, [routeName]);

  useEffect(() => {
    return subscribeToFocusedRoute((name) => {
      setLeaf(name ?? null);
    });
  }, []);

  const hide = chatOpen || !showFloatingTabForRoute(leaf);
  const { colors } = useTheme();
  const chrome = useSectionChromeOptional();
  const tabInset = chrome?.contentInset ?? 0;

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <GlassBackdrop />
      <View style={styles.body}>{children}</View>
      {!hide ? (
        <View style={tabInset ? { paddingLeft: tabInset } : null}>
          <FloatingMainTabBar
            docked
            navigation={navigationRef as any}
            home={home}
            active={floatingTabActiveForRoute(leaf)}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { flex: 1 },
});
