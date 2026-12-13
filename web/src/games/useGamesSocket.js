import { useCallback, useEffect, useRef, useState } from 'react';
import { TOKEN_STORAGE_KEY } from '../api/client';
import { connectGamesSocket, gamesEmit, } from '../api/games';
/**
 * One shared /games socket for the whole app (module-level), so the Games
 * hub and a room page see the same connection — same pattern as mobile's
 * useGamesSocket.ts. Connected lazily on first use; torn down when the last
 * subscriber leaves.
 */
let socket = null;
let connecting = null;
const listeners = new Set();
let latestRoom = null;
function broadcastRoom(room, event) {
    latestRoom = room;
    listeners.forEach((l) => l.onRoom?.(room, event));
}
function ensureSocket() {
    if (socket)
        return Promise.resolve(socket);
    if (connecting)
        return connecting;
    connecting = (async () => {
        const token = localStorage.getItem(TOKEN_STORAGE_KEY);
        if (!token)
            return null;
        const s = connectGamesSocket(token);
        s.on('room:update', (payload) => {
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
    if (listeners.size > 0)
        return;
    socket?.removeAllListeners();
    socket?.disconnect();
    socket = null;
    latestRoom = null;
}
export function useGamesSocket(listener) {
    const listenerRef = useRef(listener);
    listenerRef.current = listener;
    const [connected, setConnected] = useState(!!socket?.connected);
    useEffect(() => {
        const proxy = {
            onRoom: (r, e) => listenerRef.current.onRoom?.(r, e),
            onRoomsChanged: () => listenerRef.current.onRoomsChanged?.(),
        };
        listeners.add(proxy);
        let cancelled = false;
        let detach = null;
        void ensureSocket().then((s) => {
            if (cancelled || !s)
                return;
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
    const call = useCallback(async (event, payload) => {
        const s = await ensureSocket();
        if (!s)
            throw new Error('You are signed out');
        if (!s.connected) {
            // Re-check after registering the listener — connect can win the race
            // between `!s.connected` and `once('connect')`, which used to hang
            // until the 6s timeout ("Games server not reachable") and then block
            // re-watch / leave.
            await new Promise((resolve, reject) => {
                let settled = false;
                const finish = (err) => {
                    if (settled)
                        return;
                    settled = true;
                    clearTimeout(t);
                    s.off('connect', onConnect);
                    s.off('connect_error', onErr);
                    if (err)
                        reject(err);
                    else
                        resolve();
                };
                const onConnect = () => finish();
                const onErr = () => finish(new Error('Games server not reachable'));
                const t = setTimeout(() => finish(new Error('Games server not reachable')), 6000);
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
                }
                catch {
                    /* connect() is idempotent; ignore */
                }
            });
        }
        return gamesEmit(s, event, payload);
    }, []);
    return {
        connected,
        latestRoom: () => latestRoom,
        listRooms: () => call('room:list'),
        currentRoom: () => call('room:current'),
        createRoom: (game, maxPlayers) => call('room:create', { game, maxPlayers }),
        joinRoom: (roomId) => call('room:join', { roomId }),
        leaveRoom: () => call('room:leave'),
        /** Watch a live Chess match without playing in it. */
        spectateRoom: (roomId) => call('room:spectate', { roomId }),
        unspectateRoom: () => call('room:unspectate'),
        startGame: (roomId) => call('room:start', { roomId }),
        rematch: (roomId) => call('room:rematch', { roomId }),
        chessMove: (roomId, from, to, promotion) => call('chess:move', { roomId, from, to, promotion }),
        ludoRoll: (roomId) => call('ludo:roll', { roomId }),
        ludoMove: (roomId, tokenIndex) => call('ludo:move', { roomId, tokenIndex }),
        poolShoot: (roomId, angle, power, cueBallPos) => call('pool:shoot', { roomId, angle, power, cueBallPos }),
        poolPowder: (roomId, x, y) => call('pool:powder', { roomId, x, y }),
        carromStrike: (roomId, angle, power) => call('carrom:strike', { roomId, angle, power }),
        carromPowder: (roomId, x, y) => call('carrom:powder', { roomId, x, y }),
        unoPlay: (roomId, cardId, color, callUno) => call('uno:play', { roomId, cardId, color, callUno }),
        unoDraw: (roomId) => call('uno:draw', { roomId }),
        unoPass: (roomId) => call('uno:pass', { roomId }),
        unoCall: (roomId) => call('uno:call', { roomId }),
    };
}
/** Fire-and-forget helper for pages that just want to show an error string. */
export async function tryGames(fn, onError) {
    try {
        return await fn();
    }
    catch (err) {
        onError(err?.message || 'Something went wrong');
        return null;
    }
}
