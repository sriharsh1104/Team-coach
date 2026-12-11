/**
 * Body guidance for the Health tracker: BMI, healthy-weight range, excess
 * weight, daily protein, and a weekly activity plan beyond walking.
 *
 * Adult screening estimates only. Cut-offs follow Indian adult guidance
 * (healthy up to 22.9, overweight 23.0–24.9, obesity 25+); protein follows
 * ICMR-NIN 2020 (floor) and ISSN (1.2–1.6 g/kg suggested); activity follows
 * WHO / ACSM. See HEALTH-BODY-PLAN.md for sources.
 */

export type BodyCategory =
  | 'underweight'
  | 'healthy'
  | 'overweight'
  | 'obesity'
  | 'severeObesity';

export type BodyMetrics = {
  heightCm: number;
  weightKg: number;
  bmi: number;
  category: BodyCategory;
  categoryLabel: string;
  /** Weight range that keeps BMI at 18.5–22.9 for this height. */
  healthyMinKg: number;
  healthyMaxKg: number;
  /** Kg above the top of the healthy range (0 when within or below). */
  excessKg: number;
  /** Kg below the bottom of the healthy range (0 when within or above). */
  belowHealthyKg: number;
  /** ~5% of current weight — a first goal; null when little to lose. */
  firstLossKg: number | null;
  /** ICMR-NIN minimum, 0.83 g/kg of the reference weight. */
  proteinFloorG: number;
  /** ICMR-NIN minimum for mostly cereal-based diets, 1.0 g/kg. */
  proteinCerealFloorG: number;
  proteinMinG: number;
  proteinMaxG: number;
  proteinSuggestG: number;
  /** Weight the protein numbers are based on (target weight when BMI >= 23). */
  proteinRefKg: number;
  weeklyActivityMin: number;
  strengthDaysPerWeek: number;
  /** Moderate minutes per day still needed after the step goal's walking. */
  extraModerateMinPerDay: number;
  /** Minutes of walking the step goal represents (~100 steps per minute). */
  goalWalkMin: number;
  /** Start with walking and mobility before harder training. */
  startGently: boolean;
  /** True when a weight-loss plan makes sense (BMI 23.0 and above). */
  weightLossPlan: boolean;
};

const HEALTHY_MIN_BMI = 18.5;
const HEALTHY_MAX_BMI = 22.9;
const PROTEIN_REF_BMI = 22.0;
const STEPS_PER_MIN = 100;

export const HEIGHT_CM_MIN = 100;
export const HEIGHT_CM_MAX = 250;
export const WEIGHT_KG_MIN = 20;
export const WEIGHT_KG_MAX = 400;

const round1 = (n: number) => Math.round(n * 10) / 10;

const LABELS: Record<BodyCategory, string> = {
  underweight: 'Underweight',
  healthy: 'Healthy Weight',
  overweight: 'Overweight',
  obesity: 'Obesity',
  severeObesity: 'Severe Obesity',
};

/** Category from BMI rounded to 1 decimal, so the label matches the number shown. */
export function bodyCategoryFor(bmi: number): BodyCategory {
  const b = round1(bmi);
  if (b < HEALTHY_MIN_BMI) return 'underweight';
  if (b <= HEALTHY_MAX_BMI) return 'healthy';
  if (b < 25) return 'overweight';
  if (b < 35) return 'obesity';
  return 'severeObesity';
}

export function computeBodyMetrics(input: {
  heightCm: number | null | undefined;
  weightKg: number | null | undefined;
  stepGoal: number;
}): BodyMetrics | null {
  const { heightCm, weightKg, stepGoal } = input;
  if (
    heightCm == null ||
    weightKg == null ||
    !Number.isFinite(heightCm) ||
    !Number.isFinite(weightKg) ||
    heightCm < HEIGHT_CM_MIN ||
    heightCm > HEIGHT_CM_MAX ||
    weightKg < WEIGHT_KG_MIN ||
    weightKg > WEIGHT_KG_MAX
  ) {
    return null;
  }

  const h = heightCm / 100;
  const h2 = h * h;
  const rawBmi = weightKg / h2;
  const bmi = round1(rawBmi);
  const category = bodyCategoryFor(rawBmi);

  const healthyMinKg = round1(HEALTHY_MIN_BMI * h2);
  const healthyMaxKg = round1(HEALTHY_MAX_BMI * h2);
  const excessKg = round1(Math.max(0, weightKg - healthyMaxKg));
  const belowHealthyKg = round1(Math.max(0, healthyMinKg - weightKg));
  const fivePct = round1(weightKg * 0.05);
  const firstLossKg = excessKg > fivePct ? fivePct : null;

  // Heavier users: base protein on the weight at BMI 22 — current weight
  // overstates need when much of the mass is fat (ISSN).
  const proteinRefKg = round1(bmi >= 23 ? PROTEIN_REF_BMI * h2 : weightKg);
  const proteinFloorG = Math.round(0.83 * proteinRefKg);
  const proteinCerealFloorG = Math.round(1.0 * proteinRefKg);
  const proteinMinG = Math.round(1.2 * proteinRefKg);
  const proteinMaxG = Math.round(1.6 * proteinRefKg);
  const proteinSuggestG = Math.round(1.4 * proteinRefKg);

  const weightLossPlan = category !== 'underweight' && category !== 'healthy';
  const weeklyActivityMin = weightLossPlan ? 300 : 150;
  const strengthDaysPerWeek = category === 'overweight' ? 3 : 2;
  const goalWalkMin = Math.round(Math.max(0, stepGoal) / STEPS_PER_MIN);
  const extraModerateMinPerDay = Math.max(
    0,
    Math.round(weeklyActivityMin / 7) - goalWalkMin,
  );

  return {
    heightCm,
    weightKg,
    bmi,
    category,
    categoryLabel: LABELS[category],
    healthyMinKg,
    healthyMaxKg,
    excessKg,
    belowHealthyKg,
    firstLossKg,
    proteinFloorG,
    proteinCerealFloorG,
    proteinMinG,
    proteinMaxG,
    proteinSuggestG,
    proteinRefKg,
    weeklyActivityMin,
    strengthDaysPerWeek,
    extraModerateMinPerDay,
    goalWalkMin,
    startGently: category === 'obesity' || category === 'severeObesity',
    weightLossPlan,
  };
}
