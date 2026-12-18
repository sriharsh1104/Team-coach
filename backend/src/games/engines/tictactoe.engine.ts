/**
 * Tic Tac Toe — a 2-player 3×3 race to a line.
 *
 * Seat 0 is X and always opens. On your turn you claim one empty cell.
 * Three of your marks in a row, column, or diagonal wins. A full board
 * with no line is a draw. Everything is public: there are no hidden
 * hands, so every player and spectator sees the same board.
 */

export type TicTacToeMark = 'X' | 'O';
export type TicTacToeCell = TicTacToeMark | null;
export type TicTacToePhase = 'play' | 'done';
export type TicTacToeEndReason = 'line' | 'draw' | 'forfeit';

export const TICTACTOE_MIN_PLAYERS = 2;
export const TICTACTOE_MAX_PLAYERS = 2;
export const TICTACTOE_CELLS = 9;

const LINES: readonly (readonly [number, number, number])[] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

export type TicTacToeState = {
  playerIds: string[];
  phase: TicTacToePhase;
  winnerId: string | null;
  lastEvent: string | null;
  version: number;
  /** 9 cells, index = row * 3 + col. */
  board: TicTacToeCell[];
  marks: Record<string, TicTacToeMark>;
  turnId: string | null;
  winningLine: number[] | null;
  isDraw: boolean;
  endReason: TicTacToeEndReason | null;
};

/** Same shape for everyone: this game hides nothing. */
export type TicTacToePublicState = TicTacToeState;

export function createTicTacToeState(playerIds: string[]): TicTacToeState {
  if (playerIds.length !== 2) {
    throw new Error('Tic Tac Toe needs exactly 2 players');
  }
  if (playerIds[0] === playerIds[1]) {
    throw new Error('Players must be different');
  }
  return {
    playerIds: [...playerIds],
    phase: 'play',
    winnerId: null,
    lastEvent: 'X goes first',
    version: 1,
    board: Array<TicTacToeCell>(TICTACTOE_CELLS).fill(null),
    marks: { [playerIds[0]]: 'X', [playerIds[1]]: 'O' },
    turnId: playerIds[0],
    winningLine: null,
    isDraw: false,
    endReason: null,
  };
}

function winningLineFor(
  board: TicTacToeCell[],
  mark: TicTacToeMark,
): number[] | null {
  for (const line of LINES) {
    const [a, b, c] = line;
    if (board[a] === mark && board[b] === mark && board[c] === mark) {
      return [...line];
    }
  }
  return null;
}

export function tictactoePlaceMark(
  state: TicTacToeState,
  userId: string,
  cell: unknown,
): void {
  if (state.phase !== 'play') throw new Error('Game is over');
  if (!state.playerIds.includes(userId)) {
    throw new Error('Not a player in this game');
  }
  if (state.turnId !== userId) throw new Error('Not your turn');
  if (typeof cell !== 'number' || !Number.isInteger(cell) || cell < 0 || cell > 8) {
    throw new Error('Invalid cell');
  }
  if (state.board[cell] !== null) throw new Error('Cell already taken');

  const mark = state.marks[userId];
  state.board[cell] = mark;
  state.version += 1;

  const line = winningLineFor(state.board, mark);
  if (line) {
    state.phase = 'done';
    state.winnerId = userId;
    state.winningLine = line;
    state.turnId = null;
    state.endReason = 'line';
    state.lastEvent = `${mark} wins`;
    return;
  }
  if (state.board.every((c) => c !== null)) {
    state.phase = 'done';
    state.isDraw = true;
    state.turnId = null;
    state.endReason = 'draw';
    state.lastEvent = 'Draw — the board is full';
    return;
  }
  state.turnId = state.playerIds.find((id) => id !== userId) ?? null;
  state.lastEvent = `${mark} played cell ${cell + 1}`;
}

/** Player left / disconnected too long: the other seat wins immediately. */
export function tictactoeForfeit(state: TicTacToeState, userId: string): void {
  if (state.phase === 'done') return;
  if (!state.playerIds.includes(userId)) return;
  const other = state.playerIds.find((id) => id !== userId);
  if (!other) return;
  state.phase = 'done';
  state.winnerId = other;
  state.turnId = null;
  state.version += 1;
  state.endReason = 'forfeit';
  state.lastEvent = `${state.marks[userId]} left — opponent wins`;
}

export function tictactoePublicState(
  state: TicTacToeState,
): TicTacToePublicState {
  return {
    playerIds: [...state.playerIds],
    phase: state.phase,
    winnerId: state.winnerId,
    lastEvent: state.lastEvent,
    version: state.version,
    board: [...state.board],
    marks: { ...state.marks },
    turnId: state.turnId,
    winningLine: state.winningLine ? [...state.winningLine] : null,
    isDraw: state.isDraw,
    endReason: state.endReason,
  };
}
