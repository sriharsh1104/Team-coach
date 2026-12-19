import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import {
  getHealthToday,
  HealthToday,
  listStepBadges,
  localDay,
  StepBadge,
  updateHealthGoals,
  upsertHealthDay,
} from '../../api/tracker';
import { Screen } from '../../brand/Screen';
import { ThemeColors } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { AppIcon, AppIconName } from '../../ui/AppIcon';
import { SoftPressable } from '../../ui/SoftPressable';
import { emitToast } from '../../ui/toastBus';
import { useDateTimeFormat } from '../../datetime/DateTimeFormatContext';
import {
  isPhoneStepCounterAvailable,
  readPhoneTodaySteps,
  requestActivityRecognition,
} from '../../tracker/phoneSteps';
import { getStepDeviceId } from '../../tracker/stepDevice';
import {
  HEIGHT_CM_MAX,
  HEIGHT_CM_MIN,
  WEIGHT_KG_MAX,
  WEIGHT_KG_MIN,
  parseDecimal,
  previewBmi,
} from '../../tracker/bodyPreview';
import { BodyInsights, BodySetupCard, categoryTint } from './BodyInsights';
import { HealthHistoryModal } from './HealthHistoryPanel';

const BADGE_MILESTONES: { value: number; label: string }[] = [
  { value: 7, label: '7 Days' },
  { value: 30, label: '30 Days' },
  { value: 90, label: '3 Months' },
  { value: 180, label: '6 Months' },
  { value: 365, label: '1 Year' },
];

function ProgressBar({
  value,
  max,
  color,
  track,
}: {
  value: number;
  max: number;
  color: string;
  track: string;
}) {
  const pct = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <View style={[barStyles.barTrack, { backgroundColor: track }]}>
      <View
        style={[
          barStyles.barFill,
          { width: `${Math.round(pct * 100)}%`, backgroundColor: color },
        ]}
      />
    </View>
  );
}

function CardHeader({
  icon,
  label,
  tint,
}: {
  icon: AppIconName;
  label: string;
  tint: string;
}) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.cardHeaderRow}>
      <View style={[styles.iconCircle, { backgroundColor: tint }]}>
        <AppIcon name={icon} size={16} color="#fff" />
      </View>
      <Text style={styles.cardLabel}>{label}</Text>
    </View>
  );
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

