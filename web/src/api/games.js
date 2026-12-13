import { io } from 'socket.io-client';
import { apiBaseUrl } from './client';
export const GAME_CATALOG = [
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
];
export const CHESS_FILES = 'abcdefgh';
export function chessIndexToSquare(index) {
    return `${CHESS_FILES[index % 8]}${8 - Math.floor(index / 8)}`;
}
export function chessSquareToIndex(square) {
    return (8 - Number(square[1])) * 8 + CHESS_FILES.indexOf(square[0]);
}
/* ---------------- Physics replay timing ---------------- */
/**
 * How far apart, in real time, the physics snapshots in a Pool/Carrom
 * `frames` array actually are — both engines sample every 1/30 s.
 */
export const GAME_PHYSICS_FRAME_MS = 1000 / 30;
/* ---------------- UNO ---------------- */
export const UNO_COLORS = ['red', 'blue', 'green', 'yellow'];
/** Short face label — what is printed big in the middle of the card. */
export function unoLabel(card) {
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
export const POOL_POCKETS = [
    { x: 0, y: 0 },
    { x: POOL_TABLE_WIDTH / 2, y: 0 },
    { x: POOL_TABLE_WIDTH, y: 0 },
    { x: 0, y: POOL_TABLE_HEIGHT },
    { x: POOL_TABLE_WIDTH / 2, y: POOL_TABLE_HEIGHT },
    { x: POOL_TABLE_WIDTH, y: POOL_TABLE_HEIGHT },
];
export const POOL_POWDER_PER_PLAYER = 5;
export const POOL_POWDER_RADIUS = 28;
export function poolBallGroup(id) {
    if (id >= 1 && id <= 7)
        return 'solids';
    if (id >= 9 && id <= 15)
        return 'stripes';
    return null;
}
/** Billiard-standard face colour, by number. */
export const POOL_BALL_HEX = {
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
export function carromBaselineSpot(side) {
    const c = CARROM_BOARD_SIZE / 2;
    switch (side) {
        case 'bottom': return { x: c, y: CARROM_BOARD_SIZE - CARROM_BASELINE_INSET };
        case 'top': return { x: c, y: CARROM_BASELINE_INSET };
        case 'left': return { x: CARROM_BASELINE_INSET, y: c };
        case 'right': return { x: CARROM_BOARD_SIZE - CARROM_BASELINE_INSET, y: c };
    }
}
export function carromPieceKind(id) {
    if (id === 0)
        return 'striker';
    if (id === 1)
        return 'queen';
    return 'coin';
}
export const CARROM_POWDER_PER_PLAYER = 5;
export const CARROM_POWDER_RADIUS = 28;
/** Cosmetic only — ids 2-10 render white, 11-19 black. */
export function carromCoinHex(id) {
    return id <= 10 ? '#f8fafc' : '#1f2937';
}
export function connectGamesSocket(token) {
    return io(`${apiBaseUrl}/games`, {
        auth: { token },
        transports: ['websocket'],
        reconnection: true,
        reconnectionDelay: 800,
        reconnectionDelayMax: 5000,
    });
}
/** Promise wrapper over a socket.io ack with a timeout. */
export function gamesEmit(socket, event, payload, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
        socket.timeout(timeoutMs).emit(event, payload ?? {}, (err, ack) => {
            if (err) {
                reject(new Error('No response from server — check your connection'));
                return;
            }
            if (!ack || ack.ok === false) {
                reject(new Error(ack?.error || 'Something went wrong'));
                return;
            }
            resolve(ack.room);
        });
    });
}
