import type { BodyCategory } from '../api/tracker';

export const HEIGHT_CM_MIN = 100;
export const HEIGHT_CM_MAX = 250;
export const WEIGHT_KG_MIN = 20;
export const WEIGHT_KG_MAX = 400;

const LABELS: Record<BodyCategory, string> = {
  underweight: 'Underweight',
  healthy: 'Healthy Weight',
  overweight: 'Overweight',
  obesity: 'Obesity',
  severeObesity: 'Severe Obesity',
};

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Same India adult cut-offs as the backend (healthy ≤ 22.9, overweight 23–24.9, obesity 25+). */
export function categoryForBmi(bmi: number): BodyCategory {
  const b = round1(bmi);
  if (b < 18.5) return 'underweight';
  if (b <= 22.9) return 'healthy';
  if (b < 25) return 'overweight';
  if (b < 35) return 'obesity';
  return 'severeObesity';
}

/** Parse a user-typed number; accepts a decimal comma. Null when blank/invalid. */
export function parseDecimal(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/**
 * Live BMI shown while the user types in the goals sheet. The saved numbers
 * (healthy range, protein, plan) always come from the backend.
 */
export function previewBmi(
  heightText: string,
  weightText: string,
): { bmi: number; category: BodyCategory; label: string } | null {
  const h = parseDecimal(heightText);
  const w = parseDecimal(weightText);
  if (h == null || w == null) return null;
  if (h < HEIGHT_CM_MIN || h > HEIGHT_CM_MAX) return null;
  if (w < WEIGHT_KG_MIN || w > WEIGHT_KG_MAX) return null;
  const m = h / 100;
  const raw = w / (m * m);
  const category = categoryForBmi(raw);
  return { bmi: round1(raw), category, label: LABELS[category] };
}

/** Compact number for kg values: 13.8, 4 (no trailing .0). */
export function fmtKg(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}