/** Personal Health tracker — phone step sensor only. */
export function HealthScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { formatDate } = useDateTimeFormat();
  const today = localDay();
  const [selectedDay, setSelectedDay] = useState(today);
  const [data, setData] = useState<HealthToday | null>(null);
  const [phoneOk, setPhoneOk] = useState(false);
  const [loading, setLoading] = useState(true);
  const [listBusy, setListBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [enablingPhone, setEnablingPhone] = useState(false);
  const [badges, setBadges] = useState<StepBadge[]>([]);
  const [stepGoalInput, setStepGoalInput] = useState('');
  const [weightInput, setWeightInput] = useState('');
  const [heightInput, setHeightInput] = useState('');
  const [savingGoals, setSavingGoals] = useState(false);
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  // Ref so async refresh / AppState can skip UI thrash without rebinding.
  const goalModalOpenRef = useRef(false);
  goalModalOpenRef.current = goalModalOpen;

  const isToday = selectedDay === today;

  const loadBadges = useCallback(async () => {
    try {
      setBadges(await listStepBadges());
    } catch {
      // best-effort — badges are a nice-to-have, never block the main screen
    }
  }, []);

  const refresh = useCallback(async (day: string) => {
    const viewingToday = day === localDay();
    const editingGoals = goalModalOpenRef.current;
    let steps: number | null = null;

    if (viewingToday) {
      const phoneSteps = await readPhoneTodaySteps();
      if (phoneSteps != null) {
        steps = phoneSteps;
        setPhoneOk(true);
      } else {
        setPhoneOk(false);
      }
    }

    try {
      let row: HealthToday;

      if (viewingToday && steps != null) {
        // Don't flip "Syncing…" / dim the list while Edit Goals is open —
        // those state toggles remount the transparent Modal and look like flicker.
        if (!editingGoals) setSyncing(true);
        const deviceId = await getStepDeviceId();
        // Every phone reports its own today total; backend merges (sum when
        // walks differ, ~max when both phones were in the same pocket).
        row = await upsertHealthDay({ day, steps, source: deviceId });
      } else {
        row = await getHealthToday(day);
      }

      // While Edit Goals is open, skip setData too — BodyInsights / progress
      // bars re-animating behind a transparent Modal reads as screen flicker.
      if (!goalModalOpenRef.current) {
        setData(row);
        setStepGoalInput(String(row.stepGoal));
        setWeightInput(row.weightKg != null ? String(row.weightKg) : '');
        setHeightInput(row.heightCm != null ? String(row.heightCm) : '');
      }
    } catch {
      emitToast('Could not load health data');
    } finally {
      setSyncing(false);
      setLoading(false);
      setListBusy(false);
    }
  }, []);

  const openGoalModal = () => {
    if (!isToday) {
      emitToast('Goals can only be edited for today');
      return;
    }
    if (data) {
      setStepGoalInput(String(data.stepGoal));
      setWeightInput(data.weightKg != null ? String(data.weightKg) : '');
      setHeightInput(data.heightCm != null ? String(data.heightCm) : '');
    }
    setGoalModalOpen(true);
  };

  const saveGoals = async () => {
    const stepGoal = Number(stepGoalInput);
    if (!Number.isFinite(stepGoal) || stepGoal < 1000 || stepGoal > 100000) {
      emitToast('Step goal should be between 1,000 and 100,000');
      return;
    }
    let weightKg: number | undefined;
    if (weightInput.trim()) {
      const w = parseDecimal(weightInput);
      if (w == null || w < WEIGHT_KG_MIN || w > WEIGHT_KG_MAX) {
        emitToast(`Weight should be between ${WEIGHT_KG_MIN} and ${WEIGHT_KG_MAX} kg`);
        return;
      }
      weightKg = w;
    }
    let heightCm: number | undefined;
    if (heightInput.trim()) {
      const h = parseDecimal(heightInput);
      if (h == null || h < HEIGHT_CM_MIN || h > HEIGHT_CM_MAX) {
        emitToast(`Height should be between ${HEIGHT_CM_MIN} and ${HEIGHT_CM_MAX} cm`);
        return;
      }
      heightCm = h;
    }
    setSavingGoals(true);
    try {
      await updateHealthGoals({ stepGoal, weightKg, heightCm });
      emitToast(
        weightKg != null && heightCm != null ? 'Saved · plan updated' : 'Goal updated',
      );
      goalModalOpenRef.current = false;
      setGoalModalOpen(false);
      await refresh(selectedDay);
    } catch {
      emitToast('Could not update your goal');
    } finally {
      setSavingGoals(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      // Modal open: skip — Android focus blips while typing would otherwise
      // re-fetch, dim the ScrollView (contentBusy), and re-flash the sheet.
      if (goalModalOpenRef.current) return;
      if (!data) setLoading(true);
      else setListBusy(true);
      void refresh(selectedDay);
      void loadBadges();
      // eslint-disable-next-line react-hooks/exhaustive-deps -- data gate only
    }, [refresh, loadBadges, selectedDay]),
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (
        next === 'active' &&
        selectedDay === localDay() &&
        !goalModalOpenRef.current
      ) {
        void refresh(selectedDay);
      }
    });
    return () => sub.remove();
  }, [refresh, selectedDay]);

  const onRefresh = async () => {
    setRefreshing(true);
    await refresh(selectedDay);
    setRefreshing(false);
  };

  const enablePhoneSteps = async () => {
    if (!isPhoneStepCounterAvailable()) {
      emitToast('This phone has no step sensor');
      return;
    }
    setEnablingPhone(true);
    try {
      const granted = await requestActivityRecognition();
      if (!granted) {
        emitToast('Allow Physical activity / Steps to read today’s count');
        return;
      }
      const n = await readPhoneTodaySteps();
      if (n == null) {
        emitToast('Could not read steps yet — walk a bit and pull to refresh');
        return;
      }
      emitToast(`Phone steps connected · ${n.toLocaleString()} today`);
      setListBusy(true);
      await refresh(localDay());
    } finally {
      setEnablingPhone(false);
    }
  };

  if (loading && !data) {
    return (
      <Screen padBottom={false}>
        <View style={styles.center}>
          <ActivityIndicator color={colors.chrome} />
        </View>
      </Screen>
    );
  }

  const steps = data?.steps ?? 0;
  const stepGoal = data?.stepGoal ?? 10000;
  const stepsLeft = data?.stepsRemaining ?? Math.max(0, stepGoal - steps);
  const stepsDone = stepsLeft <= 0;
  const heartPoints = data?.heartPoints ?? 0;
  const heartGoal = data?.heartGoal ?? 40;
  const heartLeft = data?.heartRemaining ?? Math.max(0, heartGoal - heartPoints);
  const streakTint = '#f59e0b';
  const bmiPreview = previewBmi(heightInput, weightInput);
  const dayLabel = isToday
    ? 'Today'
    : selectedDay === shiftDay(today, -1)
      ? 'Yesterday'
      : formatDate(dayToDate(selectedDay));

  return (
    <Screen padBottom={false}>
      <ScrollView
        contentContainerStyle={styles.content}
        style={listBusy && !goalModalOpen ? styles.contentBusy : undefined}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.chrome}
          />
        }
      >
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
              if (selectedDay < today) {
                setSelectedDay((d) => shiftDay(d, 1));
              }
            }}
            hitSlop={12}
            accessibilityLabel="Next day"
            style={[
              styles.dayNavBtn,
              styles.dayNavBtnForward,
              isToday && styles.dayNavBtnDisabled,
            ]}
            disabled={isToday}
          >
            <AppIcon
              name="chevron-back"
              size={22}
              color={isToday ? colors.border : colors.icon}
            />
          </Pressable>
          <Pressable
            onPress={() => setHistoryOpen(true)}
            hitSlop={10}
            accessibilityLabel="Open calendar"
            style={styles.toolbarBtn}
          >
            <AppIcon name="calendar-outline" size={20} color={colors.icon} />
          </Pressable>
          {isToday ? (
            <Pressable
              onPress={openGoalModal}
              hitSlop={10}
              accessibilityLabel="Edit goals"
              style={styles.toolbarBtn}
            >
              <AppIcon name="pencil-outline" size={20} color={colors.icon} />
            </Pressable>
          ) : null}
        </View>

        {isToday && !phoneOk ? (
          <View style={styles.banner}>
            <View style={styles.bannerHeaderRow}>
              <AppIcon
                name="phone-portrait-outline"
                size={18}
                color={colors.text}
              />
              <Text style={styles.bannerTitle}>Read Phone Steps</Text>
            </View>
            <Text style={styles.bannerBody}>
              Sacred phone ke apne step sensor se aaj ka count padhega. Sirf
              Physical activity / Steps permission allow karo.
            </Text>
            <SoftPressable
              style={[styles.bannerBtn, enablingPhone && styles.btnDisabled]}
              onPress={() => void enablePhoneSteps()}
              disabled={enablingPhone}
            >
              <Text style={styles.bannerBtnText}>
                {enablingPhone ? 'Enabling…' : 'Enable Phone Steps'}
              </Text>
            </SoftPressable>
          </View>
        ) : isToday && phoneOk ? (
          <View style={styles.readyPill}>
            <AppIcon
              name="checkmark-circle"
              size={14}
              color={colors.textMuted}
            />
            <Text style={styles.readyText}>
              Phone sensor — multi-device totals merge on your account
            </Text>
          </View>
        ) : (
          <View style={styles.readyPill}>
            <AppIcon name="calendar-outline" size={14} color={colors.textMuted} />
            <Text style={styles.readyText}>
              Viewing a past day — pull to refresh that day’s saved totals
            </Text>
          </View>
        )}

        <View style={styles.card}>
          <CardHeader
            icon="bar-chart-outline"
            label={isToday ? 'Steps Today' : 'Steps'}
            tint={colors.chrome}
          />
          <Text style={styles.cardValue}>{steps.toLocaleString()}</Text>
          <Text style={styles.cardMeta}>
            Goal {stepGoal.toLocaleString()} ·{' '}
            {stepsDone ? 'goal reached 🎉' : `${stepsLeft.toLocaleString()} left`}
          </Text>
          <ProgressBar
            value={steps}
            max={stepGoal}
            color={stepsDone ? colors.link : colors.chrome}
            track={colors.border}
          />
          <View style={styles.inlineRow}>
            <AppIcon name="zap" size={14} color={colors.textMuted} />
            <Text style={styles.cardMetaInline}>
              {data?.calories != null
                ? `≈ ${data.calories.toLocaleString()} kcal burned today`
                : 'Set your weight (edit icon) to see calories burned'}
            </Text>
          </View>
        </View>

        <View style={styles.card}>
          <CardHeader
            icon="heart-outline"
            label="Heart Points"
            tint={colors.danger}
          />
          <Text style={styles.cardValue}>{heartPoints.toLocaleString()}</Text>
          <Text style={styles.cardMeta}>
            Goal {heartGoal.toLocaleString()} ·{' '}
            {heartLeft <= 0
              ? 'goal reached 🎉'
              : `${heartLeft.toLocaleString()} left`}
          </Text>
          <ProgressBar
            value={heartPoints}
            max={heartGoal}
            color={colors.danger}
            track={colors.border}
          />
          <Text style={styles.cardHint}>
            ~1 heart point per 100 steps (from your phone step count)
          </Text>
        </View>

        {data?.body ? (
          <BodyInsights body={data.body} steps={steps} isToday={isToday} />
        ) : (
          <BodySetupCard
            hasHeight={data?.heightCm != null}
            hasWeight={data?.weightKg != null}
            onAdd={openGoalModal}
          />
        )}

        <View style={styles.card}>
          <CardHeader icon="trophy-outline" label="Streak" tint={streakTint} />
          <Text style={styles.cardValue}>
            {(data?.currentStreak ?? 0).toLocaleString()}{' '}
            {data?.currentStreak === 1 ? 'day' : 'days'}
          </Text>
          <Text style={styles.cardMeta}>
            Best streak {(data?.longestStreak ?? 0).toLocaleString()}{' '}
            {data?.longestStreak === 1 ? 'day' : 'days'}
          </Text>
          <View style={styles.badgeRow}>
            {BADGE_MILESTONES.map((m) => {
              const earned = badges.some((b) => b.milestone === m.value);
              return (
                <View
                  key={m.value}
                  style={[styles.badgeChip, earned && styles.badgeChipEarned]}
                >
                  <AppIcon
                    name={earned ? 'star' : 'star-outline'}
                    size={13}
                    color={earned ? streakTint : colors.textDim}
                  />
                  <Text
                    style={[
                      styles.badgeChipText,
                      earned && styles.badgeChipTextEarned,
                    ]}
                  >
                    {m.label}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>

        <Pressable onPress={onRefresh} disabled={syncing}>
          <Text style={styles.syncLine}>
            {syncing
              ? 'Syncing…'
              : 'Pull to refresh · reads phone steps & updates your account'}
          </Text>
        </Pressable>
      </ScrollView>

      <HealthHistoryModal
        visible={historyOpen}
        selectedDay={selectedDay}
        onSelectDay={setSelectedDay}
        onClose={() => setHistoryOpen(false)}
      />

      <Modal
        visible={goalModalOpen}
        transparent
        // "fade" re-plays on every parent re-render (sync/ping) → visible flicker.
        animationType="none"
        statusBarTranslucent
        presentationStyle="overFullScreen"
        onRequestClose={() => setGoalModalOpen(false)}
      >
        {/*
          Android `behavior="height"` resizes the whole window on every keyboard
          frame and fights the transparent Modal — leave it iOS-only.
        */}
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          enabled={Platform.OS === 'ios'}
        >
          <Pressable
            style={styles.modalDismiss}
            onPress={() => setGoalModalOpen(false)}
          />
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Edit Goals</Text>
              <Pressable
                onPress={() => setGoalModalOpen(false)}
                hitSlop={12}
                accessibilityLabel="Close"
              >
                <AppIcon name="close" size={22} color={colors.icon} />
              </Pressable>
            </View>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.goalFieldLabel}>Daily steps</Text>
              <TextInput
                style={styles.goalInput}
                keyboardType="number-pad"
                value={stepGoalInput}
                onChangeText={setStepGoalInput}
                placeholder="10000"
                placeholderTextColor={colors.textDim}
              />
              <View style={styles.goalFieldRow}>
                <View style={styles.goalFieldCol}>
                  <Text style={styles.goalFieldLabel}>Height (cm)</Text>
                  <TextInput
                    style={styles.goalInput}
                    keyboardType="decimal-pad"
                    value={heightInput}
                    onChangeText={setHeightInput}
                    placeholder="170"
                    placeholderTextColor={colors.textDim}
                    maxLength={5}
                  />
                </View>
                <View style={styles.goalFieldCol}>
                  <Text style={styles.goalFieldLabel}>Weight (kg)</Text>
                  <TextInput
                    style={styles.goalInput}
                    keyboardType="decimal-pad"
                    value={weightInput}
                    onChangeText={setWeightInput}
                    placeholder="70"
                    placeholderTextColor={colors.textDim}
                    maxLength={5}
                  />
                </View>
              </View>
              {bmiPreview ? (
                <View
                  style={[
                    styles.bmiPreview,
                    { borderColor: categoryTint(bmiPreview.category, colors) },
                  ]}
                >
                  <View
                    style={[
                      styles.bmiPreviewDot,
                      {
                        backgroundColor: categoryTint(bmiPreview.category, colors),
                      },
                    ]}
                  />
                  <Text style={styles.bmiPreviewText}>
                    BMI {bmiPreview.bmi.toFixed(1)} · {bmiPreview.label}
                  </Text>
                </View>
              ) : (
                <Text style={styles.modalHint}>
                  Add height and weight to see your BMI, daily protein and an
                  activity plan.
                </Text>
              )}
              <Text style={styles.modalHint}>
                Heart point goal is {heartGoal} (~1 point per 100 steps).
              </Text>
            </ScrollView>
            <View style={styles.modalActions}>
              <SoftPressable
                style={styles.cancelBtn}
                onPress={() => setGoalModalOpen(false)}
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </SoftPressable>
              <SoftPressable
                style={[styles.saveBtn, savingGoals && styles.btnDisabled]}
                onPress={() => void saveGoals()}
                disabled={savingGoals}
              >
                <Text style={styles.saveText}>
                  {savingGoals ? 'Saving…' : 'Save'}
                </Text>
              </SoftPressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </Screen>
  );
}

const barStyles = StyleSheet.create({
  barTrack: {
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
    marginTop: 10,
  },
  barFill: {
    height: '100%',
    borderRadius: 999,
  },
});

function makeStyles(c: ThemeColors) {
  return {
    center: {
      flex: 1,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
    },
    content: {
      padding: 16,
      paddingBottom: 32,
      gap: 12,
    },
    contentBusy: {
      opacity: 0.55,
    },
    dayNav: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 12,
      paddingVertical: 8,
      paddingHorizontal: 4,
      gap: 2,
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
    },
    dayNavHint: {
      color: c.textDim,
      fontSize: 12,
    },
    toolbarBtn: {
      padding: 8,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      marginRight: 4,
    },
    banner: {
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 14,
      padding: 14,
      gap: 10,
    },
    bannerTitle: {
      color: c.text,
      fontSize: 16,
      fontWeight: '700' as const,
    },
    bannerHeaderRow: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 8,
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
    },
    bannerBtnText: {
      color: c.chromeInk,
      fontWeight: '700' as const,
      fontSize: 14,
    },
    btnDisabled: { opacity: 0.6 },
    readyPill: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 6,
      alignSelf: 'flex-start' as const,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 999,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
    },
    readyText: {
      color: c.textMuted,
      fontSize: 12,
      fontWeight: '600' as const,
    },
    card: {
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 14,
      padding: 16,
    },
    cardHeaderRow: {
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
    cardValue: {
      color: c.text,
      fontSize: 36,
      fontWeight: '800' as const,
      marginTop: 8,
      letterSpacing: -0.8,
    },
    cardMeta: {
      color: c.textMuted,
      fontSize: 13,
      marginTop: 2,
    },
    cardHint: {
      color: c.textDim,
      fontSize: 12,
      marginTop: 8,
      lineHeight: 17,
    },
    inlineRow: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 6,
      marginTop: 8,
    },
    cardMetaInline: {
      color: c.textMuted,
      fontSize: 13,
      flexShrink: 1,
    },
    syncLine: {
      color: c.textDim,
      fontSize: 12,
      textAlign: 'center' as const,
      marginTop: 4,
    },
    badgeRow: {
      flexDirection: 'row' as const,
      flexWrap: 'wrap' as const,
      gap: 8,
      marginTop: 12,
    },
    badgeChip: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    badgeChipEarned: {
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    badgeChipText: {
      color: c.textDim,
      fontSize: 12,
      fontWeight: '600' as const,
    },
    badgeChipTextEarned: {
      color: c.text,
    },
    goalFieldLabel: {
      color: c.textDim,
      fontSize: 12,
      fontWeight: '600' as const,
      marginBottom: 4,
      marginTop: 10,
    },
    goalFieldRow: {
      flexDirection: 'row' as const,
      gap: 10,
    },
    goalFieldCol: { flex: 1 },
    bmiPreview: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      alignSelf: 'flex-start' as const,
      gap: 8,
      marginTop: 14,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: 1,
      backgroundColor: c.surface,
    },
    bmiPreviewDot: { width: 8, height: 8, borderRadius: 4 },
    bmiPreviewText: {
      color: c.text,
      fontSize: 13,
      fontWeight: '700' as const,
    },
    goalInput: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: c.text,
      fontSize: 16,
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.62)',
      justifyContent: 'center' as const,
      padding: 24,
    },
    modalDismiss: {
      ...({ position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 }),
    },
    // Opaque `bg` — translucent `surface` lets the page bleed through the dialog.
    modalCard: {
      backgroundColor: c.glassFillStrong,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border,
      padding: 16,
      zIndex: 1,
      maxHeight: '90%' as const,
    },
    modalHeader: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'space-between' as const,
      marginBottom: 8,
    },
    modalTitle: {
      color: c.text,
      fontSize: 17,
      fontWeight: '700' as const,
    },
    modalHint: {
      color: c.textDim,
      fontSize: 12,
      marginTop: 12,
      lineHeight: 17,
    },
    modalActions: {
      flexDirection: 'row' as const,
      justifyContent: 'flex-end' as const,
      gap: 10,
      marginTop: 16,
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
