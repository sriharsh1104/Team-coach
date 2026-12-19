import type { SudokuPublicState } from './sudoku.types';

export type { SudokuPublicState } from './sudoku.types';

export const SUDOKU_LIVES = 3;
export const SUDOKU_HINTS = 3;
export const SUDOKU_HOLES = 40;

export interface SudokuState {
  playerIds: string[];
  phase: 'play' | 'done';
  winnerId: string | null;
  lastEvent: string;
  version: number;
  grid: number[];
  given: boolean[];
  solution: number[]; // SECRET: never leaves the server
  filledBy: (string | null)[];
  scores: Record<string, number>;
  lives: Record<string, number>;
  hintsLeft: Record<string, number>;
  out: Record<string, boolean>;
  turnId: string | null;
  isTie: boolean;
  endReason: 'complete' | 'eliminated' | 'forfeit' | null;
}

/* ---------- puzzle generation (seeded, unique solution) ---------- */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(arr: T[], rng: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const PEERS: number[][] = Array.from({ length: 81 }, (_, i) => {
  const r = Math.floor(i / 9);
  const c = i % 9;
  const out: number[] = [];
  for (let j = 0; j < 81; j++) {
    if (j === i) continue;
    const jr = Math.floor(j / 9);
    const jc = j % 9;
    if (jr === r || jc === c || (Math.floor(jr / 3) === Math.floor(r / 3) && Math.floor(jc / 3) === Math.floor(c / 3))) {
      out.push(j);
    }
  }
  return out;
});

function candidates(grid: number[], i: number): number[] {
  let used = 0;
  for (const p of PEERS[i]) used |= 1 << grid[p];
  const out: number[] = [];
  for (let v = 1; v <= 9; v++) if (!(used & (1 << v))) out.push(v);
  return out;
}

function pickCell(grid: number[]): { cell: number; cands: number[] } | null {
  let best = -1;
  let bestC: number[] = [];
  for (let i = 0; i < 81; i++) {
    if (grid[i] !== 0) continue;
    const c = candidates(grid, i);
    if (best === -1 || c.length < bestC.length) {
      best = i;
      bestC = c;
      if (c.length <= 1) break;
    }
  }
  return best === -1 ? null : { cell: best, cands: bestC };
}

function countSolutions(grid: number[], limit: number): number {
  const pick = pickCell(grid);
  if (!pick) return 1;
  let n = 0;
  for (const v of pick.cands) {
    grid[pick.cell] = v;
    n += countSolutions(grid, limit - n);
    if (n >= limit) break;
  }
  grid[pick.cell] = 0;
  return n;
}

function fillGrid(grid: number[], rng: () => number): boolean {
  const pick = pickCell(grid);
  if (!pick) return true;
  for (const v of shuffle(pick.cands, rng)) {
    grid[pick.cell] = v;
    if (fillGrid(grid, rng)) return true;
  }
  grid[pick.cell] = 0;
  return false;
}

export function generateSudoku(seed: number, holes: number): { puzzle: number[]; solution: number[] } {
  const rng = mulberry32(seed);
  const solution = Array<number>(81).fill(0);
  fillGrid(solution, rng);
  const puzzle = [...solution];
  let removed = 0;
  for (const i of shuffle(Array.from({ length: 81 }, (_, k) => k), rng)) {
    if (removed >= holes) break;
    const keep = puzzle[i];
    puzzle[i] = 0;
    if (countSolutions([...puzzle], 2) === 1) removed++;
    else puzzle[i] = keep;
  }
  return { puzzle, solution };
}

/* ---------- game rules ---------- */

export function createSudokuState(
  playerIds: string[],
  seed: number = Date.now(),
  holes: number = SUDOKU_HOLES,
): SudokuState {
  if (playerIds.length < 2 || playerIds.length > 4) throw new Error('Sudoku needs 2 to 4 players');
  if (new Set(playerIds).size !== playerIds.length) throw new Error('Players must be different');
  const { puzzle, solution } = generateSudoku(seed, holes);
  const byId = <T,>(v: T) => Object.fromEntries(playerIds.map((id) => [id, v])) as Record<string, T>;
  return {
    playerIds: [...playerIds],
    phase: 'play',
    winnerId: null,
    lastEvent: 'Game started. Fill the board with correct numbers.',
    version: 0,
    grid: [...puzzle],
    given: puzzle.map((v) => v !== 0),
    solution,
    filledBy: Array<string | null>(81).fill(null),
    scores: byId(0),
    lives: byId(SUDOKU_LIVES),
    hintsLeft: byId(SUDOKU_HINTS),
    out: byId(false),
    turnId: playerIds[0],
    isTie: false,
    endReason: null,
  };
}

function assertCanAct(state: SudokuState, userId: string): void {
  if (state.phase !== 'play') throw new Error('Game is over');
  if (!state.playerIds.includes(userId)) throw new Error('Not a player in this game');
  if (state.out[userId]) throw new Error('You are out of this game');
  if (state.turnId !== userId) throw new Error('Not your turn');
}

function assertCell(state: SudokuState, cell: number): void {
  if (!Number.isInteger(cell) || cell < 0 || cell > 80) throw new Error('Invalid cell');
  if (state.grid[cell] !== 0) throw new Error('Cell already filled');
}

function advanceTurn(state: SudokuState, fromId: string): void {
  const n = state.playerIds.length;
  const idx = state.playerIds.indexOf(fromId);
  for (let k = 1; k <= n; k++) {
    const id = state.playerIds[(idx + k) % n];
    if (!state.out[id]) {
      state.turnId = id;
      return;
    }
  }
}

/** Ends the game if over; otherwise optionally passes the turn on from `passFrom`. */
function settle(state: SudokuState, passFrom: string | null): void {
  const alive = state.playerIds.filter((id) => !state.out[id]);
  const full = state.grid.every((v) => v !== 0);
    if (alive.length <= 1 || full) {
    state.phase = 'done';
    state.turnId = null;
    if (alive.length === 1) {
      state.winnerId = alive[0];
      state.endReason = full ? 'complete' : 'eliminated';
      state.lastEvent += ` ${alive[0]} wins!`;
    } else {
      const best = Math.max(...alive.map((id) => state.scores[id]));
      const top = alive.filter((id) => state.scores[id] === best);
      state.endReason = 'complete';
      if (top.length === 1) {
        state.winnerId = top[0];
        state.lastEvent += ` Board complete. ${top[0]} wins with ${best}!`;
      } else {
        state.isTie = true;
        state.lastEvent += ' Board complete. It is a tie.';
      }
    }
    return;
  }
  if (passFrom !== null) advanceTurn(state, passFrom);
  else if (state.turnId !== null && state.out[state.turnId]) advanceTurn(state, state.turnId);
}

const label = (cell: number) => `R${Math.floor(cell / 9) + 1}C${(cell % 9) + 1}`;

export function sudokuPlace(state: SudokuState, userId: string, cell: number, value: number): void {
  assertCanAct(state, userId);
  assertCell(state, cell);
  if (!Number.isInteger(value) || value < 1 || value > 9) throw new Error('Invalid value');

  state.version += 1;
  if (state.solution[cell] === value) {
    state.grid[cell] = value;
    state.filledBy[cell] = userId;
    state.scores[userId] += 1;
    state.lastEvent = `${userId} placed ${value} at ${label(cell)}.`;
  } else {
    state.lives[userId] -= 1;
    state.lastEvent = `${userId} guessed wrong at ${label(cell)}.`;
    if (state.lives[userId] <= 0) {
      state.out[userId] = true;
      state.lastEvent += ` ${userId} is out.`;
    }
  }
  settle(state, userId);
}

/** Reveals the correct number for a cell. Scores no point and uses up the turn. */
export function sudokuHint(state: SudokuState, userId: string, cell: number): void {
  assertCanAct(state, userId);
  assertCell(state, cell);
  if (state.hintsLeft[userId] <= 0) throw new Error('No hints left');

  state.version += 1;
  state.hintsLeft[userId] -= 1;
  state.grid[cell] = state.solution[cell];
  state.filledBy[cell] = userId;
  state.lastEvent = `${userId} used a hint at ${label(cell)}.`;
  settle(state, userId);
}

export function sudokuForfeit(state: SudokuState, userId: string): void {
  if (!state.playerIds.includes(userId)) throw new Error('Not a player in this game');
  if (state.phase === 'done' || state.out[userId]) return;
  state.version += 1;
  state.out[userId] = true;
  state.lives[userId] = 0;
  state.lastEvent = `${userId} forfeited.`;
  settle(state, state.turnId === userId ? userId : null);
  // settle() may end the match; turnId is cleared only once play is over.
  if (state.turnId === null) state.endReason = 'forfeit';
}

export function sudokuPublicState(state: SudokuState): SudokuPublicState {
  const remaining = Array.from({ length: 9 }, (_, k) => 9 - state.grid.filter((v) => v === k + 1).length);
  return {
    playerIds: [...state.playerIds],
    phase: state.phase,
    winnerId: state.winnerId,
    lastEvent: state.lastEvent,
    version: state.version,
    grid: [...state.grid],
    given: [...state.given],
    filledBy: [...state.filledBy],
    scores: { ...state.scores },
    lives: { ...state.lives },
    hintsLeft: { ...state.hintsLeft },
    out: { ...state.out },
    turnId: state.turnId,
    isTie: state.isTie,
    remaining,
    endReason: state.endReason,
  };
}
