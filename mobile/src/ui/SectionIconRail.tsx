import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon, AppIconName } from './AppIcon';
import { SoftPressable } from './SoftPressable';
import type { SideDrawerSection } from './SideDrawer';
import { ThemeId } from '../theme';
import { useTheme } from '../theme/ThemeContext';
import { useAuth } from '../auth/AuthContext';
import { SECTION_RAIL_WIDTH } from '../layout/sectionLayout';
import { useSectionChromeOptional } from '../layout/SectionChromeContext';

export { SECTION_RAIL_WIDTH };

const SECTION_ICONS: Record<string, AppIconName> = {
  chat: 'chatbubble-outline',
  arena: 'trophy-outline',
  organization: 'home-outline',
  guild: 'shield-outline',
  streaming: 'broadcast',
  tracker: 'bar-chart-outline',
  platform: 'shield-outline',
  account: 'settings-outline',
};

const ACTIVE_GOLD: Record<
  ThemeId,
  { border: string; fill: string; text: string }
> = {
  black: {
    border: '#e8c547',
    fill: 'rgba(232, 197, 71, 0.2)',
    text: '#f8e7a2',
  },
  white: {
    border: '#c8960a',
    fill: 'rgba(232, 197, 71, 0.42)',
    text: '#6a4e00',
  },
  lavender: {
    border: '#c8960a',
    fill: 'rgba(232, 197, 71, 0.5)',
    text: '#5c4300',
  },
};

function iconForSection(section: SideDrawerSection): AppIconName {
  return SECTION_ICONS[section.key] ?? section.items[0]?.icon ?? 'home-outline';
}

/**
 * Always-visible left icon rail. Sections with a single destination open
 * immediately; others expand a flyout of sub-items.
 */
