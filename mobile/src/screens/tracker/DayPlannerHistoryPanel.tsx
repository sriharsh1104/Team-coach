import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import {
  listRoutineHistory,
  localDay,
  RoutineHistoryDay,
} from '../../api/tracker';
import { ThemeColors } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { AppIcon } from '../../ui/AppIcon';
import { useDateTimeFormat } from '../../datetime/DateTimeFormatContext';

function dayToDate(day: string): Date {
  const parsed = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!parsed) return new Date();
  return new Date(Number(parsed[1]), Number(parsed[2]) - 1, Number(parsed[3]));
}

function shiftDay(day: string, delta: number): string {
  const d = dayToDate(day);
  d.setDate(d.getDate() + delta);
  return localDay(d);
}

/** History sheet — pick a past day to jump the planner. */
export function DayPlannerHistoryModal({
  visible,
  selectedDay,
  onSelectDay,
  onClose,
}: {
  visible: boolean;
  selectedDay: string;
  onSelectDay: (day: string) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { formatDate } = useDateTimeFormat();
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<RoutineHistoryDay[]>([]);
  const today = localDay();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await listRoutineHistory(30));
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible) void load();
  }, [visible, load]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>History</Text>
            <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close">
              <AppIcon name="close" size={22} color={colors.icon} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.body}>
            {loading && rows.length === 0 ? (
              <ActivityIndicator color={colors.chrome} style={styles.loader} />
            ) : rows.length === 0 ? (
              <Text style={styles.empty}>No history yet.</Text>
            ) : (
              rows.map((row) => {
                const isToday = row.day === today;
                const active = row.day === selectedDay;
                const label = isToday
                  ? 'Today'
                  : row.day === shiftDay(today, -1)
                    ? 'Yesterday'
                    : formatDate(dayToDate(row.day));
                return (
                  <Pressable
                    key={row.day}
                    style={[styles.row, active && styles.rowActive]}
                    onPress={() => {
                      onSelectDay(row.day);
                      onClose();
                    }}
                  >
                    <View style={styles.rowMain}>
                      <Text style={styles.rowDay}>{label}</Text>
                      <Text style={styles.rowMeta}>
                        {row.due === 0
                          ? 'No events due'
                          : `${row.done} done · ${row.skipped} skipped · ${row.pending} pending`}
                      </Text>
                    </View>
                    {row.due > 0 ? (
                      <Text style={styles.rowPct}>
                        {Math.round(
                          ((row.done + row.skipped) / row.due) * 100,
                        )}
                        %
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function makeStyles(c: ThemeColors) {
  return {
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.55)',
      justifyContent: 'flex-end' as const,
    },
    sheet: {
      maxHeight: '80%',
      backgroundColor: c.surface,
      borderTopLeftRadius: 16,
      borderTopRightRadius: 16,
      borderWidth: 1,
      borderColor: c.border,
      paddingBottom: 24,
    },
    sheetHeader: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'space-between' as const,
      paddingHorizontal: 16,
      paddingVertical: 14,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    sheetTitle: {
      color: c.text,
      fontSize: 17,
      fontWeight: '700' as const,
    },
    body: {
      paddingHorizontal: 8,
      paddingBottom: 16,
    },
    loader: {
      marginVertical: 24,
    },
    empty: {
      color: c.textMuted,
      fontSize: 13,
      lineHeight: 19,
      padding: 16,
    },
    row: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 10,
      paddingVertical: 12,
      paddingHorizontal: 12,
      borderRadius: 8,
    },
    rowActive: {
      backgroundColor: c.bg,
    },
    rowMain: {
      flex: 1,
      gap: 2,
    },
    rowDay: {
      color: c.text,
      fontSize: 14,
      fontWeight: '600' as const,
    },
    rowMeta: {
      color: c.textMuted,
      fontSize: 12,
    },
    rowPct: {
      color: c.textDim,
      fontSize: 13,
      fontWeight: '700' as const,
    },
  };
}
