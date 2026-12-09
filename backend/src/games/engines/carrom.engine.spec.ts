import {
  BOARD_SIZE,
  CarromState,
  baselineSpot,
  carromApplyPowder,
  carromForfeit,
  carromPublicState,
  carromStrike,
  createCarromState,
  currentShooter,
  pieceKind,
} from './carrom.engine';
import { frictionAt } from './powder';

const A = 'a';
const B = 'b';
const C = 'c';
const D = 'd';

/** A spot nowhere near any corner pocket and off every shot line these tests use. */
const PARK = { x: 30, y: 100 };
/** Far from the 'bottom' baseline — straight shots there cross the whole
 * board instead of grazing the nearby rail, so they actually reach it. */
const CORNER = { x: 0, y: 0 };

function fresh(players: string[] = [A, B]): CarromState {
  return createCarromState(players);
}

function place(state: CarromState, id: number, x: number, y: number) {
  state.pieces[id].x = x;
  state.pieces[id].y = y;
  state.pieces[id].potted = false;
}

/** Parks every coin and the queen out of the way, except the ids listed. */
function clearBoard(state: CarromState, keep: number[] = []) {
  for (const p of state.pieces) {
    if (p.id === 0 || keep.includes(p.id)) continue;
    place(state, p.id, PARK.x, PARK.y);
  }
}

/** The straight line from a shooter's baseline to a board corner. */
function lineToCorner(state: CarromState, userId: string, corner: { x: number; y: number }) {
  const base = baselineSpot(state.sides[userId]);
  const dx = corner.x - base.x;
  const dy = corner.y - base.y;
  const dist = Math.hypot(dx, dy);
  return { base, angle: Math.atan2(dy, dx), ux: dx / dist, uy: dy / dist };
}

describe('carrom engine — setup', () => {
  it('rejects fewer than 2 or more than 4 players', () => {
    expect(() => createCarromState([A])).toThrow(/2–4/);
    expect(() => createCarromState([A, B, C, D, 'e'])).toThrow(/2–4/);
  });

  it('seats 2, 3 and 4 players on different sides of the board', () => {
    expect(new Set(Object.values(fresh([A, B]).sides)).size).toBe(2);
    expect(new Set(Object.values(fresh([A, B, C]).sides)).size).toBe(3);
    expect(new Set(Object.values(fresh([A, B, C, D]).sides)).size).toBe(4);
  });

  it('racks 1 queen and 18 coins around the centre, all on the board', () => {
    const state = fresh();
    expect(state.pieces).toHaveLength(20); // striker + queen + 18 coins
    expect(pieceKind(0)).toBe('striker');
    expect(pieceKind(1)).toBe('queen');
    for (let id = 2; id <= 19; id++) expect(pieceKind(id)).toBe('coin');
    expect(state.pieces.filter((p) => pieceKind(p.id) === 'coin')).toHaveLength(18);
    expect(state.pieces.every((p) => !p.potted || p.id === 0)).toBe(true);
  });

  it('starts everyone on zero and seat 0 to break', () => {
    const state = fresh([A, B, C]);
    expect(state.scores).toEqual({ a: 0, b: 0, c: 0 });
    expect(currentShooter(state)).toBe(A);
    expect(state.phase).toBe('play');
    expect(state.pendingQueen).toBeNull();
  });

  it('spots the striker on the breaker\'s baseline, visible, before anyone has struck', () => {
    const state = fresh();
    expect(state.pieces[0].potted).toBe(false);
    expect(state.pieces[0]).toMatchObject(baselineSpot(state.sides[A]));
  });
});