export function SectionIconRail({
  sections,
}: {
  sections: SideDrawerSection[];
}) {
  const { colors, themeId } = useTheme();
  const { logout } = useAuth();
  const gold = ACTIVE_GOLD[themeId];
  const insets = useSafeAreaInsets();
  const chrome = useSectionChromeOptional();
  const aboveTabBar = (chrome?.tabBarHeight ?? 0) > 0;
  const [openKey, setOpenKey] = useState<string | null>(null);

  const visible = useMemo(
    () => sections.filter((section) => section.items.length > 0),
    [sections],
  );
  const openSection = visible.find((section) => section.key === openKey) ?? null;

  const onSectionPress = (section: SideDrawerSection) => {
    if (section.items.length === 1) {
      setOpenKey(null);
      section.items[0].onPress();
      return;
    }
    setOpenKey((current) => (current === section.key ? null : section.key));
  };

  const railButtons = (
    <View style={styles.railBody}>
      <ScrollView
        style={styles.railScroll}
        contentContainerStyle={styles.rail}
        showsVerticalScrollIndicator={false}
      >
        {visible.map((section) => {
          const active = section.items.some((item) => item.active);
          const expanded = openKey === section.key;
          const badge = section.items.reduce(
            (sum, item) => sum + (item.badge ?? 0),
            0,
          );
          const label = section.label ?? section.items[0]?.label ?? section.key;
          return (
            <SoftPressable
              key={section.key}
              onPress={() => onSectionPress(section)}
              pressScale={0.94}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ expanded, selected: active }}
              style={[
                styles.iconBtn,
                {
                  borderColor: expanded || active ? gold.border : 'transparent',
                  backgroundColor:
                    expanded || active ? gold.fill : 'transparent',
                },
              ]}
            >
              <AppIcon
                name={iconForSection(section)}
                size={22}
                color={expanded || active ? gold.text : colors.icon}
              />
              {badge > 0 ? (
                <View style={[styles.badge, { backgroundColor: colors.chrome }]}>
                  <Text style={[styles.badgeText, { color: colors.chromeInk }]}>
                    {badge > 99 ? '99+' : badge}
                  </Text>
                </View>
              ) : null}
            </SoftPressable>
          );
        })}
      </ScrollView>
      <SoftPressable
        onPress={() => {
          void logout();
        }}
        pressScale={0.94}
        accessibilityRole="button"
        accessibilityLabel="Logout"
        style={styles.iconBtn}
      >
        <AppIcon name="log-out" size={22} color={colors.danger} />
      </SoftPressable>
    </View>
  );

  const railChrome = {
    paddingTop: 8,
    // Tab bar already owns the home-indicator inset when it is docked.
    paddingBottom: aboveTabBar ? 8 : Math.max(insets.bottom, 8),
    borderRightColor: colors.border,
    backgroundColor: colors.bg,
  };

  return (
    <>
      <View
        style={[styles.wrap, railChrome]}
        accessibilityElementsHidden={!!openSection}
        importantForAccessibility={openSection ? 'no-hide-descendants' : 'auto'}
      >
        {railButtons}
      </View>

      <Modal
        visible={!!openSection}
        transparent
        animationType="fade"
        onRequestClose={() => setOpenKey(null)}
        statusBarTranslucent
      >
        <View style={styles.modalRoot}>
          <View
            style={[
              styles.wrap,
              railChrome,
              {
                paddingTop: Math.max(insets.top, 8),
                paddingBottom: Math.max(insets.bottom, 8),
              },
            ]}
          >
            {railButtons}
          </View>
          <View
            style={[
              styles.flyout,
              {
                backgroundColor: colors.bg,
                borderRightColor: colors.border,
                paddingTop: Math.max(insets.top, 12),
                paddingBottom: Math.max(insets.bottom, 12),
              },
            ]}
          >
            <Text style={[styles.flyoutTitle, { color: colors.text }]}>
              {openSection?.label ?? openSection?.items[0]?.label}
            </Text>
            <ScrollView showsVerticalScrollIndicator={false}>
              {(openSection?.items ?? []).map((item) => (
                <Pressable
                  key={item.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: !!item.active }}
                  onPress={() => {
                    setOpenKey(null);
                    item.onPress();
                  }}
                  style={({ pressed }) => [
                    styles.flyoutItem,
                    {
                      borderColor: item.active ? gold.border : colors.border,
                      backgroundColor: item.active ? gold.fill : colors.surface,
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  {item.icon ? (
                    <AppIcon
                      name={item.icon}
                      size={16}
                      color={item.active ? gold.text : colors.textMuted}
                    />
                  ) : null}
                  <Text
                    style={[
                      styles.flyoutItemText,
                      { color: item.active ? gold.text : colors.text },
                    ]}
                  >
                    {item.label}
                  </Text>
                  {item.badge ? (
                    <View
                      style={[
                        styles.itemBadge,
                        { backgroundColor: colors.chrome },
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          { color: colors.chromeInk },
                        ]}
                      >
                        {item.badge > 99 ? '99+' : item.badge}
                      </Text>
                    </View>
                  ) : null}
                </Pressable>
              ))}
            </ScrollView>
          </View>
          <Pressable
            style={styles.flyoutBackdrop}
            onPress={() => setOpenKey(null)}
            accessibilityLabel="Close Section Menu"
          />
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    height: '100%',
    width: SECTION_RAIL_WIDTH,
    alignSelf: 'stretch',
    borderRightWidth: StyleSheet.hairlineWidth,
    zIndex: 4,
  },
  modalRoot: {
    flex: 1,
    flexDirection: 'row',
  },
  railBody: {
    flex: 1,
    alignItems: 'center',
  },
  railScroll: {
    flex: 1,
    alignSelf: 'stretch',
  },
  rail: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
  },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  badge: {
    position: 'absolute',
    top: 2,
    right: 2,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 9,
    fontWeight: '800',
  },
  flyoutBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  flyout: {
    width: 228,
    borderRightWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    gap: 8,
  },
  flyoutTitle: {
    fontSize: 15,
    fontWeight: '800',
    paddingHorizontal: 6,
    paddingBottom: 4,
  },
  flyoutItem: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    marginBottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  flyoutItemText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
  },
  itemBadge: {
    minWidth: 20,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.75,
  },
});
