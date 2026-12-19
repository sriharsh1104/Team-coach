import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Text, View } from 'react-native';
import type { BodyCategory, BodyMetrics } from '../../api/tracker';
import { ThemeColors } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { AppIcon, AppIconName } from '../../ui/AppIcon';
import { FadeIn } from '../../ui/FadeIn';
import { SoftPressable } from '../../ui/SoftPressable';
import { fmtKg } from '../../tracker/bodyPreview';

const SKIP_MOTION =
  typeof jest !== 'undefined' || process.env.NODE_ENV === 'test';

// BMI scale drawn on the Body card (kg/m²).
const SCALE_MIN = 15;
const SCALE_MAX = 40;
const SCALE_SEGMENTS: { from: number; to: number; category: BodyCategory }[] = [
  { from: 15, to: 18.5, category: 'underweight' },
  { from: 18.5, to: 23, category: 'healthy' },
  { from: 23, to: 25, category: 'overweight' },
  { from: 25, to: 35, category: 'obesity' },
  { from: 35, to: 40, category: 'severeObesity' },
];
const SCALE_TICKS = [18.5, 23, 25, 35];

const scalePct = (bmi: number) =>
  Math.max(0, Math.min(100, ((bmi - SCALE_MIN) / (SCALE_MAX - SCALE_MIN)) * 100));

/** Category accent — fixed hues for the safe/risk spectrum, theme red for obesity. */
export function categoryTint(category: BodyCategory, c: ThemeColors): string {
  switch (category) {
    case 'underweight':
      return '#60a5fa';
    case 'healthy':
      return '#34d399';
    case 'overweight':
      return '#f59e0b';
    default:
      return c.danger;
  }
}

/** Tweens a number so bars and markers glide instead of jumping (no-op in tests). */
function useSmoothValue(target: number, start = 0) {
  const value = useRef(new Animated.Value(SKIP_MOTION ? target : start)).current;
  useEffect(() => {
    if (SKIP_MOTION) {
      value.setValue(target);
      return;
    }
    const anim = Animated.timing(value, {
      toValue: target,
      duration: 480,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    anim.start();
    return () => anim.stop();
  }, [target, value]);
  return value;
}

function pctString(value: Animated.Value) {
  return value.interpolate({
    inputRange: [0, 100],
    outputRange: ['0%', '100%'],
    extrapolate: 'clamp',
  });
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
    <View style={styles.headerRow}>
      <View style={[styles.iconCircle, { backgroundColor: tint }]}>
        <AppIcon name={icon} size={16} color="#fff" />
      </View>
      <Text style={styles.cardLabel}>{label}</Text>
    </View>
  );
}

function BmiScale({ bmi, tint }: { bmi: number; tint: string }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const pos = useSmoothValue(scalePct(bmi));
  const left = pctString(pos);

  return (
    <View style={styles.scaleWrap} accessibilityLabel={`BMI ${bmi} on the scale`}>
      <View style={styles.scaleBar}>
        {SCALE_SEGMENTS.map((s) => (
          <View
            key={s.category}
            style={{
              flex: s.to - s.from,
              backgroundColor: categoryTint(s.category, colors),
              opacity: s.category === 'healthy' ? 1 : 0.85,
            }}
          />
        ))}
      </View>
      <Animated.View
        pointerEvents="none"
        style={[styles.marker, { left, borderColor: colors.text, backgroundColor: tint }]}
      />
      <View style={styles.tickRow}>
        {SCALE_TICKS.map((t) => (
          <Text key={t} style={[styles.tick, { left: `${scalePct(t)}%` }]}>
            {t}
          </Text>
        ))}
      </View>
    </View>
  );
}

function ProgressBar({ value, max, color }: { value: number; max: number; color: string }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const width = pctString(useSmoothValue(pct));
  return (
    <View style={[styles.barTrack, { backgroundColor: colors.border }]}>
      <Animated.View style={[styles.barFill, { width, backgroundColor: color }]} />
    </View>
  );
}

function PlanRow({
  icon,
  title,
  text,
  tint,
}: {
  icon: AppIconName;
  title: string;
  text: string;
  tint: string;
}) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.planRow}>
      <View style={[styles.planIcon, { borderColor: tint }]}>
        <AppIcon name={icon} size={14} color={tint} />
      </View>
      <View style={styles.planBody}>
        <Text style={styles.planTitle}>{title}</Text>
        <Text style={styles.planText}>{text}</Text>
      </View>
    </View>
  );
}

