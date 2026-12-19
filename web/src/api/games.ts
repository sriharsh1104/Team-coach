import { io, Socket } from 'socket.io-client';
import { apiBaseUrl } from './client';

// ── Types mirrored from backend/src/games ──────────────────────────────────

export type GameKind =
  | 'rps'
  | 'ludo'
  | 'boots'
  | 'cut'
  | 'chess'
  | 'uno'
  | 'race'
  | 'colorstack'
  | 'pool'
  | 'carrom'
  | 'tictactoe'
  | 'sudoku';

export const GAME_CATALOG: Array<{
  id: GameKind;
  title: string;
  tagline: string;
  players: string;
  minPlayers: number;
  maxPlayers: number;
  emoji: string;
}> = [
  {
    id: 'chess',
    title: 'Chess',
    tagline: 'Full rules — castling, en passant, promotion',
    players: '2 players',
    minPlayers: 2,
    maxPlayers: 2,
    emoji: '♞',
  },
  {
    id: 'ludo',
    title: 'Ludo',
    tagline: 'Classic board, 4 tokens each',
    players: '2–4 players',
    minPlayers: 2,
    maxPlayers: 4,
    emoji: '🎲',
  },
  {
    id: 'pool',
    title: '8-Ball Pool',
    tagline: 'Aim and shoot — sink your group, then the 8-ball',
    players: '2 players',
    minPlayers: 2,
    maxPlayers: 2,
    emoji: '🎱',
  },
  {
    id: 'carrom',
    title: 'Carrom',
    tagline: 'Flick the striker — pocket coins, cover the queen',
    players: '2–4 players',
    minPlayers: 2,
    maxPlayers: 4,
    emoji: '🟤',
  },
  {
    id: 'uno',
    title: 'UNO',
    tagline: 'Match colour or number — shout UNO on your last card',
    players: '2–4 players',
    minPlayers: 2,
    maxPlayers: 4,
    emoji: '🃏',
  },
  {
    id: 'sudoku',
    title: 'Sudoku',
    tagline: 'Shared 9×9 — correct fills score, misses cost a life',
    players: '2–4 players',
    minPlayers: 2,
    maxPlayers: 4,
    emoji: '🧩',
  },
];

/* ---------------- Chess ---------------- */

export type ChessColor = 'w' | 'b';
export type ChessPieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type ChessPromotion = 'q' | 'r' | 'b' | 'n';
export type ChessPiece = { type: ChessPieceType; color: ChessColor };

export type ChessMove = {
  from: string;
  to: string;
  promotion?: ChessPromotion;
};

export type ChessMoveRecord = ChessMove & {
  piece: ChessPieceType;
  color: ChessColor;
  captured?: ChessPieceType;
  castle?: 'king' | 'queen';
  enPassant?: boolean;
  check?: boolean;
  checkmate?: boolean;
  san: string;
};

export type ChessEndReason =
  | 'checkmate'
  | 'stalemate'
  | 'fifty-move'
  | 'threefold'
  | 'insufficient-material'
  | 'forfeit';

export type ChessPublicState = {
  playerIds: [string, string];
  /** 64 squares, index 0 = a8 through index 63 = h1. */
  board: (ChessPiece | null)[];
  turn: ChessColor;
  yourColor: ChessColor | null;
  /** Server-generated; the board never has to work out legality itself. */
  legalMoves: ChessMove[];
  inCheck: boolean;
  phase: 'play' | 'done';
  winnerId: string | null;
  endReason: ChessEndReason | null;
  lastMove: ChessMoveRecord | null;
  history: ChessMoveRecord[];
  halfmoveClock: number;
  fullmove: number;
  captured: { w: ChessPieceType[]; b: ChessPieceType[] };
};

export const CHESS_FILES = 'abcdefgh';

export function chessIndexToSquare(index: number): string {
  return `${CHESS_FILES[index % 8]}${8 - Math.floor(index / 8)}`;
}

export function chessSquareToIndex(square: string): number {
  return (8 - Number(square[1])) * 8 + CHESS_FILES.indexOf(square[0]);
}

/* ---------------- Ludo ---------------- */

export type LudoColor = 'red' | 'green' | 'yellow' | 'blue';

export interface LudoState {
  turnOrder: string[];
  colors: Record<string, LudoColor>;
  tokens: Record<string, number[]>;
  turnIndex: number;
  phase: 'roll' | 'move' | 'done';
  dice: number | null;
  movable: number[];
  sixStreak: number;
  winnerId: string | null;
  ranking: string[];
  lastEvent: string | null;
  version: number;
}

/* ---------------- Physics replay timing ---------------- */

/**
 * How far apart, in real time, the physics snapshots in a Pool/Carrom
 * `frames` array actually are — both engines sample every 1/30 s.
 */
export const GAME_PHYSICS_FRAME_MS = 1000 / 30;

/* ---------------- UNO ---------------- */

