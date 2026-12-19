import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from './AppIcon';
import { ThemeId } from '../theme';
import { useTheme } from '../theme/ThemeContext';
import { SoftPressable } from './SoftPressable';
import { GlassSurface } from './glass';

const WINDOW = Dimensions.get('window');
const DRAWER_WIDTH = Math.min(300, WINDOW.width * 0.82);
const DRAWER_MS = 180;
/** Babel often inlines NODE_ENV away from 'test' under Jest — detect jest itself. */
const SKIP_MOTION =
  typeof jest !== 'undefined' || process.env.NODE_ENV === 'test';

export type SideDrawerItem = {
  key: string;
  label: string;
  onPress: () => void;
  danger?: boolean;
  /** Currently open section — gold rail, tint, and label. */
  active?: boolean;
  /** Optional icon name from AppIcon to show before the label. */
  icon?: import('./AppIcon').AppIconName;
  /** Unread count shown as a pill at the end of the row. 0/undefined hides it. */
  badge?: number;
};

/**
 * Selected-row gold. Black keeps a dark gold wash; white and lavender
 * use a champagne fill with a deeper border so the row still reads as gold.
 */
const ACTIVE_GOLD: Record<
  ThemeId,
  { border: string; fill: string; rail: string; text: string }
> = {
  black: {
    border: '#e8c547',
    fill: 'rgba(232, 197, 71, 0.2)',
    rail: '#e8c547',
    text: '#f8e7a2',
  },
  white: {
    border: '#c8960a',
    fill: 'rgba(232, 197, 71, 0.42)',
    rail: '#c8960a',
    text: '#6a4e00',
  },
  lavender: {
    border: '#c8960a',
    fill: 'rgba(232, 197, 71, 0.5)',
    rail: '#c8960a',
    text: '#5c4300',
  },
};

export type SideDrawerSection = {
  key: string;
  label?: string;
  split?: boolean;
  /** When true, items stay hidden until the section header is tapped. */
  collapsedByDefault?: boolean;
  items: SideDrawerItem[];
};

