/** Shared powder spots for Pool / Carrom — local slick patches on the surface. */

export type PowderSpot = { x: number; y: number; by: string };

export const POWDER_PER_PLAYER = 5;
/** How far (table units) a dust patch affects pieces. */
export const POWDER_RADIUS = 28;

/**
 * Friction at a point: dry cloth is `baseFriction`; sitting in a powder
 * patch drops it toward ~28% of base at the centre of the densest stack.
 */
export function frictionAt(
  baseFriction: number,
  x: number,
  y: number,
  spots: PowderSpot[],
  radius = POWDER_RADIUS,
): number {
  if (spots.length === 0) return baseFriction;
  let cover = 0;
  for (const s of spots) {
    const d = Math.hypot(x - s.x, y - s.y);
    if (d >= radius) continue;
    cover = Math.max(cover, 1 - d / radius);
  }
  if (cover <= 0) return baseFriction;
  // One full-strength patch ≈ /1.45; overlapping patches stack up to /2.6.
  const slick = baseFriction / (1 + cover * 1.45);
  return Math.max(baseFriction * 0.28, slick);
}

export function clampPowderPos(
  x: number,
  y: number,
  width: number,
  height: number,
  margin: number,
): { x: number; y: number } {
  return {
    x: Math.min(width - margin, Math.max(margin, x)),
    y: Math.min(height - margin, Math.max(margin, y)),
  };
}
