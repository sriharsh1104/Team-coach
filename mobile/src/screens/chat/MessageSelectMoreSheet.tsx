import React from 'react';
import {
  Modal,
  View,
  Text,
  Pressable,
  StyleSheet,
  ScrollView,
} from 'react-native';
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
  const enabled = actions.filter((a) => !a.disabled);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[styles.sheet, { backgroundColor: colors.surface }]}
          onPress={(e) => e.stopPropagation()}
          accessibilityRole="menu"
          accessibilityLabel="More message actions"
        >
          <View style={styles.handle} />
          <ScrollView keyboardShouldPersistTaps="handled">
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
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function sheetStyles(c: ThemeColors) {
  return {
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.45)',
      justifyContent: 'flex-end' as const,
    },
    sheet: {
      borderTopLeftRadius: 16,
      borderTopRightRadius: 16,
      paddingBottom: 24,
      maxHeight: '55%' as const,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: c.border,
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
