import { io, Socket } from 'socket.io-client';
import { apiBaseUrl } from './client';

// ── Types mirrored from backend/src/games (web ships Chess + Ludo so far —
// the other game kinds still arrive from the server on a shared room, so
// GameKind and RoomView stay general even though this client only renders
// those two). ──────────────────────────────────────────────────────────────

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
  | 'carrom';

/** Chess and Ludo are playable from the web client so far. */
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
  /** Non-players watching a live match (Chess / Ludo only). */
  spectators: RoomSpectator[];
  /** Whether this game can be watched at all. */
  spectatable: boolean;
  minPlayers: number;
  maxPlayers: number;
  createdAt: number;
  chess: ChessPublicState | null;
  ludo: LudoState | null;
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
