import {
  BALL_RADIUS,
  POCKETS,
  TABLE_HEIGHT,
  TABLE_WIDTH,
  PoolState,
  ballGroup,
  createPoolState,
  currentShooter,
  poolApplyPowder,
  poolForfeit,
  poolPublicState,
  poolShoot,
  remainingInGroup,
} from './pool.engine';
import { frictionAt } from './powder';

const A = 'a';
const B = 'b';

function fresh(): PoolState {
  return createPoolState([A, B]);
}

/** Puts a single ball at an exact spot, leaving every other ball as racked. */
function placeBall(state: PoolState, id: number, x: number, y: number) {
  state.balls[id].x = x;
  state.balls[id].y = y;
  state.balls[id].potted = false;
}

describe('pool engine — setup', () => {
  it('racks 16 balls with the eight-ball dead centre of the third row', () => {
    const state = fresh();
    expect(state.balls).toHaveLength(16);
    expect(state.balls.every((b) => !b.potted)).toBe(true);
    // Row 2 (0-indexed) is [3, 8, 10] — 8 is the middle seat, so it shares
    // its x with 3 and 10, and sits exactly between their y's.
    expect(state.balls[8].x).toBe(state.balls[3].x);
    expect(state.balls[8].x).toBe(state.balls[10].x);
    expect(state.balls[8].y).toBeCloseTo((state.balls[3].y + state.balls[10].y) / 2);
  });

  it('starts open, on the break, with seat 0 to shoot and no groups assigned', () => {
    const state = fresh();
    expect(state.phase).toBe('break');
    expect(state.openTable).toBe(true);
    expect(currentShooter(state)).toBe(A);
    expect(state.groups[A]).toBeNull();
    expect(state.groups[B]).toBeNull();
    expect(state.ballInHand).toBe(false);
  });

  it('classifies ball groups correctly, with no group for the cue or the eight', () => {
    expect(ballGroup(0)).toBeNull();
    expect(ballGroup(1)).toBe('solids');
    expect(ballGroup(7)).toBe('solids');
    expect(ballGroup(8)).toBeNull();
    expect(ballGroup(9)).toBe('stripes');
    expect(ballGroup(15)).toBe('stripes');
  });

  it('has no "remaining" to clear until the table is no longer open', () => {
    const state = fresh();
    expect(remainingInGroup(state, A)).toBe(Infinity);
  });
});

