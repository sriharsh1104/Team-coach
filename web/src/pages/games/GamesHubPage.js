import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { GAME_CATALOG } from '../../api/games';
import { tryGames, useGamesSocket } from '../../games/useGamesSocket';
import { ListSkeleton } from '../../ui/ListSkeleton';
const WEB_GAMES = new Set(GAME_CATALOG.map((g) => g.id));
/**
 * Games hub: create a room (Chess or Ludo), drop into a teammate's open one,
 * or watch a live match. Web port of mobile's GamesHubScreen.tsx — only the
 * games in GAME_CATALOG render here, so the open-rooms / live-now lists only
 * ever show those kinds.
 */
export function GamesHubPage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const meId = user?.id ?? '';
    const [rooms, setRooms] = useState([]);
    const [mine, setMine] = useState(null);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    // Only Ludo needs this — it has a player-count choice (2–4); Chess always
    // creates straight away since min === max.
    const [playerPick, setPlayerPick] = useState(null);
    const refresh = useCallback(async () => {
        const [list, current] = await Promise.all([
            tryGames(() => games.listRooms(), setError),
            tryGames(() => games.currentRoom(), () => undefined),
        ]);
        if (list)
            setRooms(list);
        setMine(current ?? null);
        setLoading(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const games = useGamesSocket({
        onRoomsChanged: () => void refresh(),
        onRoom: (room) => {
            if (room.players.some((p) => p.userId === meId))
                setMine(room);
        },
    });
    useEffect(() => {
        void refresh();
    }, [refresh]);
    const openRoom = (room, spectate) => {
        navigate(`/games/${room.id}${spectate ? '?spectate=1' : ''}`);
    };
    const createRoom = async (game, maxPlayers) => {
        setBusy(true);
        const room = await tryGames(() => games.createRoom(game, maxPlayers), setError);
        setBusy(false);
        if (room)
            openRoom(room);
    };
    const create = (game) => {
        const spec = GAME_CATALOG.find((g) => g.id === game);
        if (spec.minPlayers !== spec.maxPlayers) {
            setPlayerPick(game);
            return;
        }
        void createRoom(game);
    };
    const join = async (roomId) => {
        setBusy(true);
        const room = await tryGames(() => games.joinRoom(roomId), setError);
        setBusy(false);
        if (room)
            openRoom(room);
    };
    const webRooms = rooms.filter((r) => WEB_GAMES.has(r.game));
    const openRooms = webRooms.filter((r) => r.status === 'lobby' && !r.players.some((p) => p.userId === meId));
    const liveToWatch = webRooms.filter((r) => r.status === 'playing' && r.spectatable && !r.players.some((p) => p.userId === meId));
    const pickSpec = playerPick ? GAME_CATALOG.find((g) => g.id === playerPick) : null;
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: "Games" }), _jsx("p", { children: "Play with your team" })] }) }), _jsxs("div", { className: "content games-hub", children: [error ? _jsx("p", { className: "error", children: error }) : null, mine ? (_jsxs("button", { type: "button", className: "games-mine-card", onClick: () => openRoom(mine), children: [_jsx("span", { className: "games-live-dot" }), _jsxs("div", { children: [_jsxs("strong", { children: [mine.status === 'playing' ? 'Game in progress' : 'Your room', " \u00B7 ", mine.title] }), _jsxs("span", { children: [mine.players.length, "/", mine.maxPlayers, " players \u00B7 tap to open"] })] })] })) : null, liveToWatch.length > 0 ? (_jsxs(_Fragment, { children: [_jsx("h2", { className: "games-section", children: "Live now" }), _jsx("div", { className: "list", children: liveToWatch.map((item) => {
                                    const spec = GAME_CATALOG.find((g) => g.id === item.game);
                                    return (_jsxs("div", { className: "list-row", style: { cursor: 'default' }, children: [_jsx("span", { className: "games-avatar games-avatar-empty", children: spec?.emoji }), _jsxs("div", { className: "games-row-main", children: [_jsx("strong", { children: item.players.map((p) => p.name).join(' vs ') }), _jsxs("span", { className: "muted", children: [item.title, item.spectators.length > 0 ? ` · ${item.spectators.length} watching` : ''] })] }), _jsx("button", { type: "button", className: "btn", disabled: busy, onClick: () => openRoom(item, true), children: "Watch" })] }, item.id));
                                }) })] })) : null, _jsx("h2", { className: "games-section", children: "Open rooms" }), loading && openRooms.length === 0 ? _jsx(ListSkeleton, { rows: 4 }) : null, !loading && openRooms.length === 0 ? (_jsx("p", { className: "muted", children: "No one is hosting right now. Create a room and your teammates will see it here." })) : null, _jsx("div", { className: "list", children: openRooms.map((item) => {
                            const full = item.players.length >= item.maxPlayers;
                            const host = item.players.find((p) => p.userId === item.hostId);
                            const spec = GAME_CATALOG.find((g) => g.id === item.game);
                            return (_jsxs("div", { className: "list-row", style: { cursor: 'default' }, children: [_jsx("span", { className: "games-avatar games-avatar-empty", children: spec?.emoji }), _jsxs("div", { className: "games-row-main", children: [_jsxs("strong", { children: [host?.name ? `${host.name}'s ` : '', item.title] }), _jsxs("span", { className: "muted", children: [host?.name ?? 'Someone', " \u00B7 ", item.players.length, "/", item.maxPlayers, " players"] })] }), _jsx("button", { type: "button", className: "btn games-row-btn", disabled: full || busy, onClick: () => void join(item.id), children: full ? 'Full' : 'Join' })] }, item.id));
                        }) }), _jsx("h2", { className: "games-section", children: "Create a game" }), _jsx("div", { className: "games-cards", children: GAME_CATALOG.map((spec) => (_jsxs("button", { type: "button", className: "games-card", onClick: () => create(spec.id), disabled: busy, children: [_jsx("span", { className: "games-card-emoji", children: spec.emoji }), _jsx("strong", { children: spec.title }), _jsx("span", { className: "muted", children: spec.tagline }), _jsx("span", { className: "games-pill", children: spec.players }), _jsx("span", { className: "games-card-cta", children: "Create room" })] }, spec.id))) }), !games.connected && !loading ? (_jsx("p", { className: "muted", children: "Connecting to games server\u2026" })) : null] }), pickSpec ? (_jsx("div", { className: "chess-promo-overlay games-pick-overlay", onClick: () => setPlayerPick(null), children: _jsxs("div", { className: "chess-promo-card", onClick: (e) => e.stopPropagation(), children: [_jsx("p", { children: "How many players?" }), _jsx("div", { className: "chess-promo-row", children: Array.from({ length: pickSpec.maxPlayers - pickSpec.minPlayers + 1 }, (_, i) => pickSpec.minPlayers + i).map((count) => (_jsxs("button", { type: "button", className: "chess-promo-btn", onClick: () => {
                                    const game = playerPick;
                                    setPlayerPick(null);
                                    void createRoom(game, count);
                                }, children: [_jsx("span", { style: { fontSize: 20 }, children: count }), _jsx("span", { children: "players" })] }, count))) })] }) })) : null] }));
}
