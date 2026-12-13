import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from 'react';
/**
 * Ludo board — web port of mobile's LudoBoard.tsx (2D SVG path only; no 3D
 * view on web, same policy as Chess). Board geometry (track layout, home
 * columns, base slots) is copied verbatim — it's pure data, no RN dependency.
 */
const COLOR_HEX = {
    red: '#f43f5e',
    green: '#22c55e',
    yellow: '#facc15',
    blue: '#0ea5e9',
};
const COLOR_DEEP = {
    red: '#be123c',
    green: '#15803d',
    yellow: '#ca8a04',
    blue: '#0369a1',
};
const COLOR_LABEL = {
    red: '#fb7185',
    green: '#34d399',
    yellow: '#fcd34d',
    blue: '#38bdf8',
};
const START = { red: 0, green: 13, yellow: 26, blue: 39 };
const SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
const HOME_STEP = 57;
function buildTrack() {
    const t = [];
    for (let x = 1; x <= 5; x++)
        t.push([x, 6]);
    for (let y = 5; y >= 0; y--)
        t.push([6, y]);
    t.push([7, 0]);
    for (let y = 0; y <= 5; y++)
        t.push([8, y]);
    for (let x = 9; x <= 14; x++)
        t.push([x, 6]);
    t.push([14, 7]);
    for (let x = 14; x >= 9; x--)
        t.push([x, 8]);
    for (let y = 9; y <= 14; y++)
        t.push([8, y]);
    t.push([7, 14]);
    for (let y = 14; y >= 9; y--)
        t.push([6, y]);
    for (let x = 5; x >= 0; x--)
        t.push([x, 8]);
    t.push([0, 7]);
    t.push([0, 6]);
    return t;
}
const TRACK = buildTrack();
if (TRACK.length !== 52)
    throw new Error(`Ludo track must have 52 squares, has ${TRACK.length}`);
