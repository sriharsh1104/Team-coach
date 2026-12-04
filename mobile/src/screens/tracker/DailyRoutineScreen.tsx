import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useFocusEffect } from '@react-navigation/native';
import {
  completeRoutine,
  createRoutine,
  deleteRoutine,
  listRoutines,
  localDay,
  RoutineDayStatus,
  RoutineRow,
  uncompleteRoutine,
  updateRoutine,
} from '../../api/tracker';
import { Screen } from '../../brand/Screen';
import { ThemeColors } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { AppIcon } from '../../ui/AppIcon';
import { SoftPressable } from '../../ui/SoftPressable';
import { confirmAsync } from '../../ui/confirmAsync';
import { emitToast } from '../../ui/toastBus';
import { useDateTimeFormat } from '../../datetime/DateTimeFormatContext';
import {
  canUseExactAlarms,
  formatTimeLocal,
  openExactAlarmSettings,
  parseTimeLocal,
  syncRoutineAlarms,
} from '../../tracker/routineAlarms';
import { DayPlannerHistoryModal } from './DayPlannerHistoryPanel';

function timeToDate(timeLocal: string): Date {
  const parsed = parseTimeLocal(timeLocal) ?? { hour: 8, minute: 0 };
  const d = new Date();
  d.setHours(parsed.hour, parsed.minute, 0, 0);
  return d;
}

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

/** True once the item's scheduled local time has passed on `day`. */
function hasTimePassed(timeLocal: string, day: string, now = new Date()): boolean {
  const today = localDay(now);
  if (day < today) return true;
  if (day > today) return false;
  const parsed = parseTimeLocal(timeLocal);
  if (!parsed) return true;
  const nowMins = now.getHours() * 60 + now.getMinutes();
  return nowMins >= parsed.hour * 60 + parsed.minute;
}

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const WEEKDAYS = [1, 2, 3, 4, 5];
const WEEKDAY_CHIP_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const WEEKDAY_NAMES = [
  'Sun',
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
];

function sameDaySet(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort().join(',');
  const sb = [...b].sort().join(',');
  return sa === sb;
}

function daysOfWeekLabel(days: number[]): string {
  if (sameDaySet(days, ALL_DAYS)) return 'Every day';
  if (sameDaySet(days, WEEKDAYS)) return 'Weekdays';
  return [...days].sort().map((d) => WEEKDAY_NAMES[d]).join(', ');
}

/**
 * Day planner — timed habits with alarms, Done / Skipped marks after the
 * scheduled time, and browsable per-day history.
 */