/** Left slide-over menu — hamburger opens, backdrop or X closes. */
export function SideDrawer({
  open,
  onClose,
  title,
  subtitle,
  items,
  sections,
  footerItems = [],
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  items?: SideDrawerItem[];
  sections?: SideDrawerSection[];
  footerItems?: SideDrawerItem[];
}) {
  const { colors: theme, themeId } = useTheme();
  const gold = ACTIVE_GOLD[themeId];
  const insets = useSafeAreaInsets();
  const slide = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
  const backdrop = useRef(new Animated.Value(0)).current;
  // Closing locally first (before parent flips `open`) keeps the Modal
  // mounted for the slide-out — otherwise visible=false kills the animation
  // and the next screen pops in with a hard cut.
  const closingRef = useRef(false);
  const topPad = Math.max(insets.top, 12) + 8;
  const bottomPad = Math.max(insets.bottom, 12) + 16;

  useEffect(() => {
    if (closingRef.current) return;
    if (SKIP_MOTION) {
      slide.setValue(open ? 0 : -DRAWER_WIDTH);
      backdrop.setValue(open ? 1 : 0);
      return;
    }
    Animated.parallel([
      Animated.timing(slide, {
        toValue: open ? 0 : -DRAWER_WIDTH,
        duration: DRAWER_MS,
        easing: open ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(backdrop, {
        toValue: open ? 1 : 0,
        duration: DRAWER_MS,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start();
  }, [open, slide, backdrop]);

  function animateClosed(after?: () => void) {
    if (SKIP_MOTION) {
      onClose();
      after?.();
      return;
    }
    if (closingRef.current) return;
    closingRef.current = true;
    Animated.parallel([
      Animated.timing(slide, {
        toValue: -DRAWER_WIDTH,
        duration: DRAWER_MS,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(backdrop, {
        toValue: 0,
        duration: DRAWER_MS,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      closingRef.current = false;
      if (!finished) return;
      onClose();
      // Let the Modal unmount one frame before the stack reset so the two
      // transitions don't fight and cause a visible jolt.
      requestAnimationFrame(() => after?.());
    });
  }

  const resolvedSections: SideDrawerSection[] =
    sections && sections.length > 0
      ? sections.filter((s) => s.items.length > 0)
      : items && items.length > 0
        ? [{ key: 'main', items }]
        : [];

  const sectionSignature = useMemo(
    () =>
      resolvedSections
        .map(
          (s) =>
            `${s.key}:${s.collapsedByDefault ? 1 : 0}:${s.items
              .map((i) => `${i.key}${i.active ? '*' : ''}`)
              .join(',')}`,
        )
        .join('|'),
    [resolvedSections],
  );

  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  // Sync expand state when the drawer opens or active section changes —
  // collapsed-by-default sections stay shut unless they hold the active
  // item, EVERY time the drawer opens — a section visited earlier in the
  // session (which forces it open while active) must not stay stuck open
  // once it's no longer where the user is.
  useEffect(() => {
    if (!open) return;
    setExpanded((prev) => {
      const next: Record<string, boolean> = { ...prev };
      for (const section of resolvedSections) {
        const hasActive = section.items.some((item) => item.active);
        if (hasActive) {
          next[section.key] = true;
        } else if (section.collapsedByDefault) {
          next[section.key] = false;
        } else if (next[section.key] === undefined) {
          next[section.key] = true;
        }
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- signature tracks section/active changes
  }, [open, sectionSignature]);

  const toggleSection = (key: string) => {
    setExpanded((prev) => ({
      ...prev,
      [key]: !(prev[key] ?? true),
    }));
  };

  // Plain Pressable — SoftPressable's nested Animated.View steals the
  // vertical pan on Android, so Account items at the bottom never scrolled.
  const renderItem = (item: SideDrawerItem) => (
    <Pressable
      key={item.key}
      accessibilityRole="button"
      accessibilityState={{ selected: !!item.active }}
      style={({ pressed }) => [
        styles.item,
        { backgroundColor: theme.surface, borderColor: theme.border },
        item.danger && styles.itemDanger,
        item.active && {
          backgroundColor: gold.fill,
          borderColor: gold.border,
          borderWidth: 1.5,
        },
        pressed && styles.itemPressed,
      ]}
      onPress={() => animateClosed(() => item.onPress())}
    >
      {item.active ? (
        <View
          pointerEvents="none"
          style={[styles.activeRail, { backgroundColor: gold.rail }]}
        />
      ) : null}
      {item.icon ? (
        <View style={styles.itemIcon}>
          <AppIcon
            name={item.icon}
            size={16}
            color={item.active ? gold.text : item.danger ? theme.danger : theme.textMuted}
          />
        </View>
      ) : null}
      <Text
        style={[
          styles.itemText,
          { color: theme.text },
          item.active && styles.itemTextActive,
          item.active && !item.danger && { color: gold.text },
          item.danger && { color: theme.danger },
        ]}
      >
        {item.label}
      </Text>
      {item.badge ? (
        <View style={[styles.itemBadge, { backgroundColor: theme.chrome }]}>
          <Text style={[styles.itemBadgeText, { color: theme.chromeInk }]}>
            {item.badge > 99 ? '99+' : item.badge}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );

  return (
    <Modal
      visible={open}
      transparent
      animationType="none"
      onRequestClose={() => animateClosed()}
      statusBarTranslucent
    >
      <View style={styles.root}>
        <Animated.View
          pointerEvents="none"
          style={[styles.backdrop, { opacity: backdrop }]}
        />
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => animateClosed()}
          accessibilityLabel="Close Menu"
        />
        <Animated.View
          style={[
            styles.panel,
            {
              width: DRAWER_WIDTH,
              paddingTop: topPad,
              paddingBottom: bottomPad,
              transform: [{ translateX: slide }],
              backgroundColor: 'transparent',
              borderRightColor: theme.glassBorder,
            },
          ]}
        >
          <GlassSurface
            pointerEvents="none"
            tone="strong"
            intensity={48}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.header}>
            <View style={{ flex: 1, minWidth: 0 }}>
              {title ? (
                <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
              ) : null}
              {subtitle ? (
                <Text
                  style={[styles.subtitle, { color: theme.textMuted }]}
                  numberOfLines={1}
                >
                  {subtitle}
                </Text>
              ) : null}
            </View>
            <Pressable
              onPress={() => animateClosed()}
              hitSlop={14}
              accessibilityLabel="Close Menu"
              style={styles.closeBtn}
            >
              <AppIcon name="close" size={22} color={theme.icon} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.items}
            showsVerticalScrollIndicator
            keyboardShouldPersistTaps="handled"
            bounces
            nestedScrollEnabled
            // Extra room so last Account rows clear the home indicator.
            scrollIndicatorInsets={{ bottom: 8 }}
          >
            {resolvedSections.map((section, index) => {
              // Any labeled section can collapse — `collapsedByDefault` only
              // sets the initial open state (Organization used to stay stuck
              // open because collapsible was gated on collapsedByDefault).
              const collapsible = !!section.label;
              const isExpanded = collapsible
                ? (expanded[section.key] ?? !section.collapsedByDefault)
                : true;
              const unreadInSection = section.items.reduce(
                (sum, item) => sum + (item.badge ?? 0),
                0,
              );
              return (
                <View key={section.key} style={styles.section}>
                  {section.label ? (
                    <Pressable
                      onPress={() => toggleSection(section.key)}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: isExpanded }}
                      accessibilityLabel={`${section.label} section`}
                      style={[
                        styles.sectionHeader,
                        (section.split || index > 0) && [
                          styles.sectionSplit,
                          { borderTopColor: theme.border },
                        ],
                      ]}
                    >
                      <Text
                        style={[styles.sectionLabel, { color: theme.textDim }]}
                      >
                        {section.label}
                      </Text>
                      {collapsible && !isExpanded && unreadInSection > 0 ? (
                        <View
                          style={[
                            styles.sectionBadge,
                            { backgroundColor: theme.chrome },
                          ]}
                        >
                          <Text
                            style={[
                              styles.sectionBadgeText,
                              { color: theme.chromeInk },
                            ]}
                          >
                            {unreadInSection > 99 ? '99+' : unreadInSection}
                          </Text>
                        </View>
                      ) : null}
                      {collapsible ? (
                        <View
                          style={
                            isExpanded
                              ? styles.sectionChevronOpen
                              : styles.sectionChevronClosed
                          }
                        >
                          <AppIcon
                            name="chevron-back"
                            size={14}
                            color={theme.textDim}
                          />
                        </View>
                      ) : null}
                    </Pressable>
                  ) : null}
                  {isExpanded ? (
                    <View style={styles.sectionItems}>
                      {section.items.map(renderItem)}
                    </View>
                  ) : null}
                </View>
              );
            })}
            {footerItems.length > 0 ? (
              <View style={[styles.footer, { borderTopColor: theme.border }]}>
                {footerItems.map(renderItem)}
              </View>
            ) : null}
            <View style={{ height: 24 }} />
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

export function MenuButton({ onPress }: { onPress: () => void }) {
  const { colors: theme } = useTheme();
  return (
    <SoftPressable
      onPress={onPress}
      style={styles.menuBtn}
      accessibilityLabel="Open Menu"
      hitSlop={8}
      pressScale={0.94}
    >
      <View style={[styles.menuBar, { backgroundColor: theme.icon }]} />
      <View style={[styles.menuBar, { backgroundColor: theme.icon }]} />
      <View style={[styles.menuBar, { backgroundColor: theme.icon }]} />
    </SoftPressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRightWidth: 1,
    overflow: 'hidden',
    paddingHorizontal: 14,
    zIndex: 2,
    // Explicit column + stretch so ScrollView gets a bounded height.
    flexDirection: 'column',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
    gap: 8,
    paddingHorizontal: 4,
    flexShrink: 0,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  subtitle: {
    marginTop: 4,
    fontSize: 12,
    fontWeight: '500',
  },
  closeBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
  },
  items: {
    gap: 4,
    paddingBottom: 8,
  },
  section: { gap: 6 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 4,
    marginBottom: 2,
    paddingVertical: 4,
  },
  sectionLabel: {
    flex: 1,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.4,
    textTransform: 'uppercase',
  },
  sectionBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  sectionChevronClosed: {
    transform: [{ rotate: '-90deg' }],
  },
  sectionChevronOpen: {
    transform: [{ rotate: '90deg' }],
  },
  sectionSplit: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sectionItems: { gap: 6 },
  footer: {
    gap: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
    marginTop: 8,
  },
  item: {
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    alignItems: 'flex-start',
    borderWidth: 1,
    overflow: 'hidden',
    flexDirection: 'row',
    gap: 8,
  },
  itemIcon: {
    marginTop: 2,
    flexShrink: 0,
  },
  activeRail: {
    position: 'absolute',
    left: 0,
    top: 9,
    bottom: 9,
    width: 4,
    borderTopRightRadius: 3,
    borderBottomRightRadius: 3,
  },
  itemPressed: {
    opacity: 0.75,
  },
  itemText: {
    fontWeight: '700',
    fontSize: 15,
    zIndex: 1,
  },
  itemBadge: {
    marginLeft: 'auto',
    minWidth: 22,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  itemBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  itemTextActive: {
    fontWeight: '800',
  },
  itemDanger: {
    backgroundColor: 'rgba(248,113,113,0.12)',
    borderColor: 'rgba(248,113,113,0.2)',
  },
  // Width 36 lines up with the back chevron. Height comes from the row
  // (alignItems: 'stretch') so the bars sit beside title → org code with
  // no extra dead space under the subtitle.
  menuBtn: {
    width: 36,
    alignSelf: 'stretch',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4.5,
    // Nudge bars slightly down so they sit nearer the org-code line.
    paddingTop: 6,
  },
  menuBar: {
    width: 20,
    height: 2.5,
    borderRadius: 1,
  },
});