function Stat({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.stat, strong && styles.statStrong]}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

/** Shown until both height and weight are saved. */
export function BodySetupCard({
  hasHeight,
  hasWeight,
  onAdd,
}: {
  hasHeight: boolean;
  hasWeight: boolean;
  onAdd: () => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const missing =
    !hasHeight && !hasWeight ? 'height and weight' : !hasHeight ? 'height' : 'weight';
  return (
    <FadeIn>
      <View style={styles.card}>
        <CardHeader icon="person-outline" label="Your Body Plan" tint="#38bdf8" />
        <Text style={styles.setupTitle}>Add your {missing}</Text>
        <Text style={styles.cardHint}>
          Get your BMI, healthy weight range, daily protein and an activity plan
          beyond walking — worked out from what you enter.
        </Text>
        <SoftPressable style={styles.setupBtn} onPress={onAdd}>
          <Text style={styles.setupBtnText}>
            {!hasHeight && !hasWeight ? 'Add Details' : `Add ${hasHeight ? 'Weight' : 'Height'}`}
          </Text>
        </SoftPressable>
        <View style={styles.setupHintRow}>
          <AppIcon name="information-circle-outline" size={13} color={colors.textDim} />
          <Text style={styles.setupHint}>Saved to your account to work out your plan.</Text>
        </View>
      </View>
    </FadeIn>
  );
}

/** Body, Protein, and Activity Plan cards driven by the backend's `body` metrics. */
export function BodyInsights({
  body,
  steps,
  isToday,
}: {
  body: BodyMetrics;
  steps: number;
  isToday: boolean;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const tint = categoryTint(body.category, colors);
  const signature = `${body.heightCm}-${body.weightKg}-${body.weeklyActivityMin}-${body.goalWalkMin}`;

  const walkMin = Math.round(steps / 100);
  const dailyAim = Math.round(body.weeklyActivityMin / 7);
  const walkDone = walkMin >= dailyAim;

  const status =
    body.belowHealthyKg > 0
      ? `${fmtKg(body.belowHealthyKg)} kg below the healthy range for your height`
      : body.excessKg > 0
        ? `${fmtKg(body.excessKg)} kg above the healthy range for your height`
        : 'Within the healthy range for your height';
  const statusIcon: AppIconName =
    body.belowHealthyKg === 0 && body.excessKg === 0
      ? 'checkmark-circle'
      : 'information-circle-outline';

  const refDiffers = Math.abs(body.proteinRefKg - body.weightKg) > 0.05;

  return (
    <>
      <FadeIn animKey={signature}>
        <View style={styles.card}>
          <CardHeader icon="person-outline" label="Body Mass Index" tint="#38bdf8" />
          <View style={styles.valueRow}>
            <Text style={styles.cardValue}>{body.bmi.toFixed(1)}</Text>
            <View style={[styles.pill, { borderColor: tint }]}>
              <View style={[styles.pillDot, { backgroundColor: tint }]} />
              <Text style={[styles.pillText, { color: tint }]}>{body.categoryLabel}</Text>
            </View>
          </View>
          <Text style={styles.cardMeta}>
            {fmtKg(body.weightKg)} kg · {fmtKg(body.heightCm)} cm
          </Text>
          <BmiScale bmi={body.bmi} tint={tint} />
          <View style={styles.rangeBox}>
            <Text style={styles.rangeLabel}>Healthy weight for you</Text>
            <Text style={styles.rangeValue}>
              {fmtKg(body.healthyMinKg)}–{fmtKg(body.healthyMaxKg)} kg
            </Text>
          </View>
          <View style={styles.statusRow}>
            <AppIcon name={statusIcon} size={15} color={tint} />
            <Text style={[styles.statusText, { color: tint }]}>{status}</Text>
          </View>
          {body.weightLossPlan && body.firstLossKg != null ? (
            <Text style={styles.cardHint}>
              First goal: lose about {fmtKg(body.firstLossKg)} kg (5% of your weight) —
              even that improves blood pressure and sugar. Steady loss of 0.5–1 kg a
              week is easier to keep off than a crash plan.
            </Text>
          ) : body.weightLossPlan ? (
            <Text style={styles.cardHint}>
              You are close to the healthy range. Steady loss of 0.5–1 kg a week is
              easier to keep off than a crash plan.
            </Text>
          ) : body.belowHealthyKg > 0 ? (
            <Text style={styles.cardHint}>
              No weight-loss target here — focus on regular meals, enough protein and
              strength work.
            </Text>
          ) : null}
        </View>
      </FadeIn>

      <FadeIn animKey={`p-${signature}`}>
        <View style={styles.card}>
          <CardHeader icon="restaurant-outline" label="Daily Protein" tint="#10b981" />
          <View style={styles.valueRow}>
            <Text style={styles.cardValue}>{body.proteinSuggestG}</Text>
            <Text style={styles.valueUnit}>g a day</Text>
          </View>
          <Text style={styles.cardMeta}>
            Aim for {body.proteinMinG}–{body.proteinMaxG} g (1.2–1.6 g per kg)
          </Text>
          <View style={styles.statRow}>
            <Stat label="Minimum" value={`${body.proteinFloorG} g`} />
            <Stat label="Suggested" value={`${body.proteinSuggestG} g`} strong />
            <Stat label="Upper" value={`${body.proteinMaxG} g`} />
          </View>
          {refDiffers ? (
            <Text style={styles.cardHint}>
              Based on {fmtKg(body.proteinRefKg)} kg — the weight at BMI 22 for your
              height — since current weight overstates what your body needs.
            </Text>
          ) : null}
          <Text style={styles.cardHint}>
            Minimum is the ICMR-NIN safe level for healthy adults. Mostly roti and rice?
            Aim for at least {body.proteinCerealFloorG} g.
          </Text>
          <Text style={styles.cardHint}>
            Dal, milk, curd, paneer, eggs, soy, fish or chicken — spread across meals.
          </Text>
        </View>
      </FadeIn>

      <FadeIn animKey={`a-${signature}`}>
        <View style={styles.card}>
          <CardHeader icon="barbell-outline" label="Activity Plan" tint="#8b5cf6" />
          <View style={styles.valueRow}>
            <Text style={styles.cardValue}>{body.weeklyActivityMin}</Text>
            <Text style={styles.valueUnit}>min a week</Text>
          </View>
          <Text style={styles.cardMeta}>
            Moderate activity · about {dailyAim} min a day
          </Text>
          <ProgressBar
            value={walkMin}
            max={dailyAim}
            color={walkDone ? colors.link : colors.chrome}
          />
          <Text style={styles.progressNote}>
            {isToday ? 'Walking today' : 'Walked that day'} ≈ {walkMin} of {dailyAim} min
            {walkDone ? ' · done' : ''}
          </Text>

          <View style={styles.planList}>
            {body.extraModerateMinPerDay > 0 ? (
              <PlanRow
                icon="zap"
                tint="#8b5cf6"
                title="Add Brisk Activity"
                text={`About ${body.extraModerateMinPerDay} min a day on top of your step goal — cycling, swimming, dance or a brisk climb.`}
              />
            ) : (
              <PlanRow
                icon="checkmark-circle"
                tint="#8b5cf6"
                title="Walking Covers It"
                text={`Your step goal is about ${body.goalWalkMin} min of walking, which meets the daily aerobic target.`}
              />
            )}
            <PlanRow
              icon="barbell-outline"
              tint="#8b5cf6"
              title={`Strength ${body.strengthDaysPerWeek} Days A Week`}
              text="20–30 min: squats or sit-to-stands, push-ups, glute bridges, rows and a plank. Rest a day between."
            />
            {body.startGently ? (
              <PlanRow
                icon="sparkles-outline"
                tint="#8b5cf6"
                title="Start Gently"
                text="Begin with walking and easy mobility or yoga. Add strength as your joints feel ready, and build up over weeks."
              />
            ) : null}
            {body.weightLossPlan ? (
              <PlanRow
                icon="restaurant-outline"
                tint="#8b5cf6"
                title="Pair It With Food"
                text="Activity works best with a modest cut in calories — fewer sugary drinks and fried snacks, more home-cooked meals."
              />
            ) : null}
          </View>
        </View>
      </FadeIn>

      <View style={styles.disclaimerRow}>
        <AppIcon name="information-circle-outline" size={13} color={colors.textDim} />
        <Text style={styles.disclaimer}>
          Adult estimates, not medical advice. BMI can’t tell muscle from fat — check with
          a doctor if you have a health condition.
        </Text>
      </View>
    </>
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
    },
    headerRow: {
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
    valueRow: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      flexWrap: 'wrap' as const,
      gap: 10,
      marginTop: 8,
    },
    cardValue: {
      color: c.text,
      fontSize: 36,
      fontWeight: '800' as const,
      letterSpacing: -0.8,
    },
    valueUnit: {
      color: c.textMuted,
      fontSize: 15,
      fontWeight: '600' as const,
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
    pill: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
      borderWidth: 1,
      backgroundColor: c.surface,
    },
    pillDot: { width: 7, height: 7, borderRadius: 4 },
    pillText: { fontSize: 12, fontWeight: '700' as const },
    scaleWrap: { marginTop: 18, marginBottom: 6 },
    scaleBar: {
      flexDirection: 'row' as const,
      height: 8,
      borderRadius: 999,
      overflow: 'hidden' as const,
    },
    marker: {
      position: 'absolute' as const,
      top: -4,
      width: 16,
      height: 16,
      marginLeft: -8,
      borderRadius: 8,
      borderWidth: 2,
    },
    tickRow: { height: 18, marginTop: 6 },
    tick: {
      position: 'absolute' as const,
      width: 32,
      marginLeft: -16,
      textAlign: 'center' as const,
      color: c.textDim,
      fontSize: 11,
    },
    rangeBox: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'space-between' as const,
      gap: 8,
      marginTop: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    rangeLabel: { color: c.textMuted, fontSize: 13, flexShrink: 1 },
    rangeValue: { color: c.text, fontSize: 15, fontWeight: '700' as const },
    statusRow: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 6,
      marginTop: 10,
    },
    statusText: { fontSize: 13, fontWeight: '600' as const, flexShrink: 1 },
    statRow: {
      flexDirection: 'row' as const,
      gap: 8,
      marginTop: 12,
    },
    stat: {
      flex: 1,
      alignItems: 'center' as const,
      paddingVertical: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    statStrong: { borderColor: c.chrome },
    statValue: { color: c.text, fontSize: 16, fontWeight: '800' as const },
    statLabel: { color: c.textDim, fontSize: 11, marginTop: 2 },
    barTrack: {
      height: 8,
      borderRadius: 999,
      overflow: 'hidden' as const,
      marginTop: 10,
    },
    barFill: { height: '100%' as const, borderRadius: 999 },
    progressNote: {
      color: c.textMuted,
      fontSize: 12,
      marginTop: 6,
    },
    planList: { marginTop: 14, gap: 12 },
    planRow: {
      flexDirection: 'row' as const,
      gap: 10,
    },
    planIcon: {
      width: 26,
      height: 26,
      borderRadius: 13,
      borderWidth: 1,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      marginTop: 1,
    },
    planBody: { flex: 1 },
    planTitle: { color: c.text, fontSize: 14, fontWeight: '700' as const },
    planText: {
      color: c.textMuted,
      fontSize: 13,
      lineHeight: 18,
      marginTop: 2,
    },
    setupTitle: {
      color: c.text,
      fontSize: 18,
      fontWeight: '700' as const,
      marginTop: 10,
    },
    setupBtn: {
      alignSelf: 'flex-start' as const,
      backgroundColor: c.chrome,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 10,
      marginTop: 12,
    },
    setupBtnText: {
      color: c.chromeInk,
      fontWeight: '700' as const,
      fontSize: 14,
    },
    setupHintRow: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 5,
      marginTop: 10,
    },
    setupHint: { color: c.textDim, fontSize: 12 },
    disclaimerRow: {
      flexDirection: 'row' as const,
      gap: 6,
      paddingHorizontal: 4,
    },
    disclaimer: {
      flex: 1,
      color: c.textDim,
      fontSize: 12,
      lineHeight: 17,
    },
  };
}
