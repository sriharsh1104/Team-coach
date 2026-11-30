import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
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
import {
  isPhoneStepCounterAvailable,
  readPhoneTodaySteps,
  requestActivityRecognition,
} from '../../tracker/phoneSteps';
import {
  getPrimaryStepDevice,
  getStepDeviceId,
  setPrimaryStepDevice,
} from '../../tracker/stepDevice';
import { HealthHistoryPanel } from './HealthHistoryPanel';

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

/** Personal Health tracker — phone step sensor only. */
export function HealthScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [data, setData] = useState<HealthToday | null>(null);
  const [phoneOk, setPhoneOk] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [enablingPhone, setEnablingPhone] = useState(false);
  const [isPrimary, setIsPrimary] = useState<boolean | null>(null);
  const [badges, setBadges] = useState<StepBadge[]>([]);
  const [stepGoalInput, setStepGoalInput] = useState('');
  const [weightInput, setWeightInput] = useState('');
  const [goalsInitialized, setGoalsInitialized] = useState(false);
  const [savingGoals, setSavingGoals] = useState(false);

  const loadBadges = useCallback(async () => {
    try {
      setBadges(await listStepBadges());
    } catch {
      // best-effort — badges are a nice-to-have, never block the main screen
    }
  }, []);

  const refresh = useCallback(async () => {
    const day = localDay();
    let steps: number | null = null;

    const phoneSteps = await readPhoneTodaySteps();
    if (phoneSteps != null) {
      steps = phoneSteps;
      setPhoneOk(true);
    } else {
      setPhoneOk(false);
    }

    try {
      const deviceId = await getStepDeviceId();
      let primary = await getPrimaryStepDevice();
      let today: HealthToday;

      if (steps != null && primary !== false) {
        if (primary == null) {
          // First run on this phone: become primary only if no other phone
          // is already syncing this account's steps today, so a second
          // login doesn't silently clobber the first phone's count.
          const existing = await getHealthToday(day);
          primary = !existing.source || existing.source === deviceId;
          await setPrimaryStepDevice(primary);
        }
        if (primary) {
          setSyncing(true);
          today = await upsertHealthDay({ day, steps, source: deviceId });
        } else {
          today = await getHealthToday(day);
        }
      } else {
        today = await getHealthToday(day);
      }

      setIsPrimary(primary);
      setData(today);
      setGoalsInitialized((already) => {
        if (already) return already;
        setStepGoalInput(String(today.stepGoal));
        setWeightInput(today.weightKg != null ? String(today.weightKg) : '');
        return true;
      });
    } catch {
      emitToast('Could not load health data');
    } finally {
      setSyncing(false);
      setLoading(false);
    }
  }, []);

  const makeThisPrimary = async () => {
    await setPrimaryStepDevice(true);
    setLoading(true);
    await refresh();
  };

  const saveGoals = async () => {
    const stepGoal = Number(stepGoalInput);
    if (!Number.isFinite(stepGoal) || stepGoal < 1000 || stepGoal > 100000) {
      emitToast('Step goal should be between 1,000 and 100,000');
      return;
    }
    let weightKg: number | undefined;
    if (weightInput.trim()) {
      weightKg = Number(weightInput);
      if (!Number.isFinite(weightKg) || weightKg < 20 || weightKg > 400) {
        emitToast('Weight should be between 20 and 400 kg');
        return;
      }
    }
    setSavingGoals(true);
    try {
      await updateHealthGoals({ stepGoal, weightKg });
      emitToast('Goal updated');
      await refresh();
    } catch {
      emitToast('Could not update your goal');
    } finally {
      setSavingGoals(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void refresh();
      void loadBadges();
    }, [refresh, loadBadges]),
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  const onRefresh = async () => {
    setRefreshing(true);
    await refresh();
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
      setLoading(true);
      await refresh();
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
  const heartGoal = data?.heartGoal ?? 30;
  const heartLeft = data?.heartRemaining ?? Math.max(0, heartGoal - heartPoints);
  const streakTint = '#f59e0b';

  return (
    <Screen padBottom={false}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.chrome}
          />
        }
      >
        {!phoneOk ? (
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
        ) : (
          <View style={styles.readyPill}>
            <AppIcon
              name="checkmark-circle"
              size={14}
              color={colors.textMuted}
            />
            <Text style={styles.readyText}>Synced from phone step sensor</Text>
          </View>
        )}

        {isPrimary === false && (
          <View style={styles.banner}>
            <View style={styles.bannerHeaderRow}>
              <AppIcon
                name="information-circle-outline"
                size={18}
                color={colors.text}
              />
              <Text style={styles.bannerTitle}>
                Steps syncing from another phone
              </Text>
            </View>
            <Text style={styles.bannerBody}>
              Iss account ke steps abhi ek doosre phone se sync ho rahe hain,
              isliye is phone ke steps count nahi ho rahe (taaki total double
              ya overwrite na ho). Agar aaj se yahi phone primary rakhna hai,
              toh neeche switch kar do.
            </Text>
            <SoftPressable
              style={styles.bannerBtn}
              onPress={() => void makeThisPrimary()}
            >
              <Text style={styles.bannerBtnText}>Make This Phone Primary</Text>
            </SoftPressable>
          </View>
        )}

        <View style={styles.card}>
          <CardHeader
            icon="bar-chart-outline"
            label="Steps Today"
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
                : 'Set your weight below to see calories burned'}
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
            {heartLeft <= 0 ? 'goal reached 🎉' : `${heartLeft.toLocaleString()} left`}
          </Text>
          <ProgressBar
            value={heartPoints}
            max={heartGoal}
            color={colors.danger}
            track={colors.border}
          />
        </View>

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

        <View style={styles.goalCard}>
          <CardHeader
            icon="settings-outline"
            label="Your Goal"
            tint={colors.link}
          />
          <View style={styles.goalRow}>
            <View style={styles.goalField}>
              <Text style={styles.goalFieldLabel}>Daily steps</Text>
              <TextInput
                style={styles.goalInput}
                keyboardType="number-pad"
                value={stepGoalInput}
                onChangeText={setStepGoalInput}
                placeholder="10000"
                placeholderTextColor={colors.textDim}
              />
            </View>
            <View style={styles.goalField}>
              <Text style={styles.goalFieldLabel}>Weight (kg)</Text>
              <TextInput
                style={styles.goalInput}
                keyboardType="decimal-pad"
                value={weightInput}
                onChangeText={setWeightInput}
                placeholder="70"
                placeholderTextColor={colors.textDim}
              />
            </View>
          </View>
          <SoftPressable
            style={[styles.saveGoalBtn, savingGoals && styles.btnDisabled]}
            onPress={() => void saveGoals()}
            disabled={savingGoals}
          >
            <Text style={styles.saveGoalBtnText}>
              {savingGoals ? 'Saving…' : 'Save Goal'}
            </Text>
          </SoftPressable>
        </View>

        <HealthHistoryPanel />

        <Pressable onPress={onRefresh} disabled={syncing}>
          <Text style={styles.syncLine}>
            {syncing
              ? 'Syncing…'
              : 'Pull to refresh · reads phone steps & updates your account'}
          </Text>
        </Pressable>
      </ScrollView>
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
    goalCard: {
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 14,
      padding: 16,
      gap: 14,
    },
    saveGoalBtn: {
      alignSelf: 'stretch' as const,
      alignItems: 'center' as const,
      backgroundColor: c.chrome,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderRadius: 10,
      marginTop: 2,
    },
    saveGoalBtnText: {
      color: c.chromeInk,
      fontWeight: '700' as const,
      fontSize: 14,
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
      backgroundColor: c.bg,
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
    goalRow: {
      flexDirection: 'row' as const,
      gap: 12,
    },
    goalField: {
      flex: 1,
      gap: 4,
    },
    goalFieldLabel: {
      color: c.textDim,
      fontSize: 12,
      fontWeight: '600' as const,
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
  };
}
