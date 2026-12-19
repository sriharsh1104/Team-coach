import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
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

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const WEEKEND = [0, 6];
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
  if (sameDaySet(days, ALL_DAYS)) return 'Whole week';
  if (sameDaySet(days, WEEKEND)) return 'Weekend';
  return [...days].sort().map((d) => WEEKDAY_NAMES[d]).join(', ');
}

function repeatPreset(days: number[]): 'week' | 'weekend' | 'custom' {
  if (sameDaySet(days, ALL_DAYS)) return 'week';
  if (sameDaySet(days, WEEKEND)) return 'weekend';
  return 'custom';
}

/**
 * Day planner — events with an optional alarm and a time, repeating on the
 * whole week, the weekend, or custom days. Each day has a checklist:
 * marked means done, unmarked means not done, and that mark is saved.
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
    /** null until the add form answers the alarm question. */
    alarmEnabled: boolean | null;
    daysOfWeek: number[];
    startDate: string;
  }>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  /** Soft list busy — never blank the chrome when flipping days. */
  const [listBusy, setListBusy] = useState(false);

  const isToday = selectedDay === today;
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
      setListBusy(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      // First open only: full spinner. Day flips keep header + swap list data.
      if (rows.length === 0) setLoading(true);
      else setListBusy(true);
      void refresh(selectedDay);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- rows.length gate only
    }, [refresh, selectedDay]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await refresh(selectedDay);
    setRefreshing(false);
  };

  const toggleMark = async (row: RoutineRow) => {
    if (!row.dueToday) return;
    if (isFuture) {
      emitToast('Cannot mark future days');
      return;
    }
    setMarkingId(row.id);
    try {
      if (row.statusToday === 'DONE') {
        await uncompleteRoutine(row.id, selectedDay);
      } else {
        await completeRoutine(row.id, selectedDay, 'DONE');
      }
      await refresh(selectedDay);
    } catch {
      emitToast('Could not update event');
    } finally {
      setMarkingId(null);
    }
  };

  const openCreate = () => {
    setEditor({
      title: '',
      timeLocal: '08:00',
      alarmEnabled: null,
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
    if (editor.alarmEnabled == null) {
      emitToast('Choose whether to set an alarm');
      return;
    }
    if (editor.daysOfWeek.length === 0) {
      emitToast('Pick at least one day');
      return;
    }
    const alarmEnabled = editor.alarmEnabled;
    setBusy(true);
    try {
      if (editor.id) {
        await updateRoutine(editor.id, {
          title,
          timeLocal: editor.timeLocal,
          alarmEnabled,
          daysOfWeek: editor.daysOfWeek,
          startDate: editor.startDate,
        });
      } else {
        await createRoutine({
          title,
          timeLocal: editor.timeLocal,
          alarmEnabled,
          daysOfWeek: editor.daysOfWeek,
          startDate: editor.startDate,
        });
      }
      const enabledAlarm = alarmEnabled;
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
  const markedCount = dueRows.filter((r) => r.statusToday === 'DONE').length;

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
        data={dueRows}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        style={listBusy ? styles.listBusy : undefined}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.chrome}
          />
        }
        ListHeaderComponent={
          <View style={styles.headerBlock}>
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
                onPress={() => setHistoryOpen(true)}
                style={styles.dayNavCenter}
                accessibilityLabel="Open calendar"
              >
                <Text style={styles.dayNavTitle}>{dayLabel}</Text>
                <Text style={styles.dayNavHint}>Tap for calendar</Text>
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
              <Pressable
                onPress={() => setHistoryOpen(true)}
                hitSlop={10}
                accessibilityLabel="Open calendar"
                style={styles.toolbarBtn}
              >
                <AppIcon
                  name="calendar-outline"
                  size={20}
                  color={colors.icon}
                />
              </Pressable>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.sectionTitle}>Checklist</Text>
              <Text style={styles.summaryText}>
                {dueRows.length === 0
                  ? 'Nothing to mark for this day'
                  : `${markedCount} of ${dueRows.length} marked`}
              </Text>
            </View>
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
              ? 'No events for today. Add one, then check it off here.'
              : 'No events for this day.'}
          </Text>
        }
        renderItem={({ item }) => {
          const marked = item.statusToday === 'DONE';
          const busyRow = markingId === item.id;

          return (
            <View style={[styles.row, busyRow && styles.rowBusy]}>
              <Pressable
                style={styles.checkHit}
                onPress={() => void toggleMark(item)}
                disabled={busyRow}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: marked }}
                accessibilityLabel={
                  marked ? `${item.title}, marked` : `${item.title}, not marked`
                }
              >
                <View style={[styles.checkbox, marked && styles.checkboxOn]}>
                  {marked ? (
                    <AppIcon
                      name="checkmark"
                      size={16}
                      color={colors.chromeInk}
                    />
                  ) : null}
                </View>
                <View style={styles.rowBody}>
                  <Text
                    style={[styles.rowTitle, marked && styles.rowTitleDone]}
                    numberOfLines={2}
                  >
                    {item.title}
                  </Text>
                  <Text style={styles.rowMeta}>
                    {formatTime(timeToDate(item.timeLocal))}
                    {item.alarmEnabled ? ' · Alarm on' : ' · Alarm off'}
                    {' · '}
                    {daysOfWeekLabel(item.daysOfWeek)}
                  </Text>
                </View>
              </Pressable>
              <Pressable
                onPress={() => openEdit(item)}
                hitSlop={10}
                accessibilityLabel="Edit event"
                style={styles.iconBtn}
              >
                <AppIcon name="pencil-outline" size={18} color={colors.icon} />
              </Pressable>
              {isToday ? (
                <Pressable
                  onPress={() => void removeRow(item)}
                  hitSlop={10}
                  accessibilityLabel="Delete event"
                  style={styles.iconBtn}
                >
                  <AppIcon name="trash-outline" size={20} color={colors.danger} />
                </Pressable>
              ) : null}
            </View>
          );
        }}
      />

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
        statusBarTranslucent
        presentationStyle="overFullScreen"
        onRequestClose={() => {
          setEditor(null);
          setShowPicker(false);
          setShowDatePicker(false);
        }}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={styles.modalDismiss}
            onPress={() => {
              setEditor(null);
              setShowPicker(false);
              setShowDatePicker(false);
            }}
          />
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editor?.id ? 'Edit Event' : 'New Event'}
              </Text>
              <Pressable
                onPress={() => {
                  setEditor(null);
                  setShowPicker(false);
                  setShowDatePicker(false);
                }}
                hitSlop={12}
                accessibilityLabel="Close"
              >
                <AppIcon name="close" size={22} color={colors.icon} />
              </Pressable>
            </View>
            <ScrollView
              contentContainerStyle={styles.modalScrollContent}
              keyboardShouldPersistTaps="handled"
            >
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

              <View style={styles.repeatSection}>
                <Text style={styles.switchLabel}>Set an alarm?</Text>
                <View style={styles.repeatPresetRow}>
                  {(
                    [
                      { label: 'Yes', value: true },
                      { label: 'No', value: false },
                    ] as const
                  ).map((choice) => {
                    const active = editor?.alarmEnabled === choice.value;
                    return (
                      <SoftPressable
                        key={choice.label}
                        style={[
                          styles.presetChip,
                          active && styles.presetChipActive,
                        ]}
                        onPress={() =>
                          setEditor((prev) =>
                            prev
                              ? { ...prev, alarmEnabled: choice.value }
                              : prev,
                          )
                        }
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                      >
                        <Text
                          style={[
                            styles.presetChipText,
                            active && styles.presetChipTextActive,
                          ]}
                        >
                          {choice.label}
                        </Text>
                      </SoftPressable>
                    );
                  })}
                </View>
                <Text style={styles.fieldHint}>
                  {editor?.alarmEnabled == null
                    ? 'Choose yes or no. The time below is always saved.'
                    : editor.alarmEnabled
                      ? 'The phone will ring at this time on the days you pick.'
                      : 'No ring. You can still check it off each day.'}
                </Text>
              </View>

              <View style={styles.repeatSection}>
                <Text style={styles.switchLabel}>Time</Text>
                <SoftPressable
                  style={styles.timeBtn}
                  onPress={() => {
                    setShowDatePicker(false);
                    setShowPicker(true);
                  }}
                >
                  <AppIcon name="alarm-outline" size={18} color={colors.icon} />
                  <Text style={styles.timeBtnText}>
                    {editor
                      ? formatTime(timeToDate(editor.timeLocal))
                      : formatTime(timeToDate('08:00'))}
                  </Text>
                </SoftPressable>
              </View>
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

              <View style={styles.repeatSection}>
                <Text style={styles.switchLabel}>Which days</Text>
                <View style={styles.repeatPresetRow}>
                  {(
                    [
                      { label: 'Whole week', days: ALL_DAYS, key: 'week' as const },
                      { label: 'Weekend', days: WEEKEND, key: 'weekend' as const },
                    ]
                  ).map((preset) => {
                    const active =
                      repeatPreset(editor?.daysOfWeek ?? []) === preset.key;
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
                      repeatPreset(editor?.daysOfWeek ?? []) === 'custom' &&
                        styles.presetChipActive,
                    ]}
                    onPress={() =>
                      setEditor((prev) => {
                        if (!prev) return prev;
                        if (repeatPreset(prev.daysOfWeek) === 'custom') return prev;
                        return { ...prev, daysOfWeek: [new Date().getDay()] };
                      })
                    }
                  >
                    <Text
                      style={[
                        styles.presetChipText,
                        repeatPreset(editor?.daysOfWeek ?? []) === 'custom' &&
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
                            return next.length
                              ? { ...prev, daysOfWeek: next }
                              : prev;
                          })
                        }
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: active }}
                        accessibilityLabel={WEEKDAY_NAMES[idx]}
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

              <SoftPressable
                style={styles.timeBtn}
                onPress={() => {
                  setShowPicker(false);
                  setShowDatePicker(true);
                }}
              >
                <AppIcon name="calendar-outline" size={18} color={colors.icon} />
                <Text style={styles.timeBtnText}>
                  Starts {editor ? formatDate(dayToDate(editor.startDate)) : ''}
                </Text>
              </SoftPressable>
              {showDatePicker && editor ? (
                <DateTimePicker
                  value={dayToDate(editor.startDate)}
                  mode="date"
                  display={Platform.OS === 'ios' ? 'inline' : 'calendar'}
                  onChange={(_e, date) => {
                    if (Platform.OS === 'android') setShowDatePicker(false);
                    if (!date) return;
                    setEditor((prev) =>
                      prev ? { ...prev, startDate: localDay(date) } : prev,
                    );
                  }}
                />
              ) : null}
              <View style={styles.modalActions}>
                <SoftPressable
                  style={styles.cancelBtn}
                  onPress={() => {
                    setEditor(null);
                    setShowPicker(false);
                    setShowDatePicker(false);
                  }}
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
          </View>
        </View>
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
    listBusy: {
      opacity: 0.55,
    },
    headerBlock: {
      gap: 12,
      marginBottom: 8,
    },
    toolbarBtn: {
      padding: 8,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.glassFill,
      marginRight: 4,
    },
    bottomBar: {
      paddingHorizontal: 16,
      paddingTop: 8,
      paddingBottom: 12,
      borderTopWidth: 1,
      borderTopColor: c.border,
      backgroundColor: c.glassFill,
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
      gap: 2,
    },
    sectionTitle: {
      color: c.text,
      fontSize: 16,
      fontWeight: '700' as const,
      textTransform: 'capitalize' as const,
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
      alignItems: 'center' as const,
      gap: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 12,
      paddingVertical: 12,
      paddingHorizontal: 12,
      marginBottom: 10,
    },
    rowBusy: {
      opacity: 0.55,
    },
    checkHit: {
      flex: 1,
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 10,
    },
    checkbox: {
      width: 28,
      height: 28,
      borderRadius: 8,
      borderWidth: 2,
      borderColor: c.border,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
    },
    checkboxOn: {
      backgroundColor: c.link,
      borderColor: c.link,
    },
    iconBtn: {
      padding: 4,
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
    rowMeta: {
      color: c.textDim,
      fontSize: 13,
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.62)',
      justifyContent: 'center' as const,
      padding: 20,
    },
    modalDismiss: {
      ...({ position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 }),
    },
    modalCard: {
      backgroundColor: c.glassFillStrong,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border,
      padding: 16,
      maxHeight: '90%' as const,
      zIndex: 1,
    },
    modalHeader: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'space-between' as const,
      marginBottom: 12,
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
    switchLabel: {
      color: c.text,
      fontSize: 15,
      fontWeight: '600' as const,
    },
    fieldHint: {
      color: c.textDim,
      fontSize: 13,
      lineHeight: 18,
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
