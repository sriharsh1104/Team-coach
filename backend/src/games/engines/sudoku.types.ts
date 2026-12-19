/** Everything here is visible to every client and spectator. The solution is NOT included. */
export interface SudokuPublicState {
  playerIds: string[];
  phase: 'play' | 'done';
  winnerId: string | null; // null while playing, or on a tie
  lastEvent: string;
  version: number;
  grid: number[]; // 81 cells, 0 = empty, index = row * 9 + col
  given: boolean[]; // true for the starting clues
  filledBy: (string | null)[]; // who filled each non-given cell
  scores: Record<string, number>;
  lives: Record<string, number>;
  hintsLeft: Record<string, number>;
  out: Record<string, boolean>; // eliminated or forfeited
  turnId: string | null; // null once the game is done
  isTie: boolean;
  remaining: number[]; // remaining[v - 1] = how many of digit v are still missing
  endReason: 'complete' | 'eliminated' | 'forfeit' | null;
}

export interface SudokuRoom {
  id: string;
  state: SudokuPublicState;
}

/** Payloads the board sends to the parent, which forwards them to the server. */
export type SudokuMove =
  | { type: 'place'; cell: number; value: number }
  | { type: 'hint'; cell: number };
