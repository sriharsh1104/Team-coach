/**
 * 8-Ball Pool — simplified rules, a deterministic physics pass instead of a
 * live simulation.
 *
 * There is no real-time table to keep in sync: a shot is one action (an
 * angle and a power) and the server runs the whole thing — every bounce,
 * every collision, every ball that drops — in one synchronous pass the
 * instant it is taken. What comes back is the full list of snapshots the
 * balls passed through, so the client can play the shot back smoothly, but
 * nothing about the outcome is ever in doubt or waiting on a tick.
 *
 * Simplifications from tournament rules, deliberate and worth knowing:
 *  - Groups (solids/stripes) are assigned off the very first ball potted,
 *    break shot included — no "it doesn't count off the break" carve-out.
 *  - The 8-ball dropping on an open table is always a loss for the shooter,
 *    never an instant win or a re-rack.
 *  - No "foul = two free shots" or jump/masse shots — a foul is just ball
 *    in hand for the other player.
 */

import {
  POWDER_PER_PLAYER,
  PowderSpot,
  clampPowderPos,
  frictionAt,
} from './powder';

export const TABLE_WIDTH = 200;
export const TABLE_HEIGHT = 100;
export const BALL_RADIUS = 2.5;
export const POCKET_RADIUS = 6;

/** Six pockets: four corners, two centred on the long rails. */
export const POCKETS: { x: number; y: number }[] = [
  { x: 0, y: 0 },
  { x: TABLE_WIDTH / 2, y: 0 },
  { x: TABLE_WIDTH, y: 0 },
  { x: 0, y: TABLE_HEIGHT },
  { x: TABLE_WIDTH / 2, y: TABLE_HEIGHT },
  { x: TABLE_WIDTH, y: TABLE_HEIGHT },
];

const DT = 1 / 120;
const FRICTION = 70; // units/s^2
const MAX_SHOT_SPEED = 150; // units/s at power = 1
// A real cushion is never a perfect mirror — it eats a little energy on
// every bounce. Without this, a ball could ping-pong rail to rail at full
// speed for far longer than friction alone would ever let it.
const RAIL_RESTITUTION = 0.92;
const MAX_STEPS = 120 * 8; // powder can keep balls rolling longer than 5s
const SAMPLE_EVERY = 4; // ~30 snapshots/sec
const MAX_FRAMES = 200;
const MIN_SPEED = 0.05;
/** Each player may dust the table this many times per match. */
export const POOL_POWDER_PER_PLAYER = POWDER_PER_PLAYER;
export type PoolPowderSpot = PowderSpot;

export const POOL_MIN_PLAYERS = 2;
export const POOL_MAX_PLAYERS = 2;

export type PoolGroup = 'solids' | 'stripes';
export type PoolPhase = 'break' | 'play' | 'done';
export type PoolFoul = 'scratch' | 'no-contact' | 'wrong-ball-first' | null;
export type PoolEndReason = 'eight-ball' | 'eight-early' | 'foul-eight' | 'forfeit' | null;

/** `id` doubles as its index in `PoolState.balls` — 0 is always the cue ball. */
export type PoolBall = { id: number; x: number; y: number; potted: boolean };

export type PoolShotResult = {
  /** One entry per sampled instant; each is all 16 balls' positions, by id. */
  frames: { x: number; y: number }[][];
  potted: number[];
  foul: PoolFoul;
};

export type PoolState = {
  playerIds: [string, string];
  balls: PoolBall[];
  groups: Record<string, PoolGroup | null>;
  turnIndex: 0 | 1;
  phase: PoolPhase;
  /** The shooter must place the cue ball (via `cueBallPos`) before their next shot. */
  ballInHand: boolean;
  openTable: boolean;
  winnerId: string | null;
  endReason: PoolEndReason;
  lastShot: PoolShotResult | null;
  lastEvent: string | null;
  version: number;
  /** Remaining powder uses per player this match. */
  powderLeft: Record<string, number>;
  /** Dust patches the players placed — local slick spots on the cloth. */
  powderSpots: PowderSpot[];
};

export type PoolPublicState = PoolState;

