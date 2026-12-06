import React, { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { localDay } from '../api/tracker';
import { ThemeColors } from '../theme';
import { useTheme } from '../theme/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import { AppIcon } from './AppIcon';

function parseDay(day: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return new Date();
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

type Props = {
  selectedDay: string;
  /** Days with a soft mark (e.g. history rows). */
  markedDays?: Set<string> | string[];
  /** Inclusive max — defaults to today (no future). */
  maxDay?: string;
  /** Inclusive min — optional. */
  minDay?: string;
  onSelectDay: (day: string) => void;
};

/**
 * Month grid date picker — tap a day; no typed YYYY-MM-DD field.
 */
export function MonthCalendar({
  selectedDay,
  markedDays,
  maxDay = localDay(),
  minDay,
  onSelectDay,
}: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const selected = parseDay(selectedDay);
  const [cursor, setCursor] = useState(
    () => new Date(selected.getFullYear(), selected.getMonth(), 1),
  );

  const marked = useMemo(() => {
    if (!markedDays) return new Set<string>();
    return markedDays instanceof Set ? markedDays : new Set(markedDays);
  }, [markedDays]);

  const cells = useMemo(() => {
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    const firstDow = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const out: Array<{ day: string; label: number; inMonth: boolean } | null> =
      [];
    for (let i = 0; i < firstDow; i += 1) out.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) {
      const day = localDay(new Date(year, month, d));
      out.push({ day, label: d, inMonth: true });
    }
    while (out.length % 7 !== 0) out.push(null);
    return out;
  }, [cursor]);

  const canPrev =
    !minDay ||
    localDay(new Date(cursor.getFullYear(), cursor.getMonth(), 1)) > minDay;
  const nextMonthStart = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
  const canNext = localDay(nextMonthStart) <= maxDay;

  return (
    <View style={styles.root}>
      <View style={styles.monthNav}>
        <Pressable
          onPress={() => {
            if (!canPrev) return;
            setCursor(
              (c) => new Date(c.getFullYear(), c.getMonth() - 1, 1),
            );
          }}
          disabled={!canPrev}
          hitSlop={10}
          style={[styles.navBtn, !canPrev && styles.navBtnDisabled]}
          accessibilityLabel="Previous month"
        >
          <AppIcon
            name="chevron-back"
            size={20}
            color={canPrev ? colors.icon : colors.border}
          />
        </Pressable>
        <Text style={styles.monthTitle}>
          {MONTHS[cursor.getMonth()]} {cursor.getFullYear()}
        </Text>
        <Pressable
          onPress={() => {
            if (!canNext) return;
            setCursor(
              (c) => new Date(c.getFullYear(), c.getMonth() + 1, 1),
            );
          }}
          disabled={!canNext}
          hitSlop={10}
          style={[
            styles.navBtn,
            styles.navBtnForward,
            !canNext && styles.navBtnDisabled,
          ]}
          accessibilityLabel="Next month"
        >
          <AppIcon
            name="chevron-back"
            size={20}
            color={canNext ? colors.icon : colors.border}
          />
        </Pressable>
      </View>

      <View style={styles.weekRow}>
        {WEEKDAYS.map((w, i) => (
          <Text key={`${w}-${i}`} style={styles.weekLabel}>
            {w}
          </Text>
        ))}
      </View>

      <View style={styles.grid}>
        {cells.map((cell, idx) => {
          if (!cell) {
            return <View key={`e-${idx}`} style={styles.cell} />;
          }
          const disabled =
            cell.day > maxDay || (!!minDay && cell.day < minDay);
          const isSelected = cell.day === selectedDay;
          const isToday = cell.day === localDay();
          const hasMark = marked.has(cell.day);
          return (
            <Pressable
              key={cell.day}
              style={styles.cell}
              disabled={disabled}
              onPress={() => onSelectDay(cell.day)}
              accessibilityLabel={cell.day}
            >
              <View
                style={[
                  styles.dayPill,
                  isSelected && styles.dayPillSelected,
                  !isSelected && isToday && styles.dayPillToday,
                  disabled && styles.dayPillDisabled,
                ]}
              >
                <Text
                  style={[
                    styles.dayText,
                    isSelected && styles.dayTextSelected,
                    disabled && styles.dayTextDisabled,
                  ]}
                >
                  {cell.label}
                </Text>
              </View>
              {hasMark && !isSelected ? <View style={styles.dot} /> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function makeStyles(c: ThemeColors) {
  return {
    root: {
      gap: 10,
    },
    monthNav: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'space-between' as const,
    },
    navBtn: {
      padding: 8,
    },
    navBtnForward: {
      transform: [{ scaleX: -1 }],
    },
    navBtnDisabled: {
      opacity: 0.35,
    },
    monthTitle: {
      color: c.text,
      fontSize: 16,
      fontWeight: '700' as const,
    },
    weekRow: {
      flexDirection: 'row' as const,
    },
    weekLabel: {
      flex: 1,
      textAlign: 'center' as const,
      color: c.textDim,
      fontSize: 12,
      fontWeight: '600' as const,
    },
    grid: {
      flexDirection: 'row' as const,
      flexWrap: 'wrap' as const,
    },
    cell: {
      width: '14.2857%' as const,
      alignItems: 'center' as const,
      paddingVertical: 4,
      minHeight: 40,
    },
    dayPill: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
    },
    dayPillSelected: {
      backgroundColor: c.chrome,
    },
    dayPillToday: {
      borderWidth: 1,
      borderColor: c.chrome,
    },
    dayPillDisabled: {
      opacity: 0.35,
    },
    dayText: {
      color: c.text,
      fontSize: 14,
      fontWeight: '600' as const,
    },
    dayTextSelected: {
      color: c.chromeInk,
    },
    dayTextDisabled: {
      color: c.textDim,
    },
    dot: {
      width: 4,
      height: 4,
      borderRadius: 2,
      backgroundColor: c.link,
      marginTop: 2,
    },
  };
}
