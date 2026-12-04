/**
 * Merge per-phone day totals into one account total.
 *
 * - Very different counts (e.g. 500 + 4000) → mostly sum (separate walks).
 * - Very similar counts (e.g. 4000 + 4000) → mostly max (same walk, two phones).
 */
export function mergeDeviceSteps(deviceSteps: number[]): number {
  const cleaned = deviceSteps
    .map((n) => (Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0))
    .filter((n) => n > 0);
  if (cleaned.length === 0) return 0;
  if (cleaned.length === 1) return cleaned[0];

  const sorted = [...cleaned].sort((a, b) => b - a);
  let total = sorted[0];
  for (let i = 1; i < sorted.length; i += 1) {
    const other = sorted[i];
    const largest = sorted[0];
    const similarity = other / largest;
    // similarity ≤ 0.25 → treat as fully additive; ≥ 0.8 → full overlap.
    const overlapFrac = Math.min(1, Math.max(0, (similarity - 0.25) / 0.55));
    total += Math.round(other * (1 - overlapFrac));
  }
  return total;
}
