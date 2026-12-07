import {
  COLOR_STACK_BALLS_PER_COLOR,
  COLOR_STACK_COLORS,
  COLOR_STACK_TUBE_CAPACITY,
  COLOR_STACK_TUBE_COUNT,
  ColorStackState,
  colorStackForfeit,
  colorStackMove,
  colorStackPublicState,
  createColorStackState,
} from './colorStack.engine';

const A = 'a';
const B = 'b';
const C = 'c';

/**
 * A constant-zero rng still shuffles (Fisher–Yates swaps every index against
 * 0), just into one exact, known layout: each of the 7 colour tubes holds 9
 * of its own colour plus 1 ball belonging to the *next* colour's tube, and
 * tube 6's extra ball cycles back round to red. Tubes 7 and 8 are the two
 * spares. Every test below reasons about that fixed shuffle.
 */
function noShuffle(): number {
  return 0;
}

/**
 * The 13-move sequence that fully sorts a `noShuffle` board: unload each
 * tube's one "foreign" ball into a spare, slot the tube before it's foreign
 * ball into place to complete that tube, and carry the freed spare forward —
 * finishing by closing the cycle back onto tube 0.
 */
const SOLVE_MOVES: [number, number][] = [
  [1, 7],
  [0, 1],
  [2, 8],
  [7, 2],
  [3, 7],
  [8, 3],
  [4, 8],
  [7, 4],
  [5, 7],
  [8, 5],
  [6, 8],
  [7, 6],
  [8, 0],
];

function solve(state: ColorStackState, userId: string) {
  let last: ReturnType<typeof colorStackMove> | undefined;
  for (const [from, to] of SOLVE_MOVES) last = colorStackMove(state, userId, from, to);
  return last!;
}

describe('color stack engine', () => {
  it('rejects fewer than 2 or more than 4 players', () => {
    expect(() => createColorStackState([A])).toThrow(/2–4/);
    expect(() => createColorStackState([A, B, C, 'd', 'e'])).toThrow(/2–4/);
  });

  it('deals every player the same layout: 7 full tubes of 10, 2 empty', () => {
    const state = createColorStackState([A, B]);
    for (const id of [A, B]) {
      const board = state.boards[id];
      expect(board.tubes).toHaveLength(COLOR_STACK_TUBE_COUNT);
      const full = board.tubes.filter((t) => t.length === COLOR_STACK_TUBE_CAPACITY);
      const empty = board.tubes.filter((t) => t.length === 0);
      expect(full).toHaveLength(COLOR_STACK_COLORS.length);
      expect(empty).toHaveLength(2);
      expect(board.moves).toBe(0);
      expect(board.finishedAt).toBeNull();
    }
    // Same shuffle for everyone — a fair race, not a luckier board.
    expect(state.boards[A].tubes).toEqual(state.boards[B].tubes);
  });

  it('counts every colour exactly 10 times across one board', () => {
    const state = createColorStackState([A, B]);
    const counts: Record<string, number> = {};
    for (const tube of state.boards[A].tubes) {
      for (const ball of tube) counts[ball] = (counts[ball] ?? 0) + 1;
    }
    for (const color of COLOR_STACK_COLORS) {
      expect(counts[color]).toBe(COLOR_STACK_BALLS_PER_COLOR);
    }
  });

  it('moves just the top run onto an empty tube, and only on your own board', () => {
    const state = createColorStackState([A, B], noShuffle);
    // Tube 0 is 9 red with a lone orange on top — only that one ball moves.
    const result = colorStackMove(state, A, 0, 7);
    expect(result).toEqual({ moved: 1, finished: false });
    expect(state.boards[A].tubes[0]).toEqual(new Array(9).fill('red'));
    expect(state.boards[A].tubes[7]).toEqual(['orange']);
    expect(state.boards[A].moves).toBe(1);
    // Someone else's board is untouched.
    expect(state.boards[B].tubes[0]).toHaveLength(COLOR_STACK_BALLS_PER_COLOR);
    expect(state.boards[B].moves).toBe(0);
  });

  it('refuses a move onto a tube showing a different colour', () => {
    const state = createColorStackState([A, B], noShuffle);
    // Every colour tube starts already at capacity (9 + 1 foreign ball), so
    // draining tube 2's foreign top first is what leaves it room to refuse.
    colorStackMove(state, A, 2, 8); // tube2: 9 yellow, top yellow, room for 1
    expect(() => colorStackMove(state, A, 0, 2)).toThrow(/Colours do not match/);
  });

  it('refuses a move from an empty tube, or onto the same tube', () => {
    const state = createColorStackState([A, B], noShuffle);
    expect(() => colorStackMove(state, A, 7, 0)).toThrow(/empty/);
    expect(() => colorStackMove(state, A, 0, 0)).toThrow(/different tubes/);
  });

  it('refuses a move onto a tube that is already full', () => {
    const state = createColorStackState([A, B], noShuffle);
    colorStackMove(state, A, 0, 7); // tube0 -> 9 red; tube7 = [orange]
    colorStackMove(state, A, 0, 8); // tube0 empty; tube8 = 9 red
    colorStackMove(state, A, 6, 8); // tube8 tops up to 10 red — now full
    expect(state.boards[A].tubes[8]).toHaveLength(COLOR_STACK_TUBE_CAPACITY);
    // Tube 2's top colour is irrelevant — a full tube refuses anything.
    expect(() => colorStackMove(state, A, 2, 8)).toThrow(/full/);
  });

  it('rejects an out-of-range tube index', () => {
    const state = createColorStackState([A, B], noShuffle);
    expect(() => colorStackMove(state, A, -1, 0)).toThrow(/own board/);
    expect(() => colorStackMove(state, A, 0, COLOR_STACK_TUBE_COUNT)).toThrow(/own board/);
  });

  it('declares the first player to sort every tube the winner and ends the race', () => {
    const state = createColorStackState([A, B], noShuffle);
    const result = solve(state, A);

    expect(result.finished).toBe(true);
    expect(state.phase).toBe('done');
    expect(state.winnerId).toBe(A);
    expect(state.endReason).toBe('sorted');
    expect(state.boards[A].moves).toBe(SOLVE_MOVES.length);
    expect(state.boards[A].finishedAt).toBe(state.moveSeq);
    for (const color of COLOR_STACK_COLORS) {
      expect(
        state.boards[A].tubes.some(
          (t) => t.length === COLOR_STACK_TUBE_CAPACITY && t.every((c) => c === color),
        ),
      ).toBe(true);
    }
    // The race is over for everyone, not just the winner.
    expect(() => colorStackMove(state, B, 0, 7)).toThrow(/Game is over/);
  });

  it('refuses another move once your own board is already sorted', () => {
    const state = createColorStackState([A, B, C], noShuffle);
    solve(state, A);
    expect(() => colorStackMove(state, C, 0, 7)).toThrow(/Game is over/);
  });

  it('hands the win to whoever is left when every other player forfeits', () => {
    const state = createColorStackState([A, B, C]);
    colorStackForfeit(state, A);
    expect(state.phase).toBe('play');
    expect(state.playerIds).toEqual([B, C]);
    expect(state.boards[A]).toBeUndefined();

    colorStackForfeit(state, B);
    expect(state.phase).toBe('done');
    expect(state.winnerId).toBe(C);
    expect(state.endReason).toBe('forfeit');
  });

  it('builds a public state with copies, not references', () => {
    const state = createColorStackState([A, B], noShuffle);
    const view = colorStackPublicState(state);
    view.boards[A].tubes[0].push('pink');
    expect(state.boards[A].tubes[0]).not.toContain('pink');
  });
});
