/**
 * Color Stack — a 2–4 player race, everyone sorting their own tubes.
 *
 * Every player is dealt the same shuffled layout: seven tubes of ten balls,
 * two colours mixed into each, plus two empty tubes to work with. You may
 * move the top run of same-coloured balls from one of your own tubes onto
 * another, as long as the destination is empty or already showing that
 * colour and has the room. First player to get every colour into its own
 * tube wins — nobody waits a turn, because nobody can touch anyone else's
 * board.
 *
 * Two empty tubes is not a difficulty knob, it is what makes every shuffle
 * solvable: with two spares you can always walk one colour at a time out
 * of the way and down into its own tube, selection-sort style.
 */

export const COLOR_STACK_COLORS = [
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'purple',
  'pink',
] as const;
export type ColorStackColor = (typeof COLOR_STACK_COLORS)[number];

export const COLOR_STACK_BALLS_PER_COLOR = 10;
export const COLOR_STACK_TUBE_CAPACITY = COLOR_STACK_BALLS_PER_COLOR;
export const COLOR_STACK_EXTRA_TUBES = 2;
export const COLOR_STACK_TUBE_COUNT =
  COLOR_STACK_COLORS.length + COLOR_STACK_EXTRA_TUBES;
export const COLOR_STACK_MIN_PLAYERS = 2;
export const COLOR_STACK_MAX_PLAYERS = 4;

export type ColorStackPhase = 'play' | 'done';
export type ColorStackEndReason = 'sorted' | 'forfeit';

export type ColorStackBoard = {
  /** One array per tube, bottom of the stack first. */
  tubes: ColorStackColor[][];
  moves: number;
  /** Set to the move sequence number this board was completed on. */
  finishedAt: number | null;
};

export type ColorStackState = {
  playerIds: string[];
  boards: Record<string, ColorStackBoard>;
  phase: ColorStackPhase;
  winnerId: string | null;
  endReason: ColorStackEndReason | null;
  lastEvent: string | null;
  /** Ticks up on every move across every board, so finishes can be ordered. */
  moveSeq: number;
  version: number;
};

/** Same shape for everyone — watching the others sort is the whole race. */
export type ColorStackPublicState = ColorStackState;

/** Deterministic per-call shuffle when a seeded `rng` is passed in tests. */
function shuffledBalls(rng: () => number): ColorStackColor[] {
  const balls: ColorStackColor[] = [];
  for (const color of COLOR_STACK_COLORS) {
    for (let i = 0; i < COLOR_STACK_BALLS_PER_COLOR; i++) balls.push(color);
  }
  for (let i = balls.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [balls[i], balls[j]] = [balls[j], balls[i]];
  }
  return balls;
}

function dealTubes(rng: () => number): ColorStackColor[][] {
  const balls = shuffledBalls(rng);
  const tubes: ColorStackColor[][] = [];
  for (let t = 0; t < COLOR_STACK_COLORS.length; t++) {
    tubes.push(balls.slice(t * COLOR_STACK_BALLS_PER_COLOR, (t + 1) * COLOR_STACK_BALLS_PER_COLOR));
  }
  for (let i = 0; i < COLOR_STACK_EXTRA_TUBES; i++) tubes.push([]);
  return tubes;
}

export function createColorStackState(
  playerIds: string[],
  rng: () => number = Math.random,
): ColorStackState {
  if (
    playerIds.length < COLOR_STACK_MIN_PLAYERS ||
    playerIds.length > COLOR_STACK_MAX_PLAYERS
  ) {
    throw new Error(
      `Color Stack needs ${COLOR_STACK_MIN_PLAYERS}–${COLOR_STACK_MAX_PLAYERS} players`,
    );
  }
  // One shared shuffle, dealt fresh to every board: a fair race runs on who
  // sorts it fastest, not who got the easier mix.
  const layout = dealTubes(rng);
  const boards: Record<string, ColorStackBoard> = {};
  for (const id of playerIds) {
    boards[id] = {
      tubes: layout.map((tube) => [...tube]),
      moves: 0,
      finishedAt: null,
    };
  }
  return {
    playerIds: [...playerIds],
    boards,
    phase: 'play',
    winnerId: null,
    endReason: null,
    lastEvent: 'Sort your tubes — first one done wins',
    moveSeq: 0,
    version: 1,
  };
}

