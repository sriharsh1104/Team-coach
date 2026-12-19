import {
  SUDOKU_HINTS,
  createSudokuState,
  sudokuForfeit,
  sudokuHint,
  sudokuPlace,
  sudokuPublicState,
} from './sudoku.engine';

const A = 'alice';
const B = 'bob';
const SEED = 12345;

const firstEmpty = (g: number[]) => g.indexOf(0);
const wrongValue = (sol: number) => (sol % 9) + 1;

describe('sudoku engine', () => {
  it('starts with a valid puzzle and the first player to move', () => {
    const s = createSudokuState([A, B], SEED);
    expect(s.phase).toBe('play');
    expect(s.winnerId).toBeNull();
    expect(s.version).toBe(0);
    expect(s.turnId).toBe(A);
    expect(s.grid.filter((v) => v === 0).length).toBeGreaterThan(30);
    s.grid.forEach((v, i) => v !== 0 && expect(v).toBe(s.solution[i]));
    expect(() => createSudokuState([A], SEED)).toThrow();
    expect(() => createSudokuState([A, A], SEED)).toThrow();
    expect(() => createSudokuState(['a', 'b', 'c', 'd', 'e'], SEED)).toThrow();
  });

  it('applies a legal move, scores and passes the turn', () => {
    const s = createSudokuState([A, B], SEED);
    const cell = firstEmpty(s.grid);
    sudokuPlace(s, A, cell, s.solution[cell]);
    expect(s.grid[cell]).toBe(s.solution[cell]);
    expect(s.filledBy[cell]).toBe(A);
    expect(s.scores[A]).toBe(1);
    expect(s.turnId).toBe(B);
    expect(s.version).toBe(1);
  });

  it('costs a life for a wrong number and leaves the cell empty', () => {
    const s = createSudokuState([A, B], SEED);
    const cell = firstEmpty(s.grid);
    sudokuPlace(s, A, cell, wrongValue(s.solution[cell]));
    expect(s.grid[cell]).toBe(0);
    expect(s.lives[A]).toBe(2);
    expect(s.turnId).toBe(B);
  });

  it('rejects illegal moves', () => {
    const s = createSudokuState([A, B], SEED);
    const cell = firstEmpty(s.grid);
    const val = s.solution[cell];
    expect(() => sudokuPlace(s, B, cell, val)).toThrow('Not your turn');
    expect(() => sudokuPlace(s, 'eve', cell, val)).toThrow('Not a player');
    expect(() => sudokuPlace(s, A, 81, val)).toThrow('Invalid cell');
    expect(() => sudokuPlace(s, A, 1.5, val)).toThrow('Invalid cell');
    expect(() => sudokuPlace(s, A, cell, 0)).toThrow('Invalid value');
    expect(() => sudokuPlace(s, A, cell, 10)).toThrow('Invalid value');
    const given = s.given.indexOf(true);
    expect(() => sudokuPlace(s, A, given, s.solution[given])).toThrow('Cell already filled');
    expect(s.version).toBe(0);
  });

  it('uses hints without scoring, and limits them', () => {
    const s = createSudokuState([A, B], SEED);
    const cell = firstEmpty(s.grid);
    sudokuHint(s, A, cell);
    expect(s.grid[cell]).toBe(s.solution[cell]);
    expect(s.scores[A]).toBe(0);
    expect(s.hintsLeft[A]).toBe(SUDOKU_HINTS - 1);
    expect(s.turnId).toBe(B);
    s.hintsLeft[B] = 0;
    expect(() => sudokuHint(s, B, firstEmpty(s.grid))).toThrow('No hints left');
  });

  it('eliminates a player after three mistakes and crowns the last one standing', () => {
    const s = createSudokuState([A, B], SEED);
    for (let i = 0; i < 3; i++) {
      let c = firstEmpty(s.grid);
      sudokuPlace(s, A, c, s.solution[c]);
      c = firstEmpty(s.grid);
      sudokuPlace(s, B, c, wrongValue(s.solution[c]));
    }
    expect(s.out[B]).toBe(true);
    expect(s.phase).toBe('done');
    expect(s.winnerId).toBe(A);
    expect(() => sudokuPlace(s, A, firstEmpty(s.grid), 1)).toThrow('Game is over');
  });

  it('finishes when the board is complete and picks the top scorer or a tie', () => {
    const s = createSudokuState([A, B], SEED);
    while (s.phase === 'play') {
      const c = firstEmpty(s.grid);
      sudokuPlace(s, s.turnId!, c, s.solution[c]);
    }
    expect(s.grid).toEqual(s.solution);
    expect(s.turnId).toBeNull();
    if (s.scores[A] === s.scores[B]) {
      expect(s.isTie).toBe(true);
      expect(s.winnerId).toBeNull();
    } else {
      expect(s.winnerId).toBe(s.scores[A] > s.scores[B] ? A : B);
    }
  });

  it('handles forfeit in 2 and 3 player games', () => {
    const s = createSudokuState([A, B], SEED);
    sudokuForfeit(s, A);
    expect(s.phase).toBe('done');
    expect(s.winnerId).toBe(B);
    expect(() => sudokuForfeit(s, 'eve')).toThrow();
    const v = s.version;
    sudokuForfeit(s, B);
    expect(s.version).toBe(v);

    const t = createSudokuState([A, B, 'cara'], SEED);
    sudokuForfeit(t, A); // A's turn: passes to B
    expect(t.phase).toBe('play');
    expect(t.turnId).toBe(B);
    sudokuForfeit(t, 'cara'); // not cara's turn: B keeps it, then wins as last standing
    expect(t.phase).toBe('done');
    expect(t.winnerId).toBe(B);
  });

  it('never leaks the solution in public state', () => {
    const s = createSudokuState([A, B], SEED);
    const p = sudokuPublicState(s);
    expect(Object.keys(p)).not.toContain('solution');
    p.grid[firstEmpty(s.grid)] = 9;
    expect(s.grid.filter((v) => v === 0).length).toBe(p.grid.filter((v) => v === 0).length + 1);
    expect(p.remaining).toHaveLength(9);
  });
});
