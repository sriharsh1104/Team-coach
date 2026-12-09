/**
 * Carrom — 2–4 players, one shared board, a deterministic physics pass per
 * shot just like Pool.
 *
 * Real carrom assigns each of two players a colour (white/black) — a rule
 * that has nowhere to go for 3 or 4 players. This engine drops colour
 * ownership entirely: every coin is up for grabs, whoever pockets it scores
 * a point, and the queen is worth a bonus once "covered" — pocketed, then
 * followed by a coin on your very next stroke. One rule set, 2 to 4 players.
 *
 * Simplifications, deliberate and worth knowing:
 *  - No colour ownership, no teams/doubles.
 *  - A scratch (pocketing the striker) voids that stroke's pockets — they
 *    stay off the board, but nobody is credited for them — and ends the
 *    turn. No "give a coin back" penalty beyond that.
 *  - The striker always starts your turn at the centre of your own
 *    baseline — no sliding it into position first.
 */

import {
  POWDER_PER_PLAYER,
  PowderSpot,
  clampPowderPos,
  frictionAt,
} from './powder';

export const BOARD_SIZE = 200;
export const COIN_RADIUS = 5;
export const STRIKER_RADIUS = 6.5;
// Bigger than the wall-clamp radius lets in: a corner pocket's mouth sits
// exactly on the corner, a point no piece's centre can otherwise reach (the
// rail stops it a radius short first), so the capture zone has to reach
// past that gap for a reasonably-aimed corner shot to ever land.
export const POCKET_RADIUS = 14;
export const BASELINE_INSET = 22;

const DT = 1 / 120;
const FRICTION = 55; // units/s^2 — a felt board is slicker than baize
const MAX_SHOT_SPEED = 170;
// A real wooden rail is never a perfect mirror — it eats a little energy on
// every bounce. Without this, a piece could ping-pong wall to wall at full
// speed for far longer than friction alone would ever let it.
const RAIL_RESTITUTION = 0.92;
const MAX_STEPS = 120 * 8;
const SAMPLE_EVERY = 4;
const MAX_FRAMES = 200;
const MIN_SPEED = 0.05;
/** Each player may dust the board this many times per match. */
export const CARROM_POWDER_PER_PLAYER = POWDER_PER_PLAYER;
export type CarromPowderSpot = PowderSpot;

export const CARROM_MIN_PLAYERS = 2;
export const CARROM_MAX_PLAYERS = 4;

export type CarromSide = 'bottom' | 'right' | 'top' | 'left';

/** Which sides seat which seat count — spread across the board, not stacked. */
const SIDES_BY_COUNT: Record<number, CarromSide[]> = {
  2: ['bottom', 'top'],
  3: ['bottom', 'right', 'left'],
  4: ['bottom', 'right', 'top', 'left'],
};

export function baselineSpot(side: CarromSide): { x: number; y: number } {
  const c = BOARD_SIZE / 2;
  switch (side) {
    case 'bottom':
      return { x: c, y: BOARD_SIZE - BASELINE_INSET };
    case 'top':
      return { x: c, y: BASELINE_INSET };
    case 'left':
      return { x: BASELINE_INSET, y: c };
    case 'right':
      return { x: BOARD_SIZE - BASELINE_INSET, y: c };
  }
}

export type CarromPieceKind = 'striker' | 'queen' | 'coin';
export type CarromPiece = { id: number; x: number; y: number; potted: boolean };

export function pieceKind(id: number): CarromPieceKind {
  if (id === 0) return 'striker';
  if (id === 1) return 'queen';
  return 'coin';
}

export type CarromFoul = 'scratch' | null;
export type CarromEndReason = 'cleared' | 'forfeit' | null;

export type CarromShotResult = {
  frames: { x: number; y: number }[][];
  potted: number[];
  foul: CarromFoul;
  queenCovered: boolean;
};

export type CarromState = {
  playerIds: string[];
  sides: Record<string, CarromSide>;
  pieces: CarromPiece[];
  scores: Record<string, number>;
  turnIndex: number;
  phase: 'play' | 'done';
  /** Potted the queen, hasn't covered it with a coin yet — their very next stroke must. */
  pendingQueen: string | null;
  winnerId: string | null;
  endReason: CarromEndReason;
  lastShot: CarromShotResult | null;
  lastEvent: string | null;
  version: number;
  /** Remaining powder uses per player this match. */
  powderLeft: Record<string, number>;
  /** Dust patches the players placed — local slick spots on the board. */
  powderSpots: PowderSpot[];
};

export type CarromPublicState = CarromState;

export function currentShooter(state: CarromState): string {
  return state.playerIds[state.turnIndex];
}

