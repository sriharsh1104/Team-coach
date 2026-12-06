import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import {
  HealthHistoryDay,
  listHealthHistory,
  localDay,
} from '../../api/tracker';
import { ThemeColors } from '../../theme';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { DayPickerSheet } from '../../ui/DayPickerSheet';
import { useDateTimeFormat } from '../../datetime/DateTimeFormatContext';

function dayToDate(day: string): Date {
  const parsed = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!parsed) return new Date();
  return new Date(Number(parsed[1]), Number(parsed[2]) - 1, Number(parsed[3]));
}

/** Calendar picker for health history — pick a day, parent loads that day’s data. */
export function HealthHistoryModal({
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
  const styles = useThemedStyles(makeStyles);
  const { formatDate } = useDateTimeFormat();
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<HealthHistoryDay[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await listHealthHistory(60));
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible) void load();
  }, [visible, load]);

  const marked = useMemo(
    () => new Set(rows.filter((r) => r.steps > 0).map((r) => r.day)),
    [rows],
  );

  const preview = rows.find((r) => r.day === selectedDay);

  return (
    <DayPickerSheet
      visible={visible}
      title="Pick a day"
      selectedDay={selectedDay}
      markedDays={marked}
      onSelectDay={onSelectDay}
      onClose={onClose}
      footer={
        <View style={styles.footer}>
          {loading && rows.length === 0 ? (
            <ActivityIndicator style={styles.loader} />
          ) : preview ? (
            <>
              <Text style={styles.footerDay}>
                {selectedDay === localDay()
                  ? 'Today'
                  : formatDate(dayToDate(selectedDay))}
              </Text>
              <Text style={styles.footerMeta}>
                {preview.steps.toLocaleString()} steps
                {preview.steps >= preview.stepGoal ? ' · goal met' : ''}
                {` · ${preview.heartPoints.toLocaleString()} HP`}
                {preview.calories != null
                  ? ` · ≈ ${preview.calories.toLocaleString()} kcal`
                  : ''}
              </Text>
            </>
          ) : (
            <Text style={styles.footerMeta}>
              Tap a day on the calendar to view it.
            </Text>
          )}
        </View>
      }
    />
  );
}

function makeStyles(c: ThemeColors) {
  return {
    footer: {
      paddingHorizontal: 8,
      paddingTop: 4,
      paddingBottom: 8,
      gap: 4,
      borderTopWidth: 1,
      borderTopColor: c.border,
    },
    loader: {
      marginVertical: 8,
    },
    footerDay: {
      color: c.text,
      fontSize: 14,
      fontWeight: '600' as const,
      marginTop: 8,
    },
    footerMeta: {
      color: c.textMuted,
      fontSize: 13,
      lineHeight: 18,
      marginBottom: 4,
    },
  };
}
