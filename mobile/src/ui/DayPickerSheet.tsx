import React from 'react';
import {
  Modal,
  Pressable,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { localDay } from '../api/tracker';
import { ThemeColors } from '../theme';
import { useTheme } from '../theme/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import { AppIcon } from './AppIcon';
import { MonthCalendar } from './MonthCalendar';
import { SoftPressable } from './SoftPressable';

type Props = {
  visible: boolean;
  title?: string;
  selectedDay: string;
  markedDays?: Set<string> | string[];
  maxDay?: string;
  minDay?: string;
  /** Optional summary under the calendar for the selected day. */
  footer?: React.ReactNode;
  onSelectDay: (day: string) => void;
  onClose: () => void;
};

/**
 * Full-screen overlay calendar — covers the nav header so back/chrome
 * don't peek through (statusBarTranslucent + opaque sheet).
 */
export function DayPickerSheet({
  visible,
  title = 'Pick a day',
  selectedDay,
  markedDays,
  maxDay = localDay(),
  minDay,
  footer,
  onSelectDay,
  onClose,
}: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const today = localDay();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      presentationStyle="overFullScreen"
      onRequestClose={onClose}
    >
      <View style={[styles.backdrop, { paddingTop: insets.top }]}>
        <View
          style={[
            styles.sheet,
            { paddingBottom: Math.max(insets.bottom, 16) },
          ]}
        >
          <View style={styles.header}>
            <Text style={styles.title}>{title}</Text>
            <Pressable
              onPress={onClose}
              hitSlop={12}
              accessibilityLabel="Close"
              style={styles.closeBtn}
            >
              <AppIcon name="close" size={22} color={colors.icon} />
            </Pressable>
          </View>

          <View style={styles.body}>
            <MonthCalendar
              selectedDay={selectedDay}
              markedDays={markedDays}
              maxDay={maxDay}
              minDay={minDay}
              onSelectDay={(day) => {
                onSelectDay(day);
                onClose();
              }}
            />
            {selectedDay !== today ? (
              <SoftPressable
                style={styles.todayBtn}
                onPress={() => {
                  onSelectDay(today);
                  onClose();
                }}
              >
                <Text style={styles.todayBtnText}>Jump to today</Text>
              </SoftPressable>
            ) : null}
            {footer}
          </View>
        </View>
      </View>
    </Modal>
  );
}

function makeStyles(c: ThemeColors) {
  return {
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.62)',
      justifyContent: 'flex-end' as const,
    },
    sheet: {
      backgroundColor: c.glassFillStrong,
      borderTopLeftRadius: 18,
      borderTopRightRadius: 18,
      borderWidth: 1,
      borderColor: c.border,
      maxHeight: '92%',
    },
    header: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'space-between' as const,
      paddingHorizontal: 16,
      paddingVertical: 14,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    title: {
      color: c.text,
      fontSize: 17,
      fontWeight: '700' as const,
    },
    closeBtn: {
      padding: 4,
    },
    body: {
      paddingHorizontal: 12,
      paddingTop: 12,
      paddingBottom: 8,
      gap: 12,
    },
    todayBtn: {
      alignSelf: 'center' as const,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    todayBtnText: {
      color: c.text,
      fontWeight: '600' as const,
      fontSize: 14,
    },
  };
}