/**
 * Parks the striker, visible and ready, at the current shooter's baseline.
 * Real carrom always re-places the striker at the start of every turn rather
 * than leaving it wherever the last stroke ended — this keeps the board's
 * idle state (between strokes, and before the very first one) matching that,
 * instead of showing the striker potted/invisible or sitting on someone
 * else's side.
 */
function respotStriker(state: CarromState): void {
  const spot = baselineSpot(state.sides[currentShooter(state)]);
  state.pieces[0].x = spot.x;
  state.pieces[0].y = spot.y;
  state.pieces[0].potted = false;
}

/** Evenly spaced points on a ring whose neighbours just touch — radius follows from coin count. */
function ringRadius(count: number): number {
  return COIN_RADIUS / Math.sin(Math.PI / count);
}

const RING1_IDS = [2, 11, 3, 12, 4, 13];
const RING2_IDS = [5, 14, 6, 15, 7, 16, 8, 17, 9, 18, 10, 19];

/**
 * `id` doubles as its index here, same convention as Pool's `balls` — index
 * 0 is the striker, 1 the queen, 2-19 the coins, so every other function
 * can look a piece up with a plain `pieces[id]` rather than a search.
 */
function rosette(): CarromPiece[] {
  const c = BOARD_SIZE / 2;
  const pieces: CarromPiece[] = [];
  pieces[0] = { id: 0, x: 0, y: 0, potted: true }; // placeholder — respotStriker places it once sides are assigned
  pieces[1] = { id: 1, x: c, y: c, potted: false };
  const r1 = ringRadius(RING1_IDS.length);
  RING1_IDS.forEach((id, i) => {
    const a = (i / RING1_IDS.length) * Math.PI * 2;
    pieces[id] = { id, x: c + Math.cos(a) * r1, y: c + Math.sin(a) * r1, potted: false };
  });
  const r2 = ringRadius(RING2_IDS.length);
  RING2_IDS.forEach((id, i) => {
    const a = (i / RING2_IDS.length) * Math.PI * 2 + Math.PI / RING2_IDS.length;
    pieces[id] = { id, x: c + Math.cos(a) * r2, y: c + Math.sin(a) * r2, potted: false };
  });
  return pieces;
}

export function createCarromState(playerIds: string[]): CarromState {
  if (playerIds.length < CARROM_MIN_PLAYERS || playerIds.length > CARROM_MAX_PLAYERS) {
    throw new Error(`Carrom needs ${CARROM_MIN_PLAYERS}–${CARROM_MAX_PLAYERS} players`);
  }
  const sideList = SIDES_BY_COUNT[playerIds.length];
  const sides: Record<string, CarromSide> = {};
  const scores: Record<string, number> = {};
  playerIds.forEach((id, i) => {
    sides[id] = sideList[i];
    scores[id] = 0;
  });
  const powderLeft: Record<string, number> = {};
  playerIds.forEach((id) => {
    powderLeft[id] = CARROM_POWDER_PER_PLAYER;
  });
  const state: CarromState = {
    playerIds: [...playerIds],
    sides,
    pieces: rosette(),
    scores,
    turnIndex: 0,
    phase: 'play',
    pendingQueen: null,
    winnerId: null,
    endReason: null,
    lastShot: null,
    lastEvent: `${playerIds[0]} breaks`,
    version: 1,
    powderLeft,
    powderSpots: [],
  };
  respotStriker(state);
  return state;
}