export function ballGroup(id: number): PoolGroup | null {
  if (id >= 1 && id <= 7) return 'solids';
  if (id >= 9 && id <= 15) return 'stripes';
  return null; // cue (0) and the eight-ball (8) belong to no group
}

export function currentShooter(state: PoolState): string {
  return state.playerIds[state.turnIndex];
}

function opponentOf(state: PoolState, userId: string): string {
  return state.playerIds[0] === userId ? state.playerIds[1] : state.playerIds[0];
}

/** Balls still owed, in this player's group, not counting the eight-ball. */
export function remainingInGroup(state: PoolState, userId: string): number {
  const group = state.groups[userId];
  if (!group) return Infinity; // table's still open — nothing to have "cleared" yet
  return state.balls.filter((b) => !b.potted && ballGroup(b.id) === group).length;
}

/** The standard 15-ball triangle: the eight-ball dead centre of the third row. */
const RACK_ROWS: number[][] = [
  [1],
  [9, 2],
  [3, 8, 10],
  [11, 4, 12, 5],
  [6, 13, 7, 14, 15],
];

function rackedBalls(): PoolBall[] {
  const balls: PoolBall[] = [{ id: 0, x: TABLE_WIDTH * 0.25, y: TABLE_HEIGHT / 2, potted: false }];
  const apexX = TABLE_WIDTH * 0.65;
  const rowDepth = BALL_RADIUS * 1.8;
  const diameter = BALL_RADIUS * 2;
  RACK_ROWS.forEach((row, r) => {
    const x = apexX + r * rowDepth;
    const startY = TABLE_HEIGHT / 2 - (row.length - 1) * (diameter / 2);
    row.forEach((id, k) => {
      balls[id] = { id, x, y: startY + k * diameter, potted: false };
    });
  });
  return balls;
}

export function createPoolState(playerIds: [string, string]): PoolState {
  return {
    playerIds,
    balls: rackedBalls(),
    groups: { [playerIds[0]]: null, [playerIds[1]]: null },
    turnIndex: 0,
    phase: 'break',
    ballInHand: false,
    openTable: true,
    winnerId: null,
    endReason: null,
    lastShot: null,
    lastEvent: `${playerIds[0]} breaks`,
    version: 1,
    powderLeft: {
      [playerIds[0]]: POOL_POWDER_PER_PLAYER,
      [playerIds[1]]: POOL_POWDER_PER_PLAYER,
    },
    powderSpots: [],
  };
}