describe('carrom engine — striking', () => {
  it('rejects a shot from whoever is not up', () => {
    const state = fresh();
    expect(() => carromStrike(state, B, 0, 0.5)).toThrow(/Not your turn/);
  });

  it('refuses a shot once the game is over', () => {
    const state = fresh();
    state.phase = 'done';
    expect(() => carromStrike(state, A, 0, 0.5)).toThrow(/Game is over/);
  });

  it('pots a coin sitting on the line to a corner, scores it, and keeps the turn', () => {
    const state = fresh();
    clearBoard(state);
    const { base, angle, ux, uy } = lineToCorner(state, A, CORNER);
    place(state, 5, base.x + ux * 40, base.y + uy * 40);

    const result = carromStrike(state, A, angle, 1);
    expect(result.potted).toContain(5);
    expect(result.foul).toBeNull();
    expect(state.scores[A]).toBe(1);
    expect(currentShooter(state)).toBe(A); // potted — shoots again
  });

  it('passes the turn when nothing is potted', () => {
    const state = fresh();
    clearBoard(state);
    const result = carromStrike(state, A, 0, 0.05); // weak, aimed at nothing
    expect(result.potted).toEqual([]);
    expect(currentShooter(state)).toBe(B);
  });

  it('re-spots the striker, visible, on the next shooter\'s own baseline — not wherever the last stroke left it', () => {
    const state = fresh();
    clearBoard(state);
    carromStrike(state, A, 0, 0.05); // weak, aimed at nothing — turn passes to B
    expect(state.pieces[0].potted).toBe(false);
    expect(state.pieces[0]).toMatchObject(baselineSpot(state.sides[B]));
  });

  it('re-spots the striker on the same shooter\'s baseline when they pot and shoot again', () => {
    const state = fresh();
    clearBoard(state);
    const { base, angle, ux, uy } = lineToCorner(state, A, CORNER);
    place(state, 5, base.x + ux * 40, base.y + uy * 40);
    carromStrike(state, A, angle, 1); // pots coin 5 — A shoots again
    expect(currentShooter(state)).toBe(A);
    expect(state.pieces[0].potted).toBe(false);
    expect(state.pieces[0]).toMatchObject(baselineSpot(state.sides[A]));
  });

  it('a scratch is a foul and passes the turn', () => {
    const state = fresh();
    clearBoard(state);
    // Nothing in the way — send the striker itself straight into a corner.
    const { angle } = lineToCorner(state, A, CORNER);
    const result = carromStrike(state, A, angle, 1);

    expect(result.potted).toEqual([0]);
    expect(result.foul).toBe('scratch');
    expect(currentShooter(state)).toBe(B);
    // Scratching leaves the physics engine's own potted:true on the striker
    // — it must still come back visible for whoever shoots next, not stay
    // hidden off the board.
    expect(state.pieces[0].potted).toBe(false);
    expect(state.pieces[0]).toMatchObject(baselineSpot(state.sides[B]));
  });

  it("a scratch voids anything else that stroke potted, uncredited", () => {
    const state = fresh();
    clearBoard(state);
    // The striker genuinely travels into one corner; a second coin is
    // already resting at a different one — both drop in the same stroke.
    place(state, 5, BOARD_SIZE - 6, 6);
    const { angle } = lineToCorner(state, A, CORNER);

    const result = carromStrike(state, A, angle, 1);
    expect(result.potted).toEqual(expect.arrayContaining([0, 5]));
    expect(result.foul).toBe('scratch');
    expect(state.scores[A]).toBe(0); // whatever else dropped isn't credited
    expect(state.pieces[5].potted).toBe(false); // put back
    expect(currentShooter(state)).toBe(B);
  });

  it('potting the queen alone holds it pending and keeps the turn, scoring nothing yet', () => {
    const state = fresh();
    clearBoard(state, [1]);
    const { base, angle, ux, uy } = lineToCorner(state, A, CORNER);
    place(state, 1, base.x + ux * 40, base.y + uy * 40);

    const result = carromStrike(state, A, angle, 1);
    expect(result.potted).toContain(1);
    expect(state.pendingQueen).toBe(A);
    expect(state.scores[A]).toBe(0);
    expect(currentShooter(state)).toBe(A);
  });

  it('covers a pending queen on the very next stroke for the +3 bonus', () => {
    const state = fresh();
    state.pendingQueen = A;
    state.pieces[1].potted = true;
    clearBoard(state);
    const { base, angle, ux, uy } = lineToCorner(state, A, CORNER);
    place(state, 6, base.x + ux * 40, base.y + uy * 40);

    const result = carromStrike(state, A, angle, 1);
    expect(result.queenCovered).toBe(true);
    expect(state.scores[A]).toBe(1 + 3); // the coin, plus the queen bonus
    expect(state.pendingQueen).toBeNull();
  });

  it('respots the queen to the centre if the cover attempt fails', () => {
    const state = fresh();
    state.pendingQueen = A;
    state.pieces[1].potted = true;
    clearBoard(state);

    carromStrike(state, A, 0, 0.05); // misses everything
    expect(state.pendingQueen).toBeNull();
    expect(state.pieces[1].potted).toBe(false);
    expect(state.pieces[1].x).toBeCloseTo(BOARD_SIZE / 2);
    expect(state.pieces[1].y).toBeCloseTo(BOARD_SIZE / 2);
    expect(state.scores[A]).toBe(0);
    expect(currentShooter(state)).toBe(B);
  });

  it('covers the queen immediately when both it and a coin drop in the same stroke', () => {
    const state = fresh();
    clearBoard(state);
    // Each already resting right at a different pocket's mouth — a harmless
    // tap is enough for both to fall in the same instant, which is all this
    // is checking: the same-stroke cover rule, not the shot that causes it.
    place(state, 1, 6, 6);
    place(state, 6, BOARD_SIZE - 6, 6);

    const result = carromStrike(state, A, Math.PI, 0.1); // aimed away from both
    expect(result.potted).toEqual(expect.arrayContaining([1, 6]));
    expect(result.foul).toBeNull();
    expect(result.queenCovered).toBe(true);
    expect(state.scores[A]).toBe(1 + 3);
    expect(state.pendingQueen).toBeNull();
  });

  it('ends the game once every coin is gone, crediting the highest score', () => {
    const state = fresh();
    clearBoard(state);
    for (let id = 2; id <= 19; id++) state.pieces[id].potted = true;
    state.scores[A] = 4;
    state.scores[B] = 2;

    const result = carromStrike(state, A, 0, 0.05); // the stroke that clears the last coin

    expect(result).toBeTruthy();
    expect(state.phase).toBe('done');
    expect(state.winnerId).toBe(A);
    expect(state.endReason).toBe('cleared');
  });

  it('calls a tied score a draw', () => {
    const state = fresh();
    clearBoard(state);
    for (let id = 2; id <= 19; id++) state.pieces[id].potted = true;
    state.scores[A] = 3;
    state.scores[B] = 3;

    carromStrike(state, A, 0, 0.05);
    expect(state.phase).toBe('done');
    expect(state.winnerId).toBeNull();
  });
});

