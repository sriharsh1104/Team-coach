import {
  createTicTacToeState,
  tictactoeForfeit,
  tictactoePlaceMark,
  tictactoePublicState,
} from './tictactoe.engine';

const A = 'alice';
const B = 'bob';

describe('tictactoe engine', () => {
  it('starts with an empty board and first player to move', () => {
    const s = createTicTacToeState([A, B]);
    expect(s.phase).toBe('play');
    expect(s.winnerId).toBeNull();
    expect(s.board.every((c) => c === null)).toBe(true);
    expect(s.turnId).toBe(A);
    expect(s.marks).toEqual({ [A]: 'X', [B]: 'O' });
    expect(() => createTicTacToeState([A])).toThrow();
    expect(() => createTicTacToeState([A, A])).toThrow();
  });

  it('applies a legal move and passes the turn', () => {
    const s = createTicTacToeState([A, B]);
    tictactoePlaceMark(s, A, 4);
    expect(s.board[4]).toBe('X');
    expect(s.turnId).toBe(B);
    expect(s.version).toBe(2);
  });

  it('rejects illegal moves', () => {
    const s = createTicTacToeState([A, B]);
    expect(() => tictactoePlaceMark(s, B, 0)).toThrow('Not your turn');
    expect(() => tictactoePlaceMark(s, 'eve', 0)).toThrow('Not a player');
    expect(() => tictactoePlaceMark(s, A, 9)).toThrow('Invalid cell');
    expect(() => tictactoePlaceMark(s, A, 1.5)).toThrow('Invalid cell');
    expect(() => tictactoePlaceMark(s, A, '0')).toThrow('Invalid cell');
    tictactoePlaceMark(s, A, 0);
    expect(() => tictactoePlaceMark(s, B, 0)).toThrow('Cell already taken');
  });

  it('detects a win and blocks further moves', () => {
    const s = createTicTacToeState([A, B]);
    (
      [
        [A, 0],
        [B, 3],
        [A, 1],
        [B, 4],
        [A, 2],
      ] as const
    ).forEach(([u, c]) => tictactoePlaceMark(s, u, c));
    expect(s.phase).toBe('done');
    expect(s.winnerId).toBe(A);
    expect(s.winningLine).toEqual([0, 1, 2]);
    expect(s.endReason).toBe('line');
    expect(s.turnId).toBeNull();
    expect(() => tictactoePlaceMark(s, B, 5)).toThrow('Game is over');
  });

  it('detects a draw', () => {
    const s = createTicTacToeState([A, B]);
    // X O X / X O O / O X X
    const order = [0, 1, 2, 4, 3, 5, 7, 6, 8];
    order.forEach((c, i) => tictactoePlaceMark(s, i % 2 === 0 ? A : B, c));
    expect(s.phase).toBe('done');
    expect(s.isDraw).toBe(true);
    expect(s.winnerId).toBeNull();
    expect(s.endReason).toBe('draw');
  });

  it('handles forfeit', () => {
    const s = createTicTacToeState([A, B]);
    tictactoeForfeit(s, A);
    expect(s.phase).toBe('done');
    expect(s.winnerId).toBe(B);
    expect(s.endReason).toBe('forfeit');
    tictactoeForfeit(s, 'eve');
    const v = s.version;
    tictactoeForfeit(s, B);
    expect(s.version).toBe(v);
    expect(s.winnerId).toBe(B);
  });

  it('public state is a copy', () => {
    const s = createTicTacToeState([A, B]);
    const p = tictactoePublicState(s);
    p.board[0] = 'O';
    expect(s.board[0]).toBeNull();
    p.marks[A] = 'O';
    expect(s.marks[A]).toBe('X');
  });
});