export const UNO_COLORS = ['red', 'blue', 'green', 'yellow'] as const;
export type UnoColor = (typeof UNO_COLORS)[number];

export type UnoValue =
  | '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9'
  | 'skip'
  | 'reverse'
  | 'draw2'
  | 'wild'
  | 'wild4';

/** `color` is null on a wild that has not been played yet. */
export type UnoCard = { id: string; color: UnoColor | null; value: UnoValue };

export type UnoEndReason = 'empty-hand' | 'forfeit';

/** Viewer-scoped: your own cards in full, everyone else's as a count. */
export type UnoPublicState = {
  playerIds: string[];
  hand: UnoCard[];
  counts: Record<string, number>;
  topCard: UnoCard | null;
  activeColor: UnoColor;
  turnIndex: number;
  turnId: string;
  /** 1 = down the seat order, -1 = back up it. */
  direction: 1 | -1;
  drawPileCount: number;
  discardCount: number;
  phase: 'play' | 'done';
  /** Card ids in `hand` that are legal right now — server-decided. */
  playable: string[];
  /** You have taken your card this turn: play it or pass. */
  youDrew: boolean;
  drawnCardId: string | null;
  calledUno: Record<string, boolean>;
  winnerId: string | null;
  endReason: UnoEndReason | null;
  lastEvent: string | null;
  version: number;
};

/** Short face label — what is printed big in the middle of the card. */
export function unoLabel(card: UnoCard): string {
  switch (card.value) {
    case 'draw2': return '+2';
    case 'skip': return '⊘';
    case 'reverse': return '⇄';
    case 'wild': return 'W';
    case 'wild4': return '+4';
    default: return card.value;
  }
}

/* ---------------- 8-Ball Pool ---------------- */

export const POOL_TABLE_WIDTH = 200;
export const POOL_TABLE_HEIGHT = 100;
export const POOL_BALL_RADIUS = 2.5;
export const POOL_POCKET_RADIUS = 6;

/** Four corners, two centred on the long rails. */
export const POOL_POCKETS: { x: number; y: number }[] = [
  { x: 0, y: 0 },
  { x: POOL_TABLE_WIDTH / 2, y: 0 },
  { x: POOL_TABLE_WIDTH, y: 0 },
  { x: 0, y: POOL_TABLE_HEIGHT },
  { x: POOL_TABLE_WIDTH / 2, y: POOL_TABLE_HEIGHT },
  { x: POOL_TABLE_WIDTH, y: POOL_TABLE_HEIGHT },
];

export type PoolGroup = 'solids' | 'stripes';
export type PoolPhase = 'break' | 'play' | 'done';
export type PoolFoul = 'scratch' | 'no-contact' | 'wrong-ball-first' | null;
export type PoolEndReason = 'eight-ball' | 'eight-early' | 'foul-eight' | 'forfeit' | null;

/** `id` doubles as its index — 0 is always the cue ball. */
export type PoolBall = { id: number; x: number; y: number; potted: boolean };

export type PoolShotResult = {
  frames: { x: number; y: number }[][];
  potted: number[];
  foul: PoolFoul;
};

/** Fully public — nothing is hidden on a pool table. */
export type PoolPublicState = {
  playerIds: [string, string];
  balls: PoolBall[];
  groups: Record<string, PoolGroup | null>;
  turnIndex: 0 | 1;
  phase: PoolPhase;
  ballInHand: boolean;
  openTable: boolean;
  winnerId: string | null;
  endReason: PoolEndReason;
  lastShot: PoolShotResult | null;
  lastEvent: string | null;
  version: number;
  powderLeft: Record<string, number>;
  powderSpots: Array<{ x: number; y: number; by: string }>;
};

export const POOL_POWDER_PER_PLAYER = 5;
export const POOL_POWDER_RADIUS = 28;

export function poolBallGroup(id: number): PoolGroup | null {
  if (id >= 1 && id <= 7) return 'solids';
  if (id >= 9 && id <= 15) return 'stripes';
  return null;
}

/** Billiard-standard face colour, by number. */
export const POOL_BALL_HEX: Record<number, string> = {
  1: '#eab308', 2: '#3b82f6', 3: '#ef4444', 4: '#7c3aed',
  5: '#f97316', 6: '#16a34a', 7: '#7f1d1d', 8: '#111827',
  9: '#eab308', 10: '#3b82f6', 11: '#ef4444', 12: '#7c3aed',
  13: '#f97316', 14: '#16a34a', 15: '#7f1d1d',
};

/* ---------------- Carrom ---------------- */

export const CARROM_BOARD_SIZE = 200;
export const CARROM_COIN_RADIUS = 5;
export const CARROM_STRIKER_RADIUS = 6.5;
export const CARROM_POCKET_RADIUS = 14;
export const CARROM_BASELINE_INSET = 22;

