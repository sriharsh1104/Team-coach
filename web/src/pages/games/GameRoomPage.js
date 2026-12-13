import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { resolveMediaUrl } from '../../api/client';
import { tryGames, useGamesSocket } from '../../games/useGamesSocket';
import { copyText } from '../../lib/copyText';
import { ChessBoard } from './ChessBoard';
import { GameVoiceBar } from './GameVoiceBar';
import { LudoBoard } from './LudoBoard';
import { PoolBoard } from './PoolBoard';
import { CarromBoard } from './CarromBoard';
import { UnoBoard } from './UnoBoard';
import { ListSkeleton } from '../../ui/ListSkeleton';
const WEB_GAMES = new Set(['chess', 'ludo', 'pool', 'carrom', 'uno']);
/**
 * One room, all three phases: lobby (players + invite + start), playing
 * (the board), finished (the board shows its own result card). Mirrors
 * mobile's GameRoomScreen.tsx for Chess, Ludo, Pool, Carrom, and UNO.
 */
export function GameRoomPage() {
    const { roomId = '' } = useParams();
    const [searchParams] = useSearchParams();
    const spectateOnOpen = searchParams.get('spectate') === '1';
    const navigate = useNavigate();
    const { user } = useAuth();
    const meId = user?.id ?? '';
    const [room, setRoom] = useState(null);
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    const [copied, setCopied] = useState(false);
    const games = useGamesSocket({
        onRoom: (next) => {
            if (next.id !== roomId)
                return;
            setRoom(next);
        },
    });
    // (Re)join on open: this is also how a reconnect / tab refresh picks the
    // room back up.
    useEffect(() => {
        if (!roomId)
            return;
        let cancelled = false;
        (async () => {
            try {
                const r = spectateOnOpen
                    ? await games.spectateRoom(roomId)
                    : await games.joinRoom(roomId);
                if (!cancelled)
                    setRoom(r);
            }
            catch (err) {
                if (!cancelled)
                    setError(err.message);
            }
        })();
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [roomId]);
    const act = async (fn) => {
        setBusy(true);
        await tryGames(fn, setError);
        setBusy(false);
    };
    const isSpectating = !!room && !room.players.some((p) => p.userId === meId);
    const leave = useCallback(() => {
        if (!isSpectating && room?.status === 'playing') {
            if (!window.confirm('Leaving now counts as a forfeit. Leave anyway?'))
                return;
        }
        // Navigate immediately so a slow / failed unspectate cannot trap the
        // UI on "Games server not reachable" and block the next Watch.
        navigate('/games');
        void (isSpectating
            ? tryGames(() => games.unspectateRoom(), () => undefined)
            : tryGames(() => games.leaveRoom(), () => undefined));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [games, navigate, isSpectating, room?.status]);
    if (error && !room) {
        return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsx("div", { children: _jsx("h1", { children: "Games" }) }) }), _jsxs("div", { className: "content", children: [_jsx("p", { className: "error", children: error }), _jsx("button", { type: "button", className: "btn", onClick: () => navigate('/games'), children: "Back to Games" })] })] }));
    }
    if (!room) {
        return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsx("div", { children: _jsx("h1", { children: "Games" }) }) }), _jsx("div", { className: "content", children: _jsx(ListSkeleton, { rows: 4 }) })] }));
    }
    if (!WEB_GAMES.has(room.game)) {
        return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsx("div", { children: _jsx("h1", { children: room.title }) }) }), _jsxs("div", { className: "content", children: [_jsx("p", { className: "error", children: "This game isn't available on the web yet \u2014 open it on the mobile app." }), _jsx("button", { type: "button", className: "btn", onClick: () => navigate('/games'), children: "Back to Games" })] })] }));
    }
    const isHost = room.hostId === meId;
    const canStart = isHost && room.players.length >= room.minPlayers;
    const inviteUrl = `${window.location.origin}/games/${room.id}`;
    return (_jsxs(_Fragment, { children: [_jsxs("div", { className: "topbar", children: [_jsxs("div", { children: [_jsx("h1", { children: room.title }), _jsxs("p", { children: [room.status === 'lobby'
                                        ? `Waiting for players · ${room.players.length}/${room.maxPlayers}`
                                        : room.status === 'playing'
                                            ? isSpectating
                                                ? 'Watching'
                                                : 'Live'
                                            : 'Finished', room.spectators.length > 0 ? ` · ${room.spectators.length} watching` : '', !games.connected ? ' · reconnecting…' : ''] })] }), _jsx("button", { type: "button", className: "btn btn-ghost", onClick: leave, children: isSpectating ? 'Stop watching' : 'Leave' })] }), _jsxs("div", { className: "content games-room", children: [error ? _jsx("p", { className: "error", children: error }) : null, _jsx(GameVoiceBar, { roomId: room.id, status: room.status }), room.status === 'lobby' ? (_jsxs(_Fragment, { children: [_jsxs("div", { className: "list", children: [room.players.map((p) => {
                                        const src = resolveMediaUrl(p.avatarUrl);
                                        return (_jsxs("div", { className: "list-row", style: { cursor: 'default' }, children: [_jsx("span", { className: "games-avatar", children: src ? _jsx("img", { src: src, alt: "" }) : _jsx("span", { children: (p.name[0] ?? '?').toUpperCase() }) }), _jsxs("div", { children: [_jsxs("strong", { children: [p.name, p.userId === meId ? ' (You)' : ''] }), _jsxs("span", { children: [p.userId === room.hostId ? 'Host' : 'Player', !p.connected ? ' · offline' : ''] })] })] }, p.userId));
                                    }), Array.from({ length: Math.max(0, room.maxPlayers - room.players.length) }).map((_, i) => (_jsxs("div", { className: "list-row games-empty-seat", style: { cursor: 'default' }, children: [_jsx("span", { className: "games-avatar games-avatar-empty", children: "\u00B7" }), _jsx("div", { children: _jsx("span", { className: "muted", children: "Waiting for a player\u2026" }) })] }, `empty-${i}`)))] }), isSpectating ? (_jsx("p", { className: "muted", children: "Waiting for the host to start the next game\u2026" })) : isHost ? (_jsx("button", { type: "button", className: "btn btn-primary", disabled: !canStart || busy, onClick: () => void act(() => games.startGame(room.id)), children: canStart ? 'Start game' : `Need ${room.minPlayers - room.players.length} more player(s)` })) : (_jsx("p", { className: "muted", children: "Waiting for the host to start\u2026" })), !isSpectating ? (_jsxs("div", { className: "games-invite", children: [_jsx("p", { className: "muted", children: "Share this link to invite a teammate" }), _jsxs("div", { className: "games-invite-row", children: [_jsx("input", { className: "games-invite-input", readOnly: true, value: inviteUrl, onFocus: (e) => e.target.select() }), _jsx("button", { type: "button", className: "btn", onClick: () => {
                                                    void copyText(inviteUrl).then((ok) => {
                                                        if (ok) {
                                                            setCopied(true);
                                                            setTimeout(() => setCopied(false), 2000);
                                                        }
                                                    });
                                                }, children: copied ? 'Copied' : 'Copy' })] })] })) : null] })) : room.game === 'ludo' ? (_jsx(LudoBoard, { room: room, meId: meId, busy: busy, isSpectating: isSpectating, onRoll: () => void act(() => games.ludoRoll(room.id)), onMove: (tokenIndex) => void act(() => games.ludoMove(room.id, tokenIndex)), onRematch: () => void act(() => games.rematch(room.id)) })) : room.game === 'pool' ? (_jsx(PoolBoard, { room: room, meId: meId, busy: busy, isSpectating: isSpectating, onShoot: (angle, power, cueBallPos) => void act(() => games.poolShoot(room.id, angle, power, cueBallPos)), onPowder: (x, y) => void act(() => games.poolPowder(room.id, x, y)), onRematch: () => void act(() => games.rematch(room.id)) })) : room.game === 'carrom' ? (_jsx(CarromBoard, { room: room, meId: meId, busy: busy, isSpectating: isSpectating, onStrike: (angle, power) => void act(() => games.carromStrike(room.id, angle, power)), onPowder: (x, y) => void act(() => games.carromPowder(room.id, x, y)), onRematch: () => void act(() => games.rematch(room.id)) })) : room.game === 'uno' ? (_jsx(UnoBoard, { room: room, meId: meId, busy: busy, isSpectating: isSpectating, onPlay: (cardId, color) => void act(() => games.unoPlay(room.id, cardId, color)), onDraw: () => void act(() => games.unoDraw(room.id)), onPass: () => void act(() => games.unoPass(room.id)), onCallUno: () => void act(() => games.unoCall(room.id)), onRematch: () => void act(() => games.rematch(room.id)) })) : (_jsx(ChessBoard, { room: room, meId: meId, busy: busy, isSpectating: isSpectating, onMove: (from, to, promotion) => void act(() => games.chessMove(room.id, from, to, promotion)), onRematch: () => void act(() => games.rematch(room.id)) }))] })] }));
}
