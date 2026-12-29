import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { NavigationContext } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SECTION_RAIL_WIDTH } from './sectionLayout';

type SectionChromeContextValue = {
  rail: boolean;
  headerHeight: number;
  setHeaderHeight: (height: number) => void;
  /** Docked tab bar height so the rail can stop above it. */
  tabBarHeight: number;
  setTabBarHeight: (height: number) => void;
  /** Left inset so screen content sits beside the overlay rail. */
  contentInset: number;
};

const SectionChromeContext = createContext<SectionChromeContextValue | null>(
  null,
);

/**
 * Signed-in Icon Rail chrome: full-width headers, overlay rail underneath.
 * Absent on auth / setup stacks so those screens stay full-bleed.
 */
export function SectionChromeProvider({
  rail,
  children,
}: {
  rail: boolean;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const [headerHeight, setHeaderHeightState] = useState(
    () => insets.top + 58,
  );
  const [tabBarHeight, setTabBarHeightState] = useState(0);

  const setHeaderHeight = useCallback((height: number) => {
    if (height <= 0) return;
    setHeaderHeightState((prev) => (prev === height ? prev : height));
  }, []);

  const setTabBarHeight = useCallback((height: number) => {
    if (height < 0) return;
    setTabBarHeightState((prev) => (prev === height ? prev : height));
  }, []);

  const value = useMemo(
    () => ({
      rail,
      headerHeight,
      setHeaderHeight,
      tabBarHeight,
      setTabBarHeight,
      contentInset: rail ? SECTION_RAIL_WIDTH : 0,
    }),
    [rail, headerHeight, setHeaderHeight, tabBarHeight, setTabBarHeight],
  );

  return (
    <SectionChromeContext.Provider value={value}>
      {children}
    </SectionChromeContext.Provider>
  );
}

export function useSectionChromeOptional() {
  return useContext(SectionChromeContext);
}

/** Focus flag that stays true when the header is rendered outside a navigator (tests). */
function useHeaderFocused() {
  const navigation = useContext(NavigationContext);
  const [focused, setFocused] = useState(() =>
    navigation ? navigation.isFocused() : true,
  );

  useEffect(() => {
    if (!navigation) {
      setFocused(true);
      return;
    }
    setFocused(navigation.isFocused());
    const unsubFocus = navigation.addListener('focus', () => setFocused(true));
    const unsubBlur = navigation.addListener('blur', () => setFocused(false));
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [navigation]);

  return focused;
}

/**
 * Keep the overlay rail tucked under the focused screen header.
 * Re-applies on focus so a pop back to Home restores the taller/shorter bar.
 */
export function useReportSectionHeaderHeight(height: number) {
  const chrome = useSectionChromeOptional();
  const focused = useHeaderFocused();

  useEffect(() => {
    if (!chrome?.rail || !focused || height <= 0) return;
    chrome.setHeaderHeight(height);
  }, [chrome, focused, height]);
}