export type CarromSide = 'bottom' | 'right' | 'top' | 'left';

export function carromBaselineSpot(side: CarromSide): { x: number; y: number } {
  const c = CARROM_BOARD_SIZE / 2;
  switch (side) {
    case 'bottom': return { x: c, y: CARROM_BOARD_SIZE - CARROM_BASELINE_INSET };
    case 'top': return { x: c, y: CARROM_BASELINE_INSET };
    case 'left': return { x: CARROM_BASELINE_INSET, y: c };
    case 'right': return { x: CARROM_BOARD_SIZE - CARROM_BASELINE_INSET, y: c };
  }
}

export type CarromPieceKind = 'striker' | 'queen' | 'coin';

export function carromPieceKind(id: number): CarromPieceKind {
  if (id === 0) return 'striker';
  if (id === 1) return 'queen';
  return 'coin';
}

/** `id` doubles as its index — 0 is the striker, 1 the queen, 2–19 the coins. */
export type CarromPiece = { id: number; x: number; y: number; potted: boolean };

export type CarromFoul = 'scratch' | null;
export type CarromEndReason = 'cleared' | 'forfeit' | null;

export type CarromShotResult = {
  frames: { x: number; y: number }[][];
  potted: number[];
  foul: CarromFoul;
  queenCovered: boolean;
};

/** Fully public — no colour ownership. */
export type CarromPublicState = {
  playerIds: string[];
  sides: Record<string, CarromSide>;
  pieces: CarromPiece[];
  scores: Record<string, number>;
  turnIndex: number;
  phase: 'play' | 'done';
  pendingQueen: string | null;
  winnerId: string | null;
  endReason: CarromEndReason;
  lastShot: CarromShotResult | null;
  lastEvent: string | null;
  version: number;
  powderLeft: Record<string, number>;
  powderSpots: Array<{ x: number; y: number; by: string }>;
};

export const CARROM_POWDER_PER_PLAYER = 5;
export const CARROM_POWDER_RADIUS = 28;

/* ---------------- Sudoku ---------------- */

export type SudokuEndReason = 'complete' | 'eliminated' | 'forfeit';

export type SudokuPublicState = {
  playerIds: string[];
  phase: 'play' | 'done';
  winnerId: string | null;
  lastEvent: string;
  version: number;
  grid: number[];
  given: boolean[];
  filledBy: (string | null)[];
  scores: Record<string, number>;
  lives: Record<string, number>;
  hintsLeft: Record<string, number>;
  out: Record<string, boolean>;
  turnId: string | null;
  isTie: boolean;
  remaining: number[];
  endReason: SudokuEndReason | null;
};

/** Cosmetic only — ids 2-10 render white, 11-19 black. */
export function carromCoinHex(id: number): string {
  return id <= 10 ? '#f8fafc' : '#1f2937';
}

/* ---------------- Rooms (shared shape with mobile) ---------------- */

export interface RoomPlayer {
  userId: string;
  name: string;
  avatarUrl: string | null;
  seat: number;
  connected: boolean;
}

export interface RoomSpectator {
  userId: string;
  name: string;
  avatarUrl: string | null;
}

export interface RoomView {
  id: string;
  orgId: string;
  game: GameKind;
  title: string;
  hostId: string;
  status: 'lobby' | 'playing' | 'finished';
  players: RoomPlayer[];
  /** Non-players watching a live match. */
  spectators: RoomSpectator[];
  /** Whether this game can be watched at all. */
  spectatable: boolean;
  minPlayers: number;
  maxPlayers: number;
  createdAt: number;
  chess: ChessPublicState | null;
  ludo: LudoState | null;
  uno: UnoPublicState | null;
  pool: PoolPublicState | null;
  carrom: CarromPublicState | null;
  sudoku: SudokuPublicState | null;
  bootsFleet: number[] | null;
  deadline: number | null;
  voiceCount: number;
}

export type RoomEvent = { type: string; payload?: unknown } | null;

export type GamesAck<T> = { ok: true; room: T } | { ok: false; error: string };

export function connectGamesSocket(token: string): Socket {
  return io(`${apiBaseUrl}/games`, {
    auth: { token },
    transports: ['websocket'],
    reconnection: true,
    reconnectionDelay: 800,
    reconnectionDelayMax: 5000,
  });
}

/** Promise wrapper over a socket.io ack with a timeout. */
export function gamesEmit<T = RoomView | null>(
  socket: Socket,
  event: string,
  payload?: unknown,
  timeoutMs = 8000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    socket.timeout(timeoutMs).emit(event, payload ?? {}, (err: unknown, ack?: GamesAck<T>) => {
      if (err) {
        reject(new Error('No response from server — check your connection'));
        return;
      }
      if (!ack || ack.ok === false) {
        reject(new Error((ack as { error?: string })?.error || 'Something went wrong'));
        return;
      }
      resolve(ack.room);
    });
  });
}
