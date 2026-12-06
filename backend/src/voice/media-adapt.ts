/**
 * Server-side uplink adaptation for mediasoup.
 * Clients may also shrink mic bitrate quietly — this layer protects the room
 * when a peer's scores tank (cap incoming bitrate, pause video producers)
 * without pushing user-facing notifications.
 */

/** Comfortable uplink budget (mic + screen/camera). */
export const INCOMING_BITRATE_GOOD = 2_500_000;
/** Voice-first cap when scores say the path is shredding packets. */
export const INCOMING_BITRATE_WEAK = 120_000;

/** mediasoup ProducerScore average below this → weak. */
export const SCORE_WEAK_MAX = 4;
/** Average at/above this → healthy enough to recover. */
export const SCORE_GOOD_MIN = 7;

export const WEAK_STREAK_TO_ADAPT = 2;
export const GOOD_STREAK_TO_RECOVER = 3;

export function averageProducerScore(
  scores: ReadonlyArray<{ score: number }>,
): number {
  if (!scores.length) return 10;
  let sum = 0;
  for (const s of scores) sum += s.score;
  return sum / scores.length;
}

export function isWeakScore(avg: number): boolean {
  return avg <= SCORE_WEAK_MAX;
}

export function isGoodScore(avg: number): boolean {
  return avg >= SCORE_GOOD_MIN;
}

export type ScoreAdaptState = {
  weakStreak: number;
  goodStreak: number;
  currentlyWeak: boolean;
};

export type ScoreAdaptResult = ScoreAdaptState & {
  /** Crossed into weak this tick. */
  enteredWeak: boolean;
  /** Crossed back to healthy this tick. */
  recovered: boolean;
  incomingBitrate: number;
};

/**
 * Hysteresis so a single bad RTCP score doesn't thrash pause/bitrate.
 */
export function decideScoreAdapt(
  avgScore: number,
  prev: ScoreAdaptState,
): ScoreAdaptResult {
  const weakNow = isWeakScore(avgScore);
  const goodNow = isGoodScore(avgScore);

  let weakStreak = weakNow ? prev.weakStreak + 1 : 0;
  let goodStreak = goodNow ? prev.goodStreak + 1 : 0;
  // Mid-range scores (5–6) freeze streaks — don't count as recovery or worse.
  if (!weakNow && !goodNow) {
    weakStreak = 0;
    goodStreak = 0;
  }

  let currentlyWeak = prev.currentlyWeak;
  let enteredWeak = false;
  let recovered = false;

  if (!currentlyWeak && weakStreak >= WEAK_STREAK_TO_ADAPT) {
    currentlyWeak = true;
    enteredWeak = true;
  } else if (currentlyWeak && goodStreak >= GOOD_STREAK_TO_RECOVER) {
    currentlyWeak = false;
    recovered = true;
  }

  return {
    weakStreak,
    goodStreak,
    currentlyWeak,
    enteredWeak,
    recovered,
    incomingBitrate: currentlyWeak
      ? INCOMING_BITRATE_WEAK
      : INCOMING_BITRATE_GOOD,
  };
}