const HOME_COL = {
    red: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7], [6, 7]],
    green: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5], [7, 6]],
    yellow: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7], [8, 7]],
    blue: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9], [7, 8]],
};
const HOME_SEAT = {
    red: [6.8, 7.5],
    green: [7.5, 6.8],
    yellow: [8.2, 7.5],
    blue: [7.5, 8.2],
};
const BASE_ORIGIN = {
    red: [0, 0],
    green: [9, 0],
    yellow: [9, 9],
    blue: [0, 9],
};
const BASE_SLOTS = [[2, 2], [4, 2], [2, 4], [4, 4]];
function cellFor(color, step, tokenIndex) {
    if (step < 0) {
        const [bx, by] = BASE_ORIGIN[color];
        const [sx, sy] = BASE_SLOTS[tokenIndex];
        return [bx + sx, by + sy];
    }
    if (step <= 50) {
        const [x, y] = TRACK[(START[color] + step) % 52];
        return [x + 0.5, y + 0.5];
    }
    if (step <= 56) {
        const [x, y] = HOME_COL[color][step - 51];
        return [x + 0.5, y + 0.5];
    }
    return HOME_SEAT[color];
}
function star(cx, cy, outer, inner) {
    const pts = [];
    for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? outer : inner;
        const a = (Math.PI / 5) * i - Math.PI / 2;
        pts.push(`${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`);
    }
    return pts.join(' ');
}
const SIZE = 420;
const CELL = SIZE / 15;
export function LudoBoard({ room, meId, busy, isSpectating, onRoll, onMove, onRematch }) {
    const st = room.ludo;
    const current = st.turnOrder[st.turnIndex];
    const myTurn = current === meId && st.phase !== 'done';
    const myColor = st.colors[meId];
    const nameOf = (id) => room.players.find((p) => p.userId === id)?.name ?? '…';
    const [now, setNow] = useState(Date.now());
    useEffect(() => {
        if (!room.deadline || st.phase === 'done')
            return;
        const t = setInterval(() => setNow(Date.now()), 500);
        return () => clearInterval(t);
    }, [room.deadline, st.phase]);
    const secondsLeft = room.deadline ? Math.max(0, Math.ceil((room.deadline - now) / 1000)) : null;
    const tokens = useMemo(() => {
        const out = [];
        for (const uid of st.turnOrder) {
            const color = st.colors[uid];
            st.tokens[uid].forEach((step, i) => {
                const [cx, cy] = cellFor(color, step, i);
                out.push({
                    userId: uid,
                    color,
                    index: i,
                    x: cx * CELL,
                    y: cy * CELL,
                    movable: myTurn && uid === meId && st.phase === 'move' && st.movable.includes(i),
                });
            });
        }
        const groups = new Map();
        for (const t of out) {
            const k = `${Math.round(t.x)}:${Math.round(t.y)}`;
            if (!groups.has(k))
                groups.set(k, []);
            groups.get(k).push(t);
        }
        for (const g of groups.values()) {
            if (g.length < 2)
                continue;
            const off = CELL * 0.18;
            g.forEach((t, i) => {
                t.x += ((i % 2) - 0.5) * off * 2;
                t.y += (Math.floor(i / 2) - 0.5) * off * 2;
            });
        }
        return out;
    }, [st, myTurn, meId]);
    const canRoll = myTurn && st.phase === 'roll' && !busy;
    const currentColor = st.colors[current];
    const status = st.winnerId
        ? st.winnerId === meId
            ? '🏆 You won!'
            : `${nameOf(st.winnerId)} won the game`
        : myTurn
            ? st.phase === 'roll'
                ? 'Your turn — roll (1 or 6 leaves base)'
                : 'Tap a highlighted token to move'
            : `${nameOf(current)}'s turn`;
    const footerHint = st.phase === 'done'
        ? 'Match over'
        : myTurn
            ? st.phase === 'roll'
                ? 'Tap Roll Dice (6 opens a token!)'
                : 'Choose a glowing token'
            : `Waiting on ${nameOf(current)}`;
    const seats = st.turnOrder;
    return (_jsxs("div", { className: "ludo-page", children: [_jsx("div", { className: "ludo-seats", children: seats.map((uid) => (_jsxs("div", { className: `ludo-seat${uid === current && st.phase !== 'done' ? ' active' : ''}`, style: uid === current && st.phase !== 'done' ? { borderColor: COLOR_HEX[st.colors[uid]] } : undefined, children: [_jsx("span", { className: "ludo-seat-dot", style: { backgroundColor: COLOR_HEX[st.colors[uid]] } }), _jsxs("div", { className: "ludo-seat-main", children: [_jsx("strong", { style: { color: COLOR_LABEL[st.colors[uid]] }, children: uid === meId ? 'You' : nameOf(uid) }), _jsxs("span", { children: [st.tokens[uid].filter((s) => s === HOME_STEP).length, "/4"] })] }), _jsx("span", { className: "ludo-seat-badge", children: uid === meId ? 'YOU' : uid === current && st.phase !== 'done' ? 'TURN' : '' })] }, uid))) }), _jsxs("div", { className: "ludo-status-pill", children: [_jsx("span", { className: "ludo-status-dot", style: { backgroundColor: COLOR_HEX[currentColor] } }), status] }), _jsxs("div", { className: "ludo-board-wrap", children: [_jsxs("svg", { width: SIZE, height: SIZE, viewBox: `0 0 ${SIZE} ${SIZE}`, children: [_jsx(BoardSvg, { colorsInPlay: new Set(Object.values(st.colors)) }), tokens.map((t) => (_jsxs("g", { children: [t.movable ? (_jsx("circle", { cx: t.x, cy: t.y, r: CELL * 0.52, fill: "none", stroke: "#facc15", strokeWidth: 2.4, opacity: 0.95 })) : null, _jsx("circle", { cx: t.x, cy: t.y, r: CELL * 0.36, fill: COLOR_HEX[t.color], stroke: "#0f172a", strokeWidth: 1.4 }), _jsx("circle", { cx: t.x - CELL * 0.1, cy: t.y - CELL * 0.1, r: CELL * 0.1, fill: "rgba(255,255,255,0.6)" })] }, `${t.userId}-${t.index}`)))] }), tokens
                        .filter((t) => t.movable)
                        .map((t) => (_jsx("button", { type: "button", className: "ludo-token-hit", onClick: () => onMove(t.index), disabled: busy, "aria-label": `Move token ${t.index + 1}`, style: {
                            left: t.x - CELL * 0.7,
                            top: t.y - CELL * 0.7,
                            width: CELL * 1.4,
                            height: CELL * 1.4,
                            borderRadius: CELL * 0.7,
                        } }, `tap-${t.index}`))), st.phase === 'done' ? (_jsx("div", { className: "chess-result-overlay", children: _jsxs("div", { className: "chess-result-card", children: [_jsx("p", { className: "chess-result-trophy", children: "\uD83C\uDFC6" }), _jsx("h2", { children: st.winnerId === meId ? 'You won' : st.winnerId ? 'You lost' : 'Game over' }), !isSpectating ? (_jsx("button", { type: "button", className: "btn btn-primary", onClick: onRematch, disabled: busy, children: "Play again" })) : null] }) })) : null] }), _jsxs("div", { className: "ludo-footer", children: [_jsxs("div", { className: "ludo-footer-text", children: [_jsx("strong", { children: st.phase === 'done' ? 'Game Over' : myTurn ? 'Your Turn' : `${nameOf(current)}'s Turn` }), _jsxs("span", { children: [footerHint, secondsLeft != null && st.phase !== 'done' ? ` · ${secondsLeft}s` : ''] }), st.lastEvent ? _jsx("span", { className: "ludo-footer-event", children: st.lastEvent }) : null] }), _jsxs("button", { type: "button", className: "ludo-roll-btn", style: { backgroundColor: myColor ? COLOR_HEX[myColor] : COLOR_HEX.red, opacity: canRoll ? 1 : 0.45 }, disabled: !canRoll, onClick: onRoll, "aria-label": st.dice ? `Dice showing ${st.dice}` : 'Roll dice', children: [_jsx("span", { className: "ludo-dice-face", children: st.dice != null ? st.dice : '🎲' }), _jsx("span", { children: st.dice != null ? `ROLLED ${st.dice}` : 'ROLL DICE' })] })] })] }));
}
function BoardSvg({ colorsInPlay }) {
    const s = CELL;
    const base = (color) => {
        const [x, y] = BASE_ORIGIN[color];
        const dim = !colorsInPlay.has(color);
        const gid = `base${color}`;
        return (_jsxs("g", { opacity: dim ? 0.35 : 1, children: [_jsx("defs", { children: _jsxs("linearGradient", { id: gid, x1: "0", y1: "0", x2: "1", y2: "1", children: [_jsx("stop", { offset: "0", stopColor: COLOR_HEX[color] }), _jsx("stop", { offset: "1", stopColor: COLOR_DEEP[color] })] }) }), _jsx("rect", { x: x * s, y: y * s, width: 6 * s, height: 6 * s, fill: `url(#${gid})` }), _jsx("rect", { x: (x + 1) * s, y: (y + 1) * s, width: 4 * s, height: 4 * s, rx: s * 0.4, fill: "#fffbeb" }), BASE_SLOTS.map(([sx, sy], i) => (_jsx("circle", { cx: (x + sx) * s, cy: (y + sy) * s, r: s * 0.42, fill: "none", stroke: COLOR_HEX[color], strokeWidth: 2 }, i)))] }, color));
    };
    const trackCells = TRACK.map(([x, y], i) => {
        const startColor = Object.keys(START).find((c) => START[c] === i);
        const fill = startColor ? COLOR_HEX[startColor] : '#fef3c7';
        return (_jsxs("g", { children: [_jsx("rect", { x: x * s, y: y * s, width: s, height: s, fill: fill, stroke: "rgba(15,23,42,0.18)", strokeWidth: 0.6 }), SAFE.has(i) && !startColor ? (_jsx("polygon", { points: star(x * s + s / 2, y * s + s / 2, s * 0.34, s * 0.15), fill: "#d97706", opacity: 0.75 })) : null] }, `t${i}`));
    });
    const homeCols = Object.keys(HOME_COL).flatMap((color) => HOME_COL[color].slice(0, 5).map(([x, y], i) => (_jsx("rect", { x: x * s, y: y * s, width: s, height: s, fill: COLOR_HEX[color], stroke: "rgba(15,23,42,0.18)", strokeWidth: 0.6 }, `${color}h${i}`))));
    return (_jsxs("g", { children: [_jsx("rect", { x: 0, y: 0, width: 15 * s, height: 15 * s, fill: "#fffbeb", rx: s * 0.35 }), ['red', 'green', 'yellow', 'blue'].map(base), trackCells, homeCols, _jsx("polygon", { points: `${6 * s},${6 * s} ${9 * s},${6 * s} ${7.5 * s},${7.5 * s}`, fill: COLOR_HEX.green }), _jsx("polygon", { points: `${9 * s},${6 * s} ${9 * s},${9 * s} ${7.5 * s},${7.5 * s}`, fill: COLOR_HEX.yellow }), _jsx("polygon", { points: `${9 * s},${9 * s} ${6 * s},${9 * s} ${7.5 * s},${7.5 * s}`, fill: COLOR_HEX.blue }), _jsx("polygon", { points: `${6 * s},${9 * s} ${6 * s},${6 * s} ${7.5 * s},${7.5 * s}`, fill: COLOR_HEX.red }), _jsx("line", { x1: 6 * s, y1: 6 * s, x2: 9 * s, y2: 9 * s, stroke: "#fff", strokeWidth: 1 }), _jsx("line", { x1: 9 * s, y1: 6 * s, x2: 6 * s, y2: 9 * s, stroke: "#fff", strokeWidth: 1 })] }));
}