/** Trims a float to 2dp before it goes into a frame — a shot's worth of
 * frames (up to MAX_FRAMES, one per piece) is the single biggest payload
 * this app sends over a socket, and 0.01-unit precision on a 200-unit board
 * is invisible while cutting that payload roughly in half. */
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function simulateShot(
  initial: CarromPiece[],
  angle: number,
  power: number,
  powderSpots: PowderSpot[] = [],
): { frames: { x: number; y: number }[][]; potted: number[] } {
  const pieces = initial.map((p) => ({ ...p, vx: 0, vy: 0 }));
  const striker = pieces[0];
  striker.vx = Math.cos(angle) * MAX_SHOT_SPEED * power;
  striker.vy = Math.sin(angle) * MAX_SHOT_SPEED * power;
  const rail =
    RAIL_RESTITUTION + Math.min(0.05, powderSpots.length * 0.004);

  const potted: number[] = [];
  const frames: { x: number; y: number }[][] = [];

  const radiusOf = (p: { id: number }) => (p.id === 0 ? STRIKER_RADIUS : COIN_RADIUS);

  for (let step = 0; step < MAX_STEPS; step++) {
    for (let i = 0; i < pieces.length; i++) {
      if (pieces[i].potted) continue;
      for (let j = i + 1; j < pieces.length; j++) {
        if (pieces[j].potted) continue;
        const dx = pieces[j].x - pieces[i].x;
        const dy = pieces[j].y - pieces[i].y;
        const dist = Math.hypot(dx, dy);
        const minDist = radiusOf(pieces[i]) + radiusOf(pieces[j]);
        if (dist > 0 && dist < minDist) {
          const nx = dx / dist;
          const ny = dy / dist;
          const rel = (pieces[i].vx - pieces[j].vx) * nx + (pieces[i].vy - pieces[j].vy) * ny;
          if (rel > 0) {
            pieces[i].vx -= rel * nx;
            pieces[i].vy -= rel * ny;
            pieces[j].vx += rel * nx;
            pieces[j].vy += rel * ny;
          }
          const overlap = minDist - dist;
          pieces[i].x -= (nx * overlap) / 2;
          pieces[i].y -= (ny * overlap) / 2;
          pieces[j].x += (nx * overlap) / 2;
          pieces[j].y += (ny * overlap) / 2;
        }
      }
    }

    let moving = false;
    for (const p of pieces) {
      if (p.potted) continue;
      const r = radiusOf(p);
      // Move first, then check the pocket on where that actually lands: a
      // corner pocket's mouth sits exactly on a corner no piece's *centre*
      // can otherwise reach (the rail clamps it a radius short), so the
      // pocket has to get first look, before the rail would turn it away.
      p.x += p.vx * DT;
      p.y += p.vy * DT;
      const corners = [
        { x: 0, y: 0 },
        { x: BOARD_SIZE, y: 0 },
        { x: 0, y: BOARD_SIZE },
        { x: BOARD_SIZE, y: BOARD_SIZE },
      ];
      const pocket = corners.find((c) => Math.hypot(p.x - c.x, p.y - c.y) < POCKET_RADIUS);
      if (pocket) {
        p.potted = true;
        potted.push(p.id);
        continue;
      }
      if (p.x < r) {
        p.x = r;
        p.vx = -p.vx * rail;
      } else if (p.x > BOARD_SIZE - r) {
        p.x = BOARD_SIZE - r;
        p.vx = -p.vx * rail;
      }
      if (p.y < r) {
        p.y = r;
        p.vy = -p.vy * rail;
      } else if (p.y > BOARD_SIZE - r) {
        p.y = BOARD_SIZE - r;
        p.vy = -p.vy * rail;
      }
      const speed = Math.hypot(p.vx, p.vy);
      if (speed > 0) {
        const friction = frictionAt(FRICTION, p.x, p.y, powderSpots);
        const nextSpeed = Math.max(0, speed - friction * DT);
        const scale = nextSpeed / speed;
        p.vx *= scale;
        p.vy *= scale;
        if (nextSpeed > MIN_SPEED) moving = true;
      }
    }

    if (step % SAMPLE_EVERY === 0 && frames.length < MAX_FRAMES) {
      frames.push(pieces.map((p) => ({ x: round2(p.x), y: round2(p.y) })));
    }
    if (!moving) break;
  }

  frames.push(pieces.map((p) => ({ x: round2(p.x), y: round2(p.y) })));
  return { frames, potted };
}

/** Dust a spot on the board — spends one of this player's powder charges. */
export function carromApplyPowder(
  state: CarromState,
  userId: string,
  pos: { x: number; y: number },
): void {
  if (state.phase === 'done') throw new Error('Game is over');
  if (!state.playerIds.includes(userId)) throw new Error('Not in this match');
  if (!Number.isFinite(pos?.x) || !Number.isFinite(pos?.y)) {
    throw new Error('Pick a spot on the board');
  }
  const left = state.powderLeft[userId] ?? 0;
  if (left <= 0) throw new Error('No powder left');
  const spot = clampPowderPos(pos.x, pos.y, BOARD_SIZE, BOARD_SIZE, COIN_RADIUS);
  state.powderLeft[userId] = left - 1;
  state.powderSpots.push({ ...spot, by: userId });
  state.lastEvent = 'Powder dusted on the board';
  state.version++;
}

/** Coins still on the board — the game isn't over until every one is gone. */
function coinsRemaining(state: CarromState): number {
  return state.pieces.filter((p) => pieceKind(p.id) === 'coin' && !p.potted).length;
}

