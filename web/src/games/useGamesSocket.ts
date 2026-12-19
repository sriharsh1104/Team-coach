import { useCallback, useEffect, useRef, useState } from 'react';
import { Socket } from 'socket.io-client';
import { TOKEN_STORAGE_KEY } from '../api/client';
import {
  connectGamesSocket,
  gamesEmit,
  ChessPromotion,
  GameKind,
  RoomEvent,
  RoomView,
  UnoColor,
} from '../api/games';

type Listener = {
  onRoom?: (room: RoomView, event: RoomEvent) => void;
  onRoomsChanged?: () => void;
};

/**
 * One shared /games socket for the whole app (module-level), so the Games
 * hub and a room page see the same connection — same pattern as mobile's
 * useGamesSocket.ts. Connected lazily on first use; torn down when the last
 * subscriber leaves.
 */
let socket: Socket | null = null;
let connecting: Promise<Socket | null> | null = null;
const listeners = new Set<Listener>();
let latestRoom: RoomView | null = null;

function broadcastRoom(room: RoomView, event: RoomEvent) {
  latestRoom = room;
  listeners.forEach((l) => l.onRoom?.(room, event));
}

function ensureSocket(): Promise<Socket | null> {
  if (socket) return Promise.resolve(socket);
  if (connecting) return connecting;
  connecting = (async () => {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!token) return null;
    const s = connectGamesSocket(token);
    s.on('room:update', (payload: { room: RoomView; event: RoomEvent }) => {
      broadcastRoom(payload.room, payload.event);
    });
    s.on('rooms:changed', () => listeners.forEach((l) => l.onRoomsChanged?.()));
    s.on('connect_error', (err) => {
      console.warn('games socket connect_error:', err?.message);
    });
    socket = s;
    return s;
  })();
  const result = connecting;
  void result.then(() => {
    connecting = null;
  });
  return result;
}

function releaseSocket() {
  if (listeners.size > 0) return;
  socket?.removeAllListeners();
  socket?.disconnect();
  socket = null;
  latestRoom = null;
}

export function useGamesSocket(listener: Listener) {
  const listenerRef = useRef(listener);
  listenerRef.current = listener;
  const [connected, setConnected] = useState<boolean>(!!socket?.connected);

  useEffect(() => {
    const proxy: Listener = {
      onRoom: (r, e) => listenerRef.current.onRoom?.(r, e),
      onRoomsChanged: () => listenerRef.current.onRoomsChanged?.(),
    };
    listeners.add(proxy);
    let cancelled = false;
    let detach: (() => void) | null = null;
    void ensureSocket().then((s) => {
      if (cancelled || !s) return;
      setConnected(s.connected);
      const onConnect = () => setConnected(true);
      const onDisconnect = () => setConnected(false);
      s.on('connect', onConnect);
      s.on('disconnect', onDisconnect);
      detach = () => {
        s.off('connect', onConnect);
        s.off('disconnect', onDisconnect);
      };
    });
    return () => {
      cancelled = true;
      detach?.();
      listeners.delete(proxy);
      // Keep the socket across hub ↔ room remounts so leave→re-watch
      // does not cold-reconnect into a false "not reachable".
      setTimeout(releaseSocket, 8000);
    };
  }, []);

  const call = useCallback(async <T = RoomView | null>(event: string, payload?: unknown): Promise<T> => {
    const s = await ensureSocket();
    if (!s) throw new Error('You are signed out');
    if (!s.connected) {
      // Re-check after registering the listener — connect can win the race
      // between `!s.connected` and `once('connect')`, which used to hang
      // until the 6s timeout ("Games server not reachable") and then block
      // re-watch / leave.
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const finish = (err?: Error) => {
          if (settled) return;
          settled = true;
          clearTimeout(t);
          s.off('connect', onConnect);
          s.off('connect_error', onErr);
          if (err) reject(err);
          else resolve();
        };
        const onConnect = () => finish();
        const onErr = () =>
          finish(new Error('Games server not reachable'));
        const t = setTimeout(
          () => finish(new Error('Games server not reachable')),
          6000,
        );
        s.once('connect', onConnect);
        s.once('connect_error', onErr);
        if (s.connected) {
          finish();
          return;
        }
        // Socket.IO leaves a disconnected manager idle until connect() —
        // leave→hub→watch often hits this cold path.
        try {
          s.connect();
        } catch {
          /* connect() is idempotent; ignore */
        }
      });
    }
    return gamesEmit<T>(s, event, payload);
  }, []);

  return {
    connected,
    latestRoom: () => latestRoom,
    listRooms: () => call<RoomView[]>('room:list'),
    currentRoom: () => call<RoomView | null>('room:current'),
    createRoom: (game: GameKind, maxPlayers?: number) =>
      call<RoomView>('room:create', { game, maxPlayers }),
    joinRoom: (roomId: string) => call<RoomView>('room:join', { roomId }),
    leaveRoom: () => call<null>('room:leave'),
    /** Watch a live Chess match without playing in it. */
    spectateRoom: (roomId: string) => call<RoomView>('room:spectate', { roomId }),
    unspectateRoom: () => call<null>('room:unspectate'),
    startGame: (roomId: string) => call<RoomView>('room:start', { roomId }),
    rematch: (roomId: string) => call<RoomView>('room:rematch', { roomId }),
    chessMove: (roomId: string, from: string, to: string, promotion?: ChessPromotion) =>
      call<RoomView>('chess:move', { roomId, from, to, promotion }),
    ludoRoll: (roomId: string) => call<RoomView>('ludo:roll', { roomId }),
    ludoMove: (roomId: string, tokenIndex: number) =>
      call<RoomView>('ludo:move', { roomId, tokenIndex }),
    poolShoot: (
      roomId: string,
      angle: number,
      power: number,
      cueBallPos?: { x: number; y: number },
    ) => call<RoomView>('pool:shoot', { roomId, angle, power, cueBallPos }),
    poolPowder: (roomId: string, x: number, y: number) =>
      call<RoomView>('pool:powder', { roomId, x, y }),
    carromStrike: (roomId: string, angle: number, power: number) =>
      call<RoomView>('carrom:strike', { roomId, angle, power }),
    carromPowder: (roomId: string, x: number, y: number) =>
      call<RoomView>('carrom:powder', { roomId, x, y }),
    unoPlay: (roomId: string, cardId: string, color?: UnoColor, callUno?: boolean) =>
      call<RoomView>('uno:play', { roomId, cardId, color, callUno }),
    unoDraw: (roomId: string) => call<RoomView>('uno:draw', { roomId }),
    unoPass: (roomId: string) => call<RoomView>('uno:pass', { roomId }),
    unoCall: (roomId: string) => call<RoomView>('uno:call', { roomId }),
    sudokuPlace: (roomId: string, cell: number, value: number) =>
      call<RoomView>('sudoku:place', { roomId, cell, value }),
    sudokuHint: (roomId: string, cell: number) =>
      call<RoomView>('sudoku:hint', { roomId, cell }),
  };
}

/** Fire-and-forget helper for pages that just want to show an error string. */
export async function tryGames<T>(
  fn: () => Promise<T>,
  onError: (message: string) => void,
): Promise<T | null> {
  try {
    return await fn();
  } catch (err) {
    onError((err as Error)?.message || 'Something went wrong');
    return null;
  }
}