/** Trims a float to 2dp before it goes into a frame — a shot's worth of
 * frames (up to MAX_FRAMES, one per ball) is the single biggest payload this
 * app sends over a socket, and 0.01-unit precision on a 200-unit table is
 * invisible while cutting that payload roughly in half. */
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Pure physics: no rules, no turns — just where everything ends up. */
function simulateShot(
  initial: PoolBall[],
  angle: number,
  power: number,
  powderSpots: PowderSpot[] = [],
): { frames: { x: number; y: number }[][]; potted: number[]; firstContact: number | null } {
  const balls = initial.map((b) => ({ ...b, vx: 0, vy: 0 }));
  balls[0].vx = Math.cos(angle) * MAX_SHOT_SPEED * power;
  balls[0].vy = Math.sin(angle) * MAX_SHOT_SPEED * power;
  const rail =
    RAIL_RESTITUTION + Math.min(0.05, powderSpots.length * 0.004);

  const potted: number[] = [];
  let firstContact: number | null = null;
  const frames: { x: number; y: number }[][] = [];

  for (let step = 0; step < MAX_STEPS; step++) {
    for (let i = 0; i < balls.length; i++) {
      if (balls[i].potted) continue;
      for (let j = i + 1; j < balls.length; j++) {
        if (balls[j].potted) continue;
        const dx = balls[j].x - balls[i].x;
        const dy = balls[j].y - balls[i].y;
        const dist = Math.hypot(dx, dy);
        if (dist > 0 && dist < BALL_RADIUS * 2) {
          if (firstContact === null && (i === 0 || j === 0)) {
            firstContact = i === 0 ? balls[j].id : balls[i].id;
          }
          const nx = dx / dist;
          const ny = dy / dist;
          const rel = (balls[i].vx - balls[j].vx) * nx + (balls[i].vy - balls[j].vy) * ny;
          if (rel > 0) {
            balls[i].vx -= rel * nx;
            balls[i].vy -= rel * ny;
            balls[j].vx += rel * nx;
            balls[j].vy += rel * ny;
          }
          const overlap = BALL_RADIUS * 2 - dist;
          balls[i].x -= (nx * overlap) / 2;
          balls[i].y -= (ny * overlap) / 2;
          balls[j].x += (nx * overlap) / 2;
          balls[j].y += (ny * overlap) / 2;
        }
      }
    }

    let moving = false;
    for (const b of balls) {
      if (b.potted) continue;
      const pocket = POCKETS.find((p) => Math.hypot(b.x - p.x, b.y - p.y) < POCKET_RADIUS);
      if (pocket) {
        b.potted = true;
        potted.push(b.id);
        continue;
      }
      b.x += b.vx * DT;
      b.y += b.vy * DT;
      if (b.x < BALL_RADIUS) {
        b.x = BALL_RADIUS;
        b.vx = -b.vx * rail;
      } else if (b.x > TABLE_WIDTH - BALL_RADIUS) {
        b.x = TABLE_WIDTH - BALL_RADIUS;
        b.vx = -b.vx * rail;
      }
      if (b.y < BALL_RADIUS) {
        b.y = BALL_RADIUS;
        b.vy = -b.vy * rail;
      } else if (b.y > TABLE_HEIGHT - BALL_RADIUS) {
        b.y = TABLE_HEIGHT - BALL_RADIUS;
        b.vy = -b.vy * rail;
      }
      const speed = Math.hypot(b.vx, b.vy);
      if (speed > 0) {
        const friction = frictionAt(FRICTION, b.x, b.y, powderSpots);
        const nextSpeed = Math.max(0, speed - friction * DT);
        const scale = nextSpeed / speed;
        b.vx *= scale;
        b.vy *= scale;
        if (nextSpeed > MIN_SPEED) moving = true;
      }
    }

    if (step % SAMPLE_EVERY === 0 && frames.length < MAX_FRAMES) {
      frames.push(balls.map((b) => ({ x: round2(b.x), y: round2(b.y) })));
    }
    if (!moving) break;
  }

  // The true resting position, whatever the sampling cadence landed on.
  frames.push(balls.map((b) => ({ x: round2(b.x), y: round2(b.y) })));
  return { frames, potted, firstContact };
}

/** Dust a spot on the cloth — spends one of this player's powder charges. */
export function poolApplyPowder(
  state: PoolState,
  userId: string,
  pos: { x: number; y: number },
): void {
  if (state.phase === 'done') throw new Error('Game is over');
  if (!state.playerIds.includes(userId)) throw new Error('Not in this match');
  if (!Number.isFinite(pos?.x) || !Number.isFinite(pos?.y)) {
    throw new Error('Pick a spot on the table');
  }
  const left = state.powderLeft[userId] ?? 0;
  if (left <= 0) throw new Error('No powder left');
  const spot = clampPowderPos(pos.x, pos.y, TABLE_WIDTH, TABLE_HEIGHT, BALL_RADIUS);
  state.powderLeft[userId] = left - 1;
  state.powderSpots.push({ ...spot, by: userId });
  state.lastEvent = 'Powder dusted on the table';
  state.version++;
}

/**
 * Take a shot for whoever's turn it is.
 *
 * `cueBallPos` is required exactly when `state.ballInHand` is true — the
 * shooter must spot the cue ball themselves before the game will let them
 * hit it again.
 */