describe('pool engine — shooting', () => {
  it('rejects a shot from whoever is not up', () => {
    const state = fresh();
    expect(() => poolShoot(state, B, 0, 0.5)).toThrow(/Not your turn/);
  });

  it('a shot with zero power touches nothing and is a foul', () => {
    const state = fresh();
    const result = poolShoot(state, A, 0, 0);
    expect(result.foul).toBe('no-contact');
    expect(result.potted).toEqual([]);
    // Possession passes, and the foul hands the table over ball-in-hand.
    expect(currentShooter(state)).toBe(B);
    expect(state.ballInHand).toBe(true);
    expect(state.phase).toBe('play'); // the break shot still counts as taken
  });

  it('refuses a second shot once the game is already over', () => {
    const state = fresh();
    state.phase = 'done';
    expect(() => poolShoot(state, A, 0, 0.5)).toThrow(/Game is over/);
  });

  it('demands a cue-ball spot when ball-in-hand, and refuses a shot without one', () => {
    const state = fresh();
    state.ballInHand = true;
    expect(() => poolShoot(state, A, 0, 0.5)).toThrow(/Place the cue ball/);
  });

  it('pots a ball sitting directly in the cue ball\'s path, and assigns groups off it', () => {
    const state = fresh();
    // Move every other ball well out of the way first.
    for (const b of state.balls) if (b.id !== 0 && b.id !== 4) placeBall(state, b.id, TABLE_WIDTH - 5, TABLE_HEIGHT - 5);
    // Ball 4 (solids) sits on the top-middle pocket's line, far enough from
    // the pocket mouth that it has to be struck there, not just sitting in
    // it; the cue sits two radii below, ready to send it straight up.
    placeBall(state, 4, TABLE_WIDTH / 2, 15);
    placeBall(state, 0, TABLE_WIDTH / 2, 15 + BALL_RADIUS * 2 + 0.01);

    const result = poolShoot(state, A, -Math.PI / 2, 0.5); // aim straight "up" the table toward the pocket
    expect(result.potted).toContain(4);
    expect(result.foul).toBeNull();
    expect(state.groups[A]).toBe('solids');
    expect(state.groups[B]).toBe('stripes');
    expect(state.openTable).toBe(false);
    // Potted your own ball — you shoot again.
    expect(currentShooter(state)).toBe(A);
    expect(state.ballInHand).toBe(false);
  });

  it('scratching is always a foul, even on an otherwise-clean shot', () => {
    const state = fresh();
    const pocket = POCKETS[0];
    for (const b of state.balls) if (b.id !== 0) placeBall(state, b.id, TABLE_WIDTH - 5, TABLE_HEIGHT - 5);
    placeBall(state, 0, pocket.x, pocket.y + BALL_RADIUS);
    const result = poolShoot(state, A, Math.PI / 2, 0.2); // straight down into the corner pocket
    expect(result.potted).toContain(0);
    expect(result.foul).toBe('scratch');
    expect(currentShooter(state)).toBe(B);
    expect(state.ballInHand).toBe(true);
  });

  it('hitting the wrong group first is a foul once the table is no longer open', () => {
    const state = fresh();
    state.openTable = false;
    state.groups[A] = 'solids';
    state.groups[B] = 'stripes';
    placeBall(state, 0, 20, TABLE_HEIGHT / 2);
    for (const b of state.balls) if (b.id !== 0 && b.id !== 9) placeBall(state, b.id, TABLE_WIDTH - 5, TABLE_HEIGHT - 5);
    placeBall(state, 9, 20 + BALL_RADIUS * 2 + 0.01, TABLE_HEIGHT / 2); // a stripe, A's opponent's ball

    const result = poolShoot(state, A, 0, 0.3);
    expect(result.foul).toBe('wrong-ball-first');
    expect(currentShooter(state)).toBe(B);
    expect(state.ballInHand).toBe(true);
  });

  it('sinking the eight-ball after clearing your group wins the game', () => {
    const state = fresh();
    state.openTable = false;
    state.groups[A] = 'solids';
    state.groups[B] = 'stripes';
    for (const b of state.balls) {
      if (b.id === 0 || b.id === 8) continue;
      b.potted = true; // every solid and stripe already gone
    }
    placeBall(state, 8, TABLE_WIDTH / 2, 15);
    placeBall(state, 0, TABLE_WIDTH / 2, 15 + BALL_RADIUS * 2 + 0.01);

    const result = poolShoot(state, A, -Math.PI / 2, 0.5);
    expect(result.potted).toContain(8);
    expect(result.foul).toBeNull();
    expect(state.phase).toBe('done');
    expect(state.winnerId).toBe(A);
    expect(state.endReason).toBe('eight-ball');
  });

  it('sinking the eight-ball before clearing your group loses the game instead', () => {
    const state = fresh();
    state.openTable = false;
    state.groups[A] = 'solids';
    state.groups[B] = 'stripes';
    // Ball 1 is left on the table — A has not cleared solids yet.
    for (const b of state.balls) if (b.id !== 0 && b.id !== 8) placeBall(state, b.id, TABLE_WIDTH - 5, TABLE_HEIGHT - 5);
    placeBall(state, 8, TABLE_WIDTH / 2, 15);
    placeBall(state, 0, TABLE_WIDTH / 2, 15 + BALL_RADIUS * 2 + 0.01);

    const result = poolShoot(state, A, -Math.PI / 2, 0.5);
    expect(result.potted).toContain(8);
    expect(state.phase).toBe('done');
    expect(state.winnerId).toBe(B);
    expect(state.endReason).toBe('eight-early');
  });

  it('respots the cue ball exactly where ball-in-hand places it', () => {
    const state = fresh();
    state.ballInHand = true;
    for (const b of state.balls) if (b.id !== 0) placeBall(state, b.id, TABLE_WIDTH - 5, TABLE_HEIGHT - 5);
    // Zero power is still a shot taken — it just touches nothing, which is
    // its own foul and keeps ball-in-hand alive, now for the other side.
    poolShoot(state, A, 0, 0, { x: 50, y: 30 });
    expect(state.balls[0].x).toBe(50);
    expect(state.balls[0].y).toBe(30);
    expect(currentShooter(state)).toBe(B);
    expect(state.ballInHand).toBe(true);
  });

  it('ends every shot with the balls resting exactly where the final frame says', () => {
    const state = fresh();
    const result = poolShoot(state, A, 0, 0.5);
    const lastFrame = result.frames[result.frames.length - 1];
    state.balls.forEach((b, i) => {
      if (!b.potted) {
        expect(b.x).toBeCloseTo(lastFrame[i].x);
        expect(b.y).toBeCloseTo(lastFrame[i].y);
      }
    });
  });
});

describe('pool engine — forfeit and public state', () => {
  it('hands the win to whoever is left', () => {
    const state = fresh();
    poolForfeit(state, A);
    expect(state.phase).toBe('done');
    expect(state.winnerId).toBe(B);
    expect(state.endReason).toBe('forfeit');
  });

  it('is idempotent once the game is already over', () => {
    const state = fresh();
    poolForfeit(state, A);
    poolForfeit(state, B);
    expect(state.winnerId).toBe(B); // the second call is a no-op
  });

  it('builds a public state with copies, not references', () => {
    const state = fresh();
    const view = poolPublicState(state);
    view.balls[0].x = 999;
    expect(state.balls[0].x).not.toBe(999);
  });
});

describe('pool engine — powder', () => {
  it('starts each player with 5 powder uses and a dry table', () => {
    const state = fresh();
    expect(state.powderLeft[A]).toBe(5);
    expect(state.powderLeft[B]).toBe(5);
    expect(state.powderSpots).toEqual([]);
  });

  it('places a powder spot where the player taps', () => {
    const state = fresh();
    poolApplyPowder(state, A, { x: 80, y: 40 });
    expect(state.powderLeft[A]).toBe(4);
    expect(state.powderSpots).toHaveLength(1);
    expect(state.powderSpots[0]).toMatchObject({ x: 80, y: 40, by: A });
  });

  it('refuses a sixth use for the same player', () => {
    const state = fresh();
    for (let i = 0; i < 5; i++) poolApplyPowder(state, A, { x: 20 + i * 10, y: 40 });
    expect(() => poolApplyPowder(state, A, { x: 50, y: 50 })).toThrow(/No powder left/);
    expect(state.powderSpots).toHaveLength(5);
  });

  it('makes cloth under a dust patch noticeably slicker', () => {
    const dry = frictionAt(70, 50, 50, []);
    const wet = frictionAt(70, 50, 50, [{ x: 50, y: 50, by: A }]);
    expect(wet).toBeLessThan(dry * 0.75);
  });
});
