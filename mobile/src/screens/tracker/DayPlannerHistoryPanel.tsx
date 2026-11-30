import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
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

/**
 * Collapsible day-planner history — each day’s done/skipped marks stay saved;
 * tapping a row jumps the parent screen to that day.
 */
export function DayPlannerHistoryPanel({
  selectedDay,
  onSelectDay,
}: {
  selectedDay: string;
  onSelectDay: (day: string) => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { formatDate } = useDateTimeFormat();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<RoutineHistoryDay[]>([]);
  const today = localDay();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await listRoutineHistory(14));
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (open) void load();
    }, [open, load]),
  );

  return (
    <View style={styles.card}>
      <Pressable
        style={styles.header}
        onPress={() => {
          const next = !open;
          setOpen(next);
          if (next) void load();
        }}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel="Day Planner History"
      >
        <Text style={styles.title}>History</Text>
        <View style={open ? styles.chevronOpen : styles.chevronClosed}>
          <AppIcon name="chevron-back" size={18} color={colors.icon} />
        </View>
      </Pressable>

      {open ? (
        <View style={styles.body}>
          {loading && rows.length === 0 ? (
            <ActivityIndicator color={colors.chrome} style={styles.loader} />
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
                  onPress={() => onSelectDay(row.day)}
                >
                  <View style={styles.rowMain}>
                    <Text style={styles.rowDay}>{label}</Text>
                    <Text style={styles.rowMeta}>
                      {row.due === 0
                        ? 'No items due'
                        : `${row.done} done · ${row.skipped} skipped · ${row.pending} pending`}
                    </Text>
                  </View>
                  {row.due > 0 ? (
                    <Text style={styles.rowPct}>
                      {Math.round(((row.done + row.skipped) / row.due) * 100)}%
                    </Text>
                  ) : null}
                </Pressable>
              );
            })
          )}
        </View>
      ) : null}
    </View>
  );
}

function makeStyles(c: ThemeColors) {
  return {
    card: {
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 12,
      padding: 12,
      gap: 8,
      marginBottom: 4,
    },
    header: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'space-between' as const,
    },
    title: {
      color: c.text,
      fontSize: 14,
      fontWeight: '700' as const,
      textTransform: 'capitalize' as const,
    },
    chevronClosed: {
      transform: [{ rotate: '-90deg' }],
    },
    chevronOpen: {
      transform: [{ rotate: '90deg' }],
    },
    body: {
      gap: 4,
    },
    loader: {
      marginVertical: 10,
    },
    row: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 10,
      paddingVertical: 8,
      paddingHorizontal: 8,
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