export function poolShoot(
  state: PoolState,
  userId: string,
  angle: number,
  power: number,
  cueBallPos?: { x: number; y: number },
): PoolShotResult {
  if (state.phase === 'done') throw new Error('Game is over');
  if (currentShooter(state) !== userId) throw new Error('Not your turn');
  if (!Number.isFinite(angle) || !Number.isFinite(power)) {
    throw new Error('Aim and power are required');
  }

  if (state.ballInHand) {
    if (!cueBallPos) throw new Error('Place the cue ball first');
    const cue = state.balls[0];
    cue.x = Math.min(TABLE_WIDTH - BALL_RADIUS, Math.max(BALL_RADIUS, cueBallPos.x));
    cue.y = Math.min(TABLE_HEIGHT - BALL_RADIUS, Math.max(BALL_RADIUS, cueBallPos.y));
    cue.potted = false;
  }

  const clampedPower = Math.min(1, Math.max(0, power));
  const { frames, potted, firstContact } = simulateShot(
    state.balls,
    angle,
    clampedPower,
    state.powderSpots,
  );

  const myGroup = state.groups[userId];
  const opp = opponentOf(state, userId);
  const scratched = potted.includes(0);
  const eightPotted = potted.includes(8);

  let foul: PoolFoul = null;
  if (firstContact === null) {
    foul = 'no-contact';
  } else if (!state.openTable && myGroup) {
    const okFirst = firstContact === 8 ? remainingInGroup(state, userId) === 0 : ballGroup(firstContact) === myGroup;
    if (!okFirst) foul = 'wrong-ball-first';
  }
  if (scratched) foul = 'scratch';

  for (const id of potted) state.balls[id].potted = true;
  const last = frames[frames.length - 1];
  state.balls.forEach((b, i) => {
    if (!b.potted) {
      b.x = last[i].x;
      b.y = last[i].y;
    }
  });

  if (state.openTable && !foul) {
    const ownPot = potted.find((id) => id !== 0 && id !== 8);
    if (ownPot !== undefined) {
      const group = ballGroup(ownPot)!;
      state.groups[userId] = group;
      state.groups[opp] = group === 'solids' ? 'stripes' : 'solids';
      state.openTable = false;
    }
  }

  if (eightPotted) {
    const cleared = !state.openTable && remainingInGroup(state, userId) === 0;
    state.phase = 'done';
    if (foul || !cleared) {
      state.winnerId = opp;
      state.endReason = foul === 'scratch' ? 'foul-eight' : 'eight-early';
      state.lastEvent = 'Potted the 8-ball early — loses the game';
    } else {
      state.winnerId = userId;
      state.endReason = 'eight-ball';
      state.lastEvent = 'Sank the 8-ball — wins the game!';
    }
    state.lastShot = { frames, potted, foul };
    state.version++;
    return { frames, potted, foul };
  }

  if (state.phase === 'break') state.phase = 'play';

  if (foul) {
    state.turnIndex = state.turnIndex === 0 ? 1 : 0;
    state.ballInHand = true;
    state.lastEvent =
      foul === 'scratch'
        ? 'Scratched — opponent gets ball in hand'
        : foul === 'no-contact'
          ? 'Hit nothing — opponent gets ball in hand'
          : 'Hit the wrong ball first — opponent gets ball in hand';
  } else {
    const group = state.groups[userId];
    const potOwn = group != null && potted.some((id) => ballGroup(id) === group);
    state.ballInHand = false;
    if (potOwn) {
      state.lastEvent = 'Potted — shoot again';
    } else {
      state.turnIndex = state.turnIndex === 0 ? 1 : 0;
      state.lastEvent = 'Turn passes';
    }
  }

  state.lastShot = { frames, potted, foul };
  state.version++;
  return { frames, potted, foul };
}

export function poolForfeit(state: PoolState, userId: string): void {
  if (state.phase === 'done') return;
  state.phase = 'done';
  state.winnerId = opponentOf(state, userId);
  state.endReason = 'forfeit';
  state.lastEvent = 'Opponent left — you win';
  state.version++;
}

/** Nothing is hidden in Pool — every ball is visible to both players. */
export function poolPublicState(state: PoolState): PoolPublicState {
  return {
    ...state,
    balls: state.balls.map((b) => ({ ...b })),
    groups: { ...state.groups },
    powderLeft: { ...state.powderLeft },
    powderSpots: state.powderSpots.map((s) => ({ ...s })),
    lastShot: state.lastShot
      ? {
          foul: state.lastShot.foul,
          potted: [...state.lastShot.potted],
          frames: state.lastShot.frames.map((f) => f.map((p) => ({ ...p }))),
        }
      : null,
  };
}
