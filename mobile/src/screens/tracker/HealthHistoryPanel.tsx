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
  HealthHistoryDay,
  listHealthHistory,
  localDay,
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

/** Full-screen-ish modal listing past health days. */
export function HealthHistoryModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { formatDate } = useDateTimeFormat();
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<HealthHistoryDay[]>([]);
  const today = localDay();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await listHealthHistory(30));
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
        <Pressable
          style={styles.sheet}
          onPress={(e) => e.stopPropagation()}
        >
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
              <Text style={styles.empty}>
                No saved days yet. Each day’s steps stay in your account once
                synced.
              </Text>
            ) : (
              rows.map((row) => {
                const isToday = row.day === today;
                const hitGoal = row.steps >= row.stepGoal;
                return (
                  <View key={row.day} style={styles.row}>
                    <View style={styles.rowMain}>
                      <Text style={styles.rowDay}>
                        {isToday ? 'Today' : formatDate(dayToDate(row.day))}
                      </Text>
                      <Text style={styles.rowMeta}>
                        {row.steps.toLocaleString()} steps
                        {hitGoal ? ' · goal met' : ''}
                        {` · ${row.heartPoints.toLocaleString()} HP`}
                        {row.calories != null
                          ? ` · ≈ ${row.calories.toLocaleString()} kcal`
                          : ''}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.rowPct,
                        hitGoal ? styles.rowPctDone : null,
                      ]}
                    >
                      {row.stepGoal > 0
                        ? `${Math.min(999, Math.round((row.steps / row.stepGoal) * 100))}%`
                        : '—'}
                    </Text>
                  </View>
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
      paddingHorizontal: 16,
      paddingBottom: 16,
    },
    loader: {
      marginVertical: 24,
    },
    empty: {
      color: c.textMuted,
      fontSize: 13,
      lineHeight: 19,
      paddingVertical: 20,
    },
    row: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 10,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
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
    rowPctDone: {
      color: c.link,
    },
  };
}
