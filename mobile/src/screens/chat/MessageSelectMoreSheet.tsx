import React from 'react';
import {
  Modal,
  View,
  Text,
  Pressable,
  StyleSheet,
  ScrollView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemeColors } from '../../theme';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { useTheme } from '../../theme/ThemeContext';
import { AppIcon, AppIconName } from '../../ui/AppIcon';

export type SelectMoreAction = {
  key: string;
  label: string;
  icon: AppIconName;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
};

type Props = {
  visible: boolean;
  actions: SelectMoreAction[];
  onClose: () => void;
};

/**
 * Overflow menu for message selection — WhatsApp ⋮ pattern: primary icons
 * stay on the top bar; secondary actions open here as a text list.
 */
export function MessageSelectMoreSheet({ visible, actions, onClose }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(sheetStyles);
  const insets = useSafeAreaInsets();
  const enabled = actions.filter((a) => !a.disabled);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      {...(Platform.OS === 'ios'
        ? { presentationStyle: 'overFullScreen' as const }
        : null)}
    >
      <View style={styles.backdrop} pointerEvents="box-none">
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Dismiss more actions"
        />
        <View
          style={[
            styles.sheet,
            {
              // Opaque bg — translucent `surface` lets chat/watermark bleed through.
              backgroundColor: colors.bg,
              paddingBottom: Math.max(insets.bottom, 16) + 8,
            },
          ]}
          accessibilityRole="menu"
          accessibilityLabel="More message actions"
        >
          <View style={styles.handle} />
          <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
            {enabled.map((action) => (
              <Pressable
                key={action.key}
                style={styles.row}
                onPress={() => {
                  onClose();
                  action.onPress();
                }}
                accessibilityRole="menuitem"
                accessibilityLabel={action.label}
              >
                <AppIcon
                  name={action.icon}
                  size={20}
                  color={action.danger ? colors.danger : colors.icon}
                />
                <Text
                  style={[
                    styles.label,
                    action.danger ? { color: colors.danger } : null,
                  ]}
                >
                  {action.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function sheetStyles(c: ThemeColors) {
  return {
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.55)',
      justifyContent: 'flex-end' as const,
    },
    sheet: {
      borderTopLeftRadius: 16,
      borderTopRightRadius: 16,
      maxHeight: '55%' as const,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: c.border,
      // Keep the panel above any leftover chat chrome if a host window
      // mis-orders Modal children (desktop / some Android builds).
      elevation: 24,
      zIndex: 1000,
      ...Platform.select({
        ios: {
          shadowColor: '#000',
          shadowOpacity: 0.35,
          shadowRadius: 16,
          shadowOffset: { width: 0, height: -4 },
        },
        default: {},
      }),
    },
    handle: {
      alignSelf: 'center' as const,
      width: 36,
      height: 4,
      borderRadius: 2,
      backgroundColor: c.border,
      marginTop: 10,
      marginBottom: 6,
    },
    row: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 14,
      paddingHorizontal: 20,
      paddingVertical: 14,
    },
    label: {
      color: c.text,
      fontSize: 16,
      fontWeight: '600' as const,
    },
  };
}