/** A tube is "solved" once it is empty, or full of a single colour. */
function tubeSolved(tube: ColorStackColor[]): boolean {
  if (tube.length === 0) return true;
  if (tube.length !== COLOR_STACK_TUBE_CAPACITY) return false;
  return tube.every((c) => c === tube[0]);
}

function boardSolved(board: ColorStackBoard): boolean {
  return board.tubes.every(tubeSolved);
}

/** How many balls of the destination's colour this move would add — 0 if illegal. */
function runLength(tube: ColorStackColor[]): number {
  if (tube.length === 0) return 0;
  const top = tube[tube.length - 1];
  let run = 1;
  while (run < tube.length && tube[tube.length - 1 - run] === top) run++;
  return run;
}

/**
 * Move the top run of same-coloured balls from one of your own tubes to
 * another. Returns how many balls actually moved and whether that finished
 * your board.
 */
export function colorStackMove(
  state: ColorStackState,
  userId: string,
  from: number,
  to: number,
): { moved: number; finished: boolean } {
  if (state.phase !== 'play') throw new Error('Game is over');
  const board = state.boards[userId];
  if (!board) throw new Error('You are not in this match');
  if (board.finishedAt !== null) throw new Error('Your board is already sorted');
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 0 ||
    to < 0 ||
    from >= COLOR_STACK_TUBE_COUNT ||
    to >= COLOR_STACK_TUBE_COUNT
  ) {
    throw new Error('Pick two tubes on your own board');
  }
  if (from === to) throw new Error('Pick two different tubes');

  const source = board.tubes[from];
  if (source.length === 0) throw new Error('That tube is empty');
  const dest = board.tubes[to];
  if (dest.length >= COLOR_STACK_TUBE_CAPACITY) throw new Error('That tube is full');

  const color = source[source.length - 1];
  if (dest.length > 0 && dest[dest.length - 1] !== color) {
    throw new Error('Colours do not match');
  }

  const room = COLOR_STACK_TUBE_CAPACITY - dest.length;
  const moved = Math.min(runLength(source), room);

  const lifted = source.splice(source.length - moved, moved);
  dest.push(...lifted);
  board.moves += 1;
  state.moveSeq += 1;
  state.version += 1;

  const finished = boardSolved(board);
  if (finished) {
    // `state.phase` is guaranteed 'play' here — the guard at the top of this
    // function already rejects a move once the race is done.
    board.finishedAt = state.moveSeq;
    state.phase = 'done';
    state.winnerId = userId;
    state.endReason = 'sorted';
    state.lastEvent = 'Sorted every tube — wins the race!';
  } else {
    state.lastEvent = `Moved ${moved} ${color} ball${moved === 1 ? '' : 's'}`;
  }

  return { moved, finished };
}

export function colorStackForfeit(state: ColorStackState, userId: string): void {
  if (state.phase === 'done') return;
  const idx = state.playerIds.indexOf(userId);
  if (idx < 0) return;

  state.playerIds.splice(idx, 1);
  delete state.boards[userId];
  state.version += 1;

  if (state.playerIds.length <= 1) {
    state.phase = 'done';
    state.winnerId = state.playerIds[0] ?? null;
    state.endReason = 'forfeit';
    state.lastEvent = state.playerIds[0] ? 'Opponent left — you win' : 'Everyone left the race';
    return;
  }
  state.lastEvent = 'A player left the race';
}

export function colorStackPublicState(state: ColorStackState): ColorStackPublicState {
  const boards: Record<string, ColorStackBoard> = {};
  for (const [id, board] of Object.entries(state.boards)) {
    boards[id] = {
      tubes: board.tubes.map((tube) => [...tube]),
      moves: board.moves,
      finishedAt: board.finishedAt,
    };
  }
  return {
    ...state,
    playerIds: [...state.playerIds],
    boards,
  };
}
