import React from 'react';
import { StyleSheet, View } from 'react-native';
import { SideDrawer, SideDrawerSection } from './SideDrawer';
import { SectionIconRail } from './SectionIconRail';
import { EdgeSwipe } from './edgeSwipe';
import { useSectionLayout } from '../layout/SectionLayoutContext';
import { navigationRef } from '../navigation/navigationRef';

type DrawerHandle = {
  open: boolean;
  sections: SideDrawerSection[];
  openWith: (nav: any) => void;
  close: () => void;
};

/**
 * Signed-in chrome: Icon Rail by default, Classic Sidebar when that
 * preference is chosen. Left-edge swipe still goes back.
 */
export function SectionNavShell({
  drawer,
  title,
  subtitle,
  children,
}: {
  drawer: DrawerHandle;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const { layout } = useSectionLayout();
  const rail = layout === 'rail';

  return (
    <View style={styles.row}>
      {rail ? <SectionIconRail sections={drawer.sections} /> : null}
      <View style={styles.body}>
        <EdgeSwipe
          onSwipeRight={() => {
            if (navigationRef.isReady() && navigationRef.canGoBack()) {
              navigationRef.goBack();
            }
          }}
          onSwipeLeft={
            rail
              ? undefined
              : () => {
                  if (!navigationRef.isReady()) return;
                  drawer.openWith(navigationRef);
                }
          }
        >
          {children}
        </EdgeSwipe>
      </View>
      {rail ? null : (
        <SideDrawer
          open={drawer.open}
          onClose={drawer.close}
          title={title}
          subtitle={subtitle}
          sections={drawer.sections}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row' },
  body: { flex: 1, minWidth: 0 },
});