describe('carrom engine — forfeit and public state', () => {
  it('hands the win to whoever is left', () => {
    const state = fresh();
    carromForfeit(state, A);
    expect(state.phase).toBe('done');
    expect(state.winnerId).toBe(B);
    expect(state.endReason).toBe('forfeit');
  });

  it('keeps a 3-player game going when one player leaves', () => {
    const state = fresh([A, B, C]);
    carromForfeit(state, A);
    expect(state.phase).toBe('play');
    expect(state.playerIds).toEqual([B, C]);
    expect(currentShooter(state)).toBe(B);
  });

  it('clears a pending queen if its holder forfeits', () => {
    const state = fresh([A, B, C]);
    state.pendingQueen = A;
    carromForfeit(state, A);
    expect(state.pendingQueen).toBeNull();
  });

  it('builds a public state with copies, not references', () => {
    const state = fresh();
    const view = carromPublicState(state);
    view.pieces[1].x = 999;
    view.scores[A] = 999;
    expect(state.pieces[1].x).not.toBe(999);
    expect(state.scores[A]).not.toBe(999);
  });
});

describe('carrom engine — powder', () => {
  it('starts each player with 5 powder uses and a dry board', () => {
    const state = fresh([A, B, C]);
    expect(state.powderLeft[A]).toBe(5);
    expect(state.powderLeft[C]).toBe(5);
    expect(state.powderSpots).toEqual([]);
  });

  it('places a powder spot where the player taps', () => {
    const state = fresh();
    carromApplyPowder(state, B, { x: 100, y: 120 });
    expect(state.powderLeft[B]).toBe(4);
    expect(state.powderSpots[0]).toMatchObject({ x: 100, y: 120, by: B });
  });

  it('refuses a sixth use for the same player', () => {
    const state = fresh();
    for (let i = 0; i < 5; i++) carromApplyPowder(state, A, { x: 40 + i * 10, y: 80 });
    expect(() => carromApplyPowder(state, A, { x: 50, y: 50 })).toThrow(/No powder left/);
  });

  it('makes the board under a dust patch noticeably slicker', () => {
    const dry = frictionAt(55, 90, 90, []);
    const wet = frictionAt(55, 90, 90, [{ x: 90, y: 90, by: A }]);
    expect(wet).toBeLessThan(dry * 0.75);
  });
});