export function carromStrike(
  state: CarromState,
  userId: string,
  angle: number,
  power: number,
): CarromShotResult {
  if (state.phase === 'done') throw new Error('Game is over');
  if (currentShooter(state) !== userId) throw new Error('Not your turn');
  if (!Number.isFinite(angle) || !Number.isFinite(power)) {
    throw new Error('Aim and power are required');
  }

  const striker = state.pieces[0];
  const spot = baselineSpot(state.sides[userId]);
  striker.x = spot.x;
  striker.y = spot.y;
  striker.potted = false;

  const clampedPower = Math.min(1, Math.max(0, power));
  const { frames, potted } = simulateShot(
    state.pieces,
    angle,
    clampedPower,
    state.powderSpots,
  );

  const scratched = potted.includes(0);
  const queenPotted = potted.includes(1);
  const coinsPotted = potted.filter((id) => pieceKind(id) === 'coin');

  const last = frames[frames.length - 1];
  state.pieces.forEach((p, i) => {
    if (!p.potted) {
      p.x = last[i].x;
      p.y = last[i].y;
    }
  });
  if (!scratched) {
    for (const id of potted) state.pieces[id].potted = true;
  } else {
    // Voided — anything this stroke touched is put back on the table.
    for (const id of potted) {
      if (id === 0) continue;
      state.pieces[id].potted = false;
    }
  }

  let queenCovered = false;
  const wasPending = state.pendingQueen === userId;
  if (wasPending) {
    if (!scratched && coinsPotted.length > 0) {
      state.scores[userId] += 3;
      queenCovered = true;
    } else {
      // Not covered in time — back to the centre for anyone to re-claim.
      const queen = state.pieces[1];
      queen.potted = false;
      queen.x = BOARD_SIZE / 2;
      queen.y = BOARD_SIZE / 2;
    }
    state.pendingQueen = null;
  }

  let pottedSomething = false;
  if (!scratched) {
    if (coinsPotted.length > 0) {
      state.scores[userId] += coinsPotted.length;
      pottedSomething = true;
    }
    if (queenPotted) {
      pottedSomething = true;
      if (coinsPotted.length > 0 && !wasPending) {
        // Queen and a coin together, in one stroke — covered immediately.
        state.scores[userId] += 3;
        queenCovered = true;
      } else if (!wasPending) {
        state.pendingQueen = userId;
      }
    }
  } else if (queenPotted) {
    // Scratched while potting the queen — voided, straight back to the centre.
    const queen = state.pieces[1];
    queen.x = BOARD_SIZE / 2;
    queen.y = BOARD_SIZE / 2;
  }

  const foul: CarromFoul = scratched ? 'scratch' : null;

  if (coinsRemaining(state) === 0) {
    state.phase = 'done';
    state.endReason = 'cleared';
    const best = Math.max(...Object.values(state.scores));
    const leaders = state.playerIds.filter((id) => state.scores[id] === best);
    state.winnerId = leaders.length === 1 ? leaders[0] : null;
    state.lastEvent =
      state.winnerId === userId
        ? 'Board cleared — wins on points!'
        : state.winnerId
          ? 'Board cleared'
          : 'Board cleared — a tie';
    state.lastShot = { frames, potted, foul, queenCovered };
    state.version++;
    return { frames, potted, foul, queenCovered };
  }

  if (foul || !pottedSomething) {
    state.turnIndex = (state.turnIndex + 1) % state.playerIds.length;
    state.lastEvent = foul ? 'Scratched — turn passes' : 'Turn passes';
  } else {
    state.lastEvent = queenCovered
      ? 'Covered the queen — shoot again'
      : 'Potted — shoot again';
  }
  respotStriker(state);

  state.lastShot = { frames, potted, foul, queenCovered };
  state.version++;
  return { frames, potted, foul, queenCovered };
}

export function carromForfeit(state: CarromState, userId: string): void {
  if (state.phase === 'done') return;
  const idx = state.playerIds.indexOf(userId);
  if (idx < 0) return;

  const wasTheirTurn = state.turnIndex === idx;
  state.playerIds.splice(idx, 1);
  if (state.pendingQueen === userId) state.pendingQueen = null;

  if (state.playerIds.length <= 1) {
    state.phase = 'done';
    state.winnerId = state.playerIds[0] ?? null;
    state.endReason = 'forfeit';
    state.lastEvent = state.playerIds[0] ? 'Opponent left — you win' : 'Everyone left';
    return;
  }
  if (idx < state.turnIndex) state.turnIndex -= 1;
  if (wasTheirTurn) state.turnIndex = state.turnIndex % state.playerIds.length;
  state.turnIndex = state.turnIndex % state.playerIds.length;
  state.lastEvent = 'A player left the game';
  respotStriker(state);
}

export function carromPublicState(state: CarromState): CarromPublicState {
  return {
    ...state,
    playerIds: [...state.playerIds],
    sides: { ...state.sides },
    scores: { ...state.scores },
    powderLeft: { ...state.powderLeft },
    powderSpots: state.powderSpots.map((s) => ({ ...s })),
    pieces: state.pieces.map((p) => ({ ...p })),
    lastShot: state.lastShot
      ? {
          foul: state.lastShot.foul,
          potted: [...state.lastShot.potted],
          queenCovered: state.lastShot.queenCovered,
          frames: state.lastShot.frames.map((f) => f.map((p) => ({ ...p }))),
        }
      : null,
  };
}
