import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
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

/**
 * Collapsible history list inside Health — past daily samples stay in the
 * database; this panel only reads them.
 */
export function HealthHistoryPanel() {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { formatDate } = useDateTimeFormat();
  const [open, setOpen] = useState(false);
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
        accessibilityLabel="Health History"
      >
        <View style={styles.headerLeft}>
          <View style={[styles.iconCircle, { backgroundColor: colors.link }]}>
            <AppIcon name="book-outline" size={16} color="#fff" />
          </View>
          <Text style={styles.cardLabel}>History</Text>
        </View>
        <View style={open ? styles.chevronOpen : styles.chevronClosed}>
          <AppIcon name="chevron-back" size={18} color={colors.icon} />
        </View>
      </Pressable>

      {open ? (
        <View style={styles.body}>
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
      borderRadius: 14,
      padding: 16,
      gap: 12,
    },
    header: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'space-between' as const,
    },
    headerLeft: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 8,
    },
    iconCircle: {
      width: 26,
      height: 26,
      borderRadius: 13,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
    },
    cardLabel: {
      color: c.textDim,
      fontSize: 12,
      fontWeight: '700' as const,
      letterSpacing: 0.4,
      textTransform: 'uppercase' as const,
    },
    chevronClosed: {
      transform: [{ rotate: '-90deg' }],
    },
    chevronOpen: {
      transform: [{ rotate: '90deg' }],
    },
    body: {
      gap: 8,
    },
    loader: {
      marginVertical: 12,
    },
    empty: {
      color: c.textMuted,
      fontSize: 13,
      lineHeight: 19,
    },
    row: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 10,
      paddingVertical: 8,
      borderTopWidth: 1,
      borderTopColor: c.border,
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