export function DailyRoutineScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { timeFormat, formatTime, formatDate } = useDateTimeFormat();
  const use24Hour = timeFormat === 'h24';
  const today = localDay();
  const [selectedDay, setSelectedDay] = useState(today);
  const [rows, setRows] = useState<RoutineRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [alarmMode, setAlarmMode] = useState<'exact' | 'notification' | 'none'>(
    'none',
  );
  const [editor, setEditor] = useState<null | {
    id?: string;
    title: string;
    timeLocal: string;
    alarmEnabled: boolean;
    daysOfWeek: number[];
    startDate: string;
  }>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const isToday = selectedDay === today;
  const isYesterday = selectedDay === shiftDay(today, -1);
  const isFuture = selectedDay > today;

  const refresh = useCallback(async (day: string) => {
    try {
      const list = await listRoutines(day);
      setRows(list);
      if (day === localDay()) {
        const sync = await syncRoutineAlarms(list);
        setAlarmMode(sync.mode);
      }
    } catch {
      emitToast('Could not load day planner');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void refresh(selectedDay);
    }, [refresh, selectedDay]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await refresh(selectedDay);
    setRefreshing(false);
  };

  const setStatus = async (row: RoutineRow, status: RoutineDayStatus) => {
    if (!row.dueToday) return;
    if (isFuture) {
      emitToast('Cannot mark future days');
      return;
    }
    if (isToday && !hasTimePassed(row.timeLocal, selectedDay)) {
      emitToast('Wait until the scheduled time');
      return;
    }
    setMarkingId(row.id);
    try {
      if (row.statusToday === status) {
        await uncompleteRoutine(row.id, selectedDay);
      } else {
        await completeRoutine(row.id, selectedDay, status);
      }
      await refresh(selectedDay);
    } catch {
      emitToast('Could not update event');
    } finally {
      setMarkingId(null);
    }
  };

  const clearStatus = async (row: RoutineRow) => {
    if (!row.statusToday) return;
    setMarkingId(row.id);
    try {
      await uncompleteRoutine(row.id, selectedDay);
      await refresh(selectedDay);
    } catch {
      emitToast('Could not clear mark');
    } finally {
      setMarkingId(null);
    }
  };

  const openCreate = () => {
    setEditor({
      title: '',
      timeLocal: '08:00',
      alarmEnabled: true,
      daysOfWeek: ALL_DAYS,
      startDate: localDay(),
    });
  };

  const openEdit = (row: RoutineRow) => {
    setEditor({
      id: row.id,
      title: row.title,
      timeLocal: row.timeLocal,
      alarmEnabled: row.alarmEnabled,
      daysOfWeek: row.daysOfWeek.length ? row.daysOfWeek : ALL_DAYS,
      startDate: row.startDate || localDay(),
    });
  };

  const saveEditor = async () => {
    if (!editor) return;
    const title = editor.title.trim();
    if (!title) {
      emitToast('Enter a title');
      return;
    }
    setBusy(true);
    try {
      if (editor.id) {
        await updateRoutine(editor.id, {
          title,
          timeLocal: editor.timeLocal,
          alarmEnabled: editor.alarmEnabled,
          daysOfWeek: editor.daysOfWeek,
          startDate: editor.startDate,
        });
      } else {
        await createRoutine({
          title,
          timeLocal: editor.timeLocal,
          alarmEnabled: editor.alarmEnabled,
          daysOfWeek: editor.daysOfWeek,
          startDate: editor.startDate,
        });
      }
      const enabledAlarm = editor.alarmEnabled;
      setEditor(null);
      setShowPicker(false);
      setShowDatePicker(false);
      await refresh(selectedDay);
      if (enabledAlarm) {
        if (canUseExactAlarms()) {
          emitToast('Alarm set — phone will ring at that time');
        } else {
          emitToast(
            'Reminder saved as notification. Enable Exact Alarms for a loud wake ring.',
          );
        }
      }
    } catch {
      emitToast('Could not save event');
    } finally {
      setBusy(false);
    }
  };

  const removeRow = async (row: RoutineRow) => {
    const ok = await confirmAsync(
      'Delete Event',
      `Remove “${row.title}” from your day planner?`,
    );
    if (!ok) return;
    try {
      await deleteRoutine(row.id);
      await refresh(selectedDay);
    } catch {
      emitToast('Could not delete event');
    }
  };

  const dueRows = rows.filter((r) => r.dueToday);
  const doneCount = dueRows.filter((r) => r.statusToday === 'DONE').length;
  const skippedCount = dueRows.filter((r) => r.statusToday === 'SKIPPED').length;
  const pendingCount = dueRows.filter((r) => !r.statusToday).length;

  if (loading && rows.length === 0) {
    return (
      <Screen>
        <View style={styles.center}>
          <ActivityIndicator color={colors.chrome} />
        </View>
      </Screen>
    );
  }

  const needsExactGrant =
    Platform.OS === 'android' && alarmMode !== 'exact' && !canUseExactAlarms();

  const dayLabel = isToday
    ? 'Today'
    : selectedDay === shiftDay(today, -1)
      ? 'Yesterday'
      : formatDate(dayToDate(selectedDay));

  return (
    <Screen>
      <View style={styles.screenBody}>
      <FlatList
        data={rows}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.chrome}
          />
        }
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            <View style={styles.toolbar}>
              <View style={styles.filterRow}>
                <SoftPressable
                  style={[styles.filterChip, isToday && styles.filterChipActive]}
                  onPress={() => setSelectedDay(today)}
                >
                  <Text
                    style={[
                      styles.filterChipText,
                      isToday && styles.filterChipTextActive,
                    ]}
                  >
                    Today
                  </Text>
                </SoftPressable>
                <SoftPressable
                  style={[
                    styles.filterChip,
                    isYesterday && styles.filterChipActive,
                  ]}
                  onPress={() => setSelectedDay(shiftDay(today, -1))}
                >
                  <Text
                    style={[
                      styles.filterChipText,
                      isYesterday && styles.filterChipTextActive,
                    ]}
                  >
                    Yesterday
                  </Text>
                </SoftPressable>
              </View>
              <Pressable
                onPress={() => setHistoryOpen(true)}
                hitSlop={10}
                accessibilityLabel="Open history"
                style={styles.toolbarBtn}
              >
                <AppIcon name="book-outline" size={20} color={colors.icon} />
              </Pressable>
            </View>

            <View style={styles.dayNav}>
              <Pressable
                onPress={() => setSelectedDay((d) => shiftDay(d, -1))}
                hitSlop={12}
                accessibilityLabel="Previous day"
                style={styles.dayNavBtn}
              >
                <AppIcon name="chevron-back" size={22} color={colors.icon} />
              </Pressable>
              <Pressable
                onPress={() => setSelectedDay(today)}
                style={styles.dayNavCenter}
                accessibilityLabel="Jump to today"
              >
                <Text style={styles.dayNavTitle}>{dayLabel}</Text>
                {!isToday && !isYesterday ? (
                  <Text style={styles.dayNavHint}>Earlier day</Text>
                ) : !isToday ? (
                  <Text style={styles.dayNavHint}>Tap for today</Text>
                ) : null}
              </Pressable>
              <Pressable
                onPress={() => {
                  if (!isFuture && selectedDay < today) {
                    setSelectedDay((d) => shiftDay(d, 1));
                  }
                }}
                hitSlop={12}
                accessibilityLabel="Next day"
                style={[
                  styles.dayNavBtn,
                  styles.dayNavBtnForward,
                  (isToday || isFuture) && styles.dayNavBtnDisabled,
                ]}
                disabled={isToday || isFuture}
              >
                <AppIcon
                  name="chevron-back"
                  size={22}
                  color={
                    isToday || isFuture ? colors.border : colors.icon
                  }
                />
              </Pressable>
            </View>
            {dueRows.length > 0 ? (
              <View style={styles.summaryRow}>
                <Text style={styles.summaryText}>
                  {doneCount} done · {skippedCount} skipped · {pendingCount} pending
                </Text>
              </View>
            ) : null}
            {needsExactGrant && isToday ? (
              <View style={styles.banner}>
                <Text style={styles.bannerTitle}>Enable Exact Alarms</Text>
                <Text style={styles.bannerBody}>
                  Allow exact alarms so planner events can ring like the system
                  clock. Until then, a quieter notification reminder is used.
                </Text>
                <SoftPressable
                  style={styles.bannerBtn}
                  onPress={openExactAlarmSettings}
                >
                  <Text style={styles.bannerBtnText}>Open Alarm Settings</Text>
                </SoftPressable>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <Text style={styles.empty}>
            {isToday
              ? 'No events yet for today.'
              : 'No events for this day.'}
          </Text>
        }
        renderItem={({ item }) => {
          const timePassed = hasTimePassed(item.timeLocal, selectedDay);
          const canMark =
            item.dueToday && !isFuture && (timePassed || !isToday);
          const status = item.statusToday;
          const busyRow = markingId === item.id;

          return (
            <View style={[styles.row, !item.dueToday && styles.rowNotDue]}>
              <View style={styles.statusBadge}>
                {status === 'DONE' ? (
                  <AppIcon
                    name="checkmark-circle"
                    size={26}
                    color={colors.link}
                  />
                ) : status === 'SKIPPED' ? (
                  <AppIcon name="close" size={24} color={colors.danger} />
                ) : (
                  <AppIcon
                    name="alarm-outline"
                    size={22}
                    color={colors.textDim}
                  />
                )}
              </View>
              <Pressable style={styles.rowBody} onPress={() => openEdit(item)}>
                <Text
                  style={[
                    styles.rowTitle,
                    status === 'DONE' ? styles.rowTitleDone : null,
                    status === 'SKIPPED' ? styles.rowTitleSkipped : null,
                  ]}
                  numberOfLines={2}
                >
                  {item.title}
                </Text>
                <Text style={styles.rowMeta}>
                  {formatTime(timeToDate(item.timeLocal))}
                  {item.alarmEnabled ? ' · Alarm on' : ' · Alarm off'}
                  {' · '}
                  {daysOfWeekLabel(item.daysOfWeek)}
                  {!item.dueToday ? ' · not this day' : ''}
                  {item.dueToday && isToday && !timePassed && !status
                    ? ' · upcoming'
                    : ''}
                  {status === 'DONE' ? ' · done' : ''}
                  {status === 'SKIPPED' ? ' · skipped' : ''}
                </Text>
                {canMark ? (
                  <View style={styles.markRow}>
                    <SoftPressable
                      style={[
                        styles.markBtn,
                        styles.markDone,
                        status === 'DONE' && styles.markBtnActiveDone,
                      ]}
                      onPress={() => void setStatus(item, 'DONE')}
                      disabled={busyRow}
                    >
                      <AppIcon
                        name="checkmark"
                        size={14}
                        color={
                          status === 'DONE' ? colors.chromeInk : colors.link
                        }
                      />
                      <Text
                        style={[
                          styles.markBtnText,
                          status === 'DONE' && styles.markBtnTextActive,
                        ]}
                      >
                        Done
                      </Text>
                    </SoftPressable>
                    <SoftPressable
                      style={[
                        styles.markBtn,
                        styles.markSkip,
                        status === 'SKIPPED' && styles.markBtnActiveSkip,
                      ]}
                      onPress={() => void setStatus(item, 'SKIPPED')}
                      disabled={busyRow}
                    >
                      <AppIcon
                        name="close"
                        size={14}
                        color={
                          status === 'SKIPPED'
                            ? colors.chromeInk
                            : colors.danger
                        }
                      />
                      <Text
                        style={[
                          styles.markBtnTextSkip,
                          status === 'SKIPPED' && styles.markBtnTextActive,
                        ]}
                      >
                        Skipped
                      </Text>
                    </SoftPressable>
                    {status ? (
                      <Pressable
                        onPress={() => void clearStatus(item)}
                        hitSlop={8}
                        disabled={busyRow}
                      >
                        <Text style={styles.clearMark}>Clear</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : item.dueToday && isToday && !timePassed ? (
                  <Text style={styles.waitHint}>
                    Mark after {formatTime(timeToDate(item.timeLocal))}
                  </Text>
                ) : null}
              </Pressable>
              {isToday ? (
                <Pressable
                  onPress={() => void removeRow(item)}
                  hitSlop={10}
                  accessibilityLabel="Delete event"
                >
                  <AppIcon name="trash-outline" size={20} color={colors.danger} />
                </Pressable>
              ) : null}
            </View>
          );
        }}
      />

      {isToday ? (
        <View style={styles.bottomBar}>
          <SoftPressable style={styles.addBtn} onPress={openCreate}>
            <AppIcon
              name="add-circle-outline"
              size={20}
              color={colors.chromeInk}
            />
            <Text style={styles.addBtnText}>Add Event</Text>
          </SoftPressable>
        </View>
      ) : null}
      </View>

      <DayPlannerHistoryModal
        visible={historyOpen}
        selectedDay={selectedDay}
        onSelectDay={setSelectedDay}
        onClose={() => setHistoryOpen(false)}
      />

      <Modal
        visible={!!editor}
        transparent
        animationType="fade"
        onRequestClose={() => setEditor(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setEditor(null)}>
          <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
            <ScrollView
              contentContainerStyle={styles.modalScrollContent}
              keyboardShouldPersistTaps="handled"
            >
              <Text style={styles.modalTitle}>
                {editor?.id ? 'Edit Event' : 'New Event'}
              </Text>
              <TextInput
                style={styles.input}
                placeholder="What to do"
                placeholderTextColor={colors.textDim}
                value={editor?.title ?? ''}
                onChangeText={(title) =>
                  setEditor((prev) => (prev ? { ...prev, title } : prev))
                }
                maxLength={80}
              />
              <SoftPressable
                style={styles.timeBtn}
                onPress={() => setShowPicker(true)}
              >
                <AppIcon name="alarm-outline" size={18} color={colors.icon} />
                <Text style={styles.timeBtnText}>
                  {editor
                    ? formatTime(timeToDate(editor.timeLocal))
                    : formatTime(timeToDate('08:00'))}
                </Text>
              </SoftPressable>
              {showPicker && editor ? (
                <DateTimePicker
                  value={timeToDate(editor.timeLocal)}
                  mode="time"
                  is24Hour={use24Hour}
                  display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                  onChange={(_e, date) => {
                    if (Platform.OS === 'android') setShowPicker(false);
                    if (!date) return;
                    setEditor((prev) =>
                      prev
                        ? {
                            ...prev,
                            timeLocal: formatTimeLocal(
                              date.getHours(),
                              date.getMinutes(),
                            ),
                          }
                        : prev,
                    );
                  }}
                />
              ) : null}

              <SoftPressable
                style={styles.timeBtn}
                onPress={() => setShowDatePicker(true)}
              >
                <AppIcon name="flag-outline" size={18} color={colors.icon} />
                <Text style={styles.timeBtnText}>
                  Starts {editor ? formatDate(dayToDate(editor.startDate)) : ''}
                </Text>
              </SoftPressable>
              {showDatePicker && editor ? (
                <DateTimePicker
                  value={dayToDate(editor.startDate)}
                  mode="date"
                  display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                  onChange={(_e, date) => {
                    if (Platform.OS === 'android') setShowDatePicker(false);
                    if (!date) return;
                    setEditor((prev) =>
                      prev ? { ...prev, startDate: localDay(date) } : prev,
                    );
                  }}
                />
              ) : null}

              <View style={styles.repeatSection}>
                <Text style={styles.switchLabel}>Repeat</Text>
                <View style={styles.repeatPresetRow}>
                  {(
                    [
                      { label: 'Every day', days: ALL_DAYS },
                      { label: 'Weekdays', days: WEEKDAYS },
                    ] as const
                  ).map((preset) => {
                    const active = sameDaySet(
                      editor?.daysOfWeek ?? [],
                      preset.days,
                    );
                    return (
                      <SoftPressable
                        key={preset.label}
                        style={[
                          styles.presetChip,
                          active && styles.presetChipActive,
                        ]}
                        onPress={() =>
                          setEditor((prev) =>
                            prev
                              ? { ...prev, daysOfWeek: [...preset.days] }
                              : prev,
                          )
                        }
                      >
                        <Text
                          style={[
                            styles.presetChipText,
                            active && styles.presetChipTextActive,
                          ]}
                        >
                          {preset.label}
                        </Text>
                      </SoftPressable>
                    );
                  })}
                  <SoftPressable
                    style={[
                      styles.presetChip,
                      !sameDaySet(editor?.daysOfWeek ?? [], ALL_DAYS) &&
                        !sameDaySet(editor?.daysOfWeek ?? [], WEEKDAYS) &&
                        styles.presetChipActive,
                    ]}
                    onPress={() =>
                      setEditor((prev) => {
                        if (!prev) return prev;
                        const isPreset =
                          sameDaySet(prev.daysOfWeek, ALL_DAYS) ||
                          sameDaySet(prev.daysOfWeek, WEEKDAYS);
                        return isPreset
                          ? { ...prev, daysOfWeek: [new Date().getDay()] }
                          : prev;
                      })
                    }
                  >
                    <Text
                      style={[
                        styles.presetChipText,
                        !sameDaySet(editor?.daysOfWeek ?? [], ALL_DAYS) &&
                          !sameDaySet(editor?.daysOfWeek ?? [], WEEKDAYS) &&
                          styles.presetChipTextActive,
                      ]}
                    >
                      Custom
                    </Text>
                  </SoftPressable>
                </View>
                <View style={styles.weekdayRow}>
                  {WEEKDAY_CHIP_LABELS.map((label, idx) => {
                    const active = (editor?.daysOfWeek ?? []).includes(idx);
                    return (
                      <Pressable
                        key={idx}
                        style={[
                          styles.weekdayChip,
                          active && styles.weekdayChipActive,
                        ]}
                        onPress={() =>
                          setEditor((prev) => {
                            if (!prev) return prev;
                            const has = prev.daysOfWeek.includes(idx);
                            const next = has
                              ? prev.daysOfWeek.filter((d) => d !== idx)
                              : [...prev.daysOfWeek, idx];
                            // Always keep at least one day selected.
                            return next.length
                              ? { ...prev, daysOfWeek: next }
                              : prev;
                          })
                        }
                      >
                        <Text
                          style={[
                            styles.weekdayChipText,
                            active && styles.weekdayChipTextActive,
                          ]}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>Alarm</Text>
                <Switch
                  value={editor?.alarmEnabled ?? true}
                  onValueChange={(alarmEnabled) =>
                    setEditor((prev) => (prev ? { ...prev, alarmEnabled } : prev))
                  }
                  trackColor={{
                    false: colors.border,
                    true: colors.link,
                  }}
                />
              </View>
              <View style={styles.modalActions}>
                <SoftPressable
                  style={styles.cancelBtn}
                  onPress={() => setEditor(null)}
                >
                  <Text style={styles.cancelText}>Cancel</Text>
                </SoftPressable>
                <SoftPressable
                  style={styles.saveBtn}
                  onPress={() => void saveEditor()}
                  disabled={busy}
                >
                  <Text style={styles.saveText}>
                    {busy ? 'Saving…' : 'Save'}
                  </Text>
                </SoftPressable>
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}

function makeStyles(c: ThemeColors) {
  return {
    center: {
      flex: 1,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
    },
    screenBody: {
      flex: 1,
    },
    list: {
      padding: 16,
      paddingBottom: 24,
      gap: 10,
      flexGrow: 1,
    },
    headerBlock: {
      gap: 12,
      marginBottom: 8,
    },
    toolbar: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'space-between' as const,
      gap: 10,
    },
    filterRow: {
      flexDirection: 'row' as const,
      flexWrap: 'wrap' as const,
      gap: 8,
      flex: 1,
    },
    filterChip: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    filterChipActive: {
      backgroundColor: c.chrome,
      borderColor: c.chrome,
    },
    filterChipText: {
      color: c.textMuted,
      fontSize: 13,
      fontWeight: '600' as const,
    },
    filterChipTextActive: {
      color: c.chromeInk,
    },
    toolbarBtn: {
      padding: 8,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    bottomBar: {
      paddingHorizontal: 16,
      paddingTop: 8,
      paddingBottom: 12,
      borderTopWidth: 1,
      borderTopColor: c.border,
      backgroundColor: c.bg,
    },
    dayNav: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'space-between' as const,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 12,
      paddingVertical: 8,
      paddingHorizontal: 4,
    },
    dayNavBtn: {
      padding: 10,
    },
    dayNavBtnForward: {
      transform: [{ scaleX: -1 }],
    },
    dayNavBtnDisabled: {
      opacity: 0.35,
    },
    dayNavCenter: {
      flex: 1,
      alignItems: 'center' as const,
      gap: 2,
    },
    dayNavTitle: {
      color: c.text,
      fontSize: 16,
      fontWeight: '700' as const,
      textTransform: 'capitalize' as const,
    },
    dayNavHint: {
      color: c.textDim,
      fontSize: 12,
    },
    summaryRow: {
      paddingHorizontal: 4,
    },
    summaryText: {
      color: c.textMuted,
      fontSize: 13,
    },
    banner: {
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 12,
      padding: 14,
      gap: 8,
    },
    bannerTitle: {
      color: c.text,
      fontSize: 16,
      fontWeight: '700' as const,
      textTransform: 'capitalize' as const,
    },
    bannerBody: {
      color: c.textMuted,
      fontSize: 14,
      lineHeight: 20,
    },
    bannerBtn: {
      alignSelf: 'flex-start' as const,
      backgroundColor: c.chrome,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 10,
      marginTop: 4,
    },
    bannerBtnText: {
      color: c.chromeInk,
      fontWeight: '700' as const,
      fontSize: 14,
    },
    addBtn: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      gap: 8,
      alignSelf: 'stretch' as const,
      backgroundColor: c.chrome,
      paddingHorizontal: 14,
      paddingVertical: 14,
      borderRadius: 12,
    },
    addBtnText: {
      color: c.chromeInk,
      fontWeight: '700' as const,
      fontSize: 15,
    },
    empty: {
      color: c.textMuted,
      textAlign: 'center' as const,
      marginTop: 40,
      fontSize: 15,
      lineHeight: 22,
    },
    row: {
      flexDirection: 'row' as const,
      alignItems: 'flex-start' as const,
      gap: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 12,
      paddingVertical: 12,
      paddingHorizontal: 12,
      marginBottom: 10,
    },
    statusBadge: {
      paddingTop: 2,
      width: 28,
      alignItems: 'center' as const,
    },
    rowBody: {
      flex: 1,
      gap: 4,
    },
    rowTitle: {
      color: c.text,
      fontSize: 16,
      fontWeight: '600' as const,
    },
    rowTitleDone: {
      textDecorationLine: 'line-through' as const,
      color: c.textMuted,
    },
    rowTitleSkipped: {
      color: c.danger,
    },
    rowMeta: {
      color: c.textDim,
      fontSize: 13,
    },
    rowNotDue: {
      opacity: 0.55,
    },
    markRow: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      flexWrap: 'wrap' as const,
      gap: 8,
      marginTop: 8,
    },
    markBtn: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      borderWidth: 1,
    },
    markDone: {
      borderColor: c.link,
    },
    markSkip: {
      borderColor: c.danger,
    },
    markBtnActiveDone: {
      backgroundColor: c.link,
      borderColor: c.link,
    },
    markBtnActiveSkip: {
      backgroundColor: c.danger,
      borderColor: c.danger,
    },
    markBtnText: {
      color: c.link,
      fontSize: 13,
      fontWeight: '700' as const,
    },
    markBtnTextSkip: {
      color: c.danger,
      fontSize: 13,
      fontWeight: '700' as const,
    },
    markBtnTextActive: {
      color: c.chromeInk,
    },
    clearMark: {
      color: c.textDim,
      fontSize: 13,
      fontWeight: '600' as const,
      paddingHorizontal: 4,
    },
    waitHint: {
      color: c.textDim,
      fontSize: 12,
      marginTop: 6,
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.55)',
      justifyContent: 'center' as const,
      padding: 20,
    },
    modalCard: {
      backgroundColor: c.bg,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border,
      padding: 16,
      maxHeight: '90%' as const,
    },
    modalScrollContent: {
      gap: 12,
    },
    modalTitle: {
      color: c.text,
      fontSize: 18,
      fontWeight: '700' as const,
      textTransform: 'capitalize' as const,
    },
    input: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: c.text,
      fontSize: 16,
    },
    timeBtn: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 8,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 12,
    },
    timeBtnText: {
      color: c.text,
      fontSize: 16,
      fontWeight: '600' as const,
    },
    switchRow: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'space-between' as const,
    },
    switchLabel: {
      color: c.text,
      fontSize: 15,
      fontWeight: '600' as const,
    },
    repeatSection: {
      gap: 8,
    },
    repeatPresetRow: {
      flexDirection: 'row' as const,
      flexWrap: 'wrap' as const,
      gap: 8,
    },
    presetChip: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
    },
    presetChipActive: {
      borderColor: c.chrome,
      backgroundColor: c.chrome,
    },
    presetChipText: {
      color: c.textMuted,
      fontSize: 13,
      fontWeight: '600' as const,
    },
    presetChipTextActive: {
      color: c.chromeInk,
    },
    weekdayRow: {
      flexDirection: 'row' as const,
      gap: 6,
    },
    weekdayChip: {
      width: 34,
      height: 34,
      borderRadius: 17,
      borderWidth: 1,
      borderColor: c.border,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
    },
    weekdayChipActive: {
      borderColor: c.link,
      backgroundColor: c.link,
    },
    weekdayChipText: {
      color: c.textMuted,
      fontSize: 13,
      fontWeight: '700' as const,
    },
    weekdayChipTextActive: {
      color: c.chromeInk,
    },
    modalActions: {
      flexDirection: 'row' as const,
      justifyContent: 'flex-end' as const,
      gap: 10,
      marginTop: 4,
    },
    cancelBtn: {
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
    },
    cancelText: {
      color: c.textMuted,
      fontWeight: '600' as const,
    },
    saveBtn: {
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 10,
      backgroundColor: c.chrome,
    },
    saveText: {
      color: c.chromeInk,
      fontWeight: '700' as const,
    },
  };
}
