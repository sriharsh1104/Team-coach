import React from 'react';
import { StyleSheet, View } from 'react-native';
import { SideDrawer, SideDrawerSection } from './SideDrawer';
import { SectionIconRail } from './SectionIconRail';
import { SECTION_RAIL_WIDTH } from '../layout/sectionLayout';
import { EdgeSwipe } from './edgeSwipe';
import { useSectionLayout } from '../layout/SectionLayoutContext';
import {
  SectionChromeProvider,
  useSectionChromeOptional,
} from '../layout/SectionChromeContext';
import { navigationRef } from '../navigation/navigationRef';

type DrawerHandle = {
  open: boolean;
  sections: SideDrawerSection[];
  openWith: (nav: any) => void;
  close: () => void;
};

function RailOverlay({ sections }: { sections: SideDrawerSection[] }) {
  const chrome = useSectionChromeOptional();
  const top = chrome?.headerHeight ?? 0;
  const bottom = chrome?.tabBarHeight ?? 0;
  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.railOverlay,
        { top, bottom, width: SECTION_RAIL_WIDTH },
      ]}
    >
      <SectionIconRail sections={sections} />
    </View>
  );
}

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

  if (!rail) {
    return (
      <View style={styles.fill}>
        <EdgeSwipe
          onSwipeRight={() => {
            if (navigationRef.isReady() && navigationRef.canGoBack()) {
              navigationRef.goBack();
            }
          }}
          onSwipeLeft={() => {
            if (!navigationRef.isReady()) return;
            drawer.openWith(navigationRef);
          }}
        >
          {children}
        </EdgeSwipe>
        <SideDrawer
          open={drawer.open}
          onClose={drawer.close}
          title={title}
          subtitle={subtitle}
          sections={drawer.sections}
        />
      </View>
    );
  }

  return (
    <SectionChromeProvider rail>
      <View style={styles.fill}>
        <EdgeSwipe
          onSwipeRight={() => {
            if (navigationRef.isReady() && navigationRef.canGoBack()) {
              navigationRef.goBack();
            }
          }}
        >
          {children}
        </EdgeSwipe>
        <RailOverlay sections={drawer.sections} />
      </View>
    </SectionChromeProvider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  railOverlay: {
    position: 'absolute',
    left: 0,
    zIndex: 4,
  },
});
