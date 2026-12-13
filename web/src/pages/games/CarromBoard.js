import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Carrom board — web port of mobile's CarromBoard.tsx.
 *
 * Pull back from the striker spot on your baseline and release to flick;
 * the entire shot result comes from the server and is replayed here.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { CARROM_BOARD_SIZE, CARROM_COIN_RADIUS, CARROM_POCKET_RADIUS, CARROM_POWDER_RADIUS, CARROM_STRIKER_RADIUS, GAME_PHYSICS_FRAME_MS, carromBaselineSpot, carromCoinHex, carromPieceKind, } from '../../api/games';
import { aimWithBank, findGhostBall, unitVec } from '../../games/aimGuides';
import { playPhysicsFrames } from '../../games/playPhysicsFrames';
const MAX_DRAG_UNITS = 55;
const MIN_POWER = 0.08;
const TAP_THRESHOLD = 3;
/** Extra room inside the SVG viewBox so corner pockets render as full circles. */
const RAIL = 16;
const CORNERS = [
    { x: 0, y: 0 },
    { x: CARROM_BOARD_SIZE, y: 0 },
    { x: 0, y: CARROM_BOARD_SIZE },
    { x: CARROM_BOARD_SIZE, y: CARROM_BOARD_SIZE },
];
function powerColor(power) {
    if (power < 0.5)
        return '#22c55e';
    if (power < 0.8)
        return '#eab308';
    return '#ef4444';
}
/** All geometry centred at (0,0); parent <g> carries the translate. */
function Piece({ id }) {
    const kind = carromPieceKind(id);
    const r = kind === 'striker' ? CARROM_STRIKER_RADIUS : CARROM_COIN_RADIUS;
    const fill = kind === 'striker'
        ? 'url(#strikerFill)'
        : kind === 'queen'
            ? 'url(#queenFill)'
            : carromCoinHex(id) === '#f8fafc'
                ? 'url(#coinWhiteFill)'
                : 'url(#coinBlackFill)';
    const stroke = kind === 'queen' ? '#7f1d1d' : carromCoinHex(id) === '#f8fafc' ? 'rgba(0,0,0,0.4)' : '#000';
    return (_jsxs(_Fragment, { children: [_jsx("circle", { cx: r * 0.28, cy: r * 0.32, r: r * 0.98, fill: "rgba(0,0,0,0.32)" }), _jsx("circle", { cx: 0, cy: 0, r: r, fill: fill, stroke: stroke, strokeWidth: 0.4 }), _jsx("circle", { cx: 0, cy: 0, r: r * 0.72, fill: "none", stroke: kind === 'queen' ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.22)', strokeWidth: 0.35 }), _jsx("circle", { cx: 0, cy: 0, r: r * 0.42, fill: "none", stroke: kind === 'striker' ? 'rgba(120,60,10,0.45)' : 'rgba(0,0,0,0.2)', strokeWidth: 0.3 }), kind === 'striker' && (_jsx("circle", { cx: 0, cy: 0, r: r * 0.18, fill: "rgba(255,255,255,0.55)" })), kind === 'queen' && (_jsx("circle", { cx: 0, cy: 0, r: r * 0.22, fill: "#fef3c7", stroke: "#7f1d1d", strokeWidth: 0.25 })), _jsx("circle", { cx: -r * 0.3, cy: -r * 0.35, r: r * 0.22, fill: "rgba(255,255,255,0.4)" })] }));
}
function BaselineMarks({ side }) {
    const spot = carromBaselineSpot(side);
    const horizontal = side === 'bottom' || side === 'top';
    const half = CARROM_BOARD_SIZE * 0.22;
    const dotOffset = CARROM_BOARD_SIZE * 0.1;
    const x1 = horizontal ? spot.x - half : spot.x;
    const y1 = horizontal ? spot.y : spot.y - half;
    const x2 = horizontal ? spot.x + half : spot.x;
    const y2 = horizontal ? spot.y : spot.y + half;
    return (_jsxs("g", { opacity: 0.7, children: [_jsx("line", { x1: x1, y1: y1, x2: x2, y2: y2, stroke: "#6b4423", strokeWidth: 0.65 }), _jsx("line", { x1: x1, y1: y1, x2: x2, y2: y2, stroke: "#a67c52", strokeWidth: 0.25, opacity: 0.7 }), _jsx("circle", { cx: horizontal ? spot.x - dotOffset : spot.x, cy: horizontal ? spot.y : spot.y - dotOffset, r: 1.6, fill: "none", stroke: "#6b4423", strokeWidth: 0.45 }), _jsx("circle", { cx: horizontal ? spot.x + dotOffset : spot.x, cy: horizontal ? spot.y : spot.y + dotOffset, r: 1.6, fill: "none", stroke: "#6b4423", strokeWidth: 0.45 }), _jsx("circle", { cx: spot.x, cy: spot.y, r: 1.1, fill: "#6b4423", opacity: 0.55 })] }));
}
function CenterRosette() {
    const cx = CARROM_BOARD_SIZE / 2;
    const cy = CARROM_BOARD_SIZE / 2;
    const petals = 8;
    const petalR = CARROM_BOARD_SIZE * 0.045;
    const ring = CARROM_BOARD_SIZE * 0.09;
    return (_jsxs("g", { opacity: 0.65, children: [_jsx("circle", { cx: cx, cy: cy, r: CARROM_BOARD_SIZE * 0.14, fill: "none", stroke: "#6b4423", strokeWidth: 0.7 }), _jsx("circle", { cx: cx, cy: cy, r: CARROM_BOARD_SIZE * 0.105, fill: "none", stroke: "#8b5a2b", strokeWidth: 0.4, strokeDasharray: "1.5,1" }), Array.from({ length: petals }, (_, i) => {
                const a = (i / petals) * Math.PI * 2;
                return (_jsx("circle", { cx: cx + Math.cos(a) * ring, cy: cy + Math.sin(a) * ring, r: petalR, fill: "none", stroke: "#6b4423", strokeWidth: 0.4 }, i));
            }), _jsx("circle", { cx: cx, cy: cy, r: CARROM_BOARD_SIZE * 0.028, fill: "#6b4423", opacity: 0.5 })] }));
}
function Pocket({ x, y }) {
    const r = CARROM_POCKET_RADIUS;
    return (_jsxs("g", { children: [_jsx("circle", { cx: x, cy: y, r: r + 1.4, fill: "#1a120c", stroke: "#4a3220", strokeWidth: 0.5 }), _jsx("circle", { cx: x, cy: y, r: r, fill: "url(#carromPocketFill)" }), [0.4, 0.65].map((f) => (_jsx("circle", { cx: x, cy: y, r: r * f, fill: "none", stroke: "rgba(140,100,60,0.35)", strokeWidth: 0.3 }, f)))] }));
}
function AimMarker({ myStriker, aim, power, obstacles }) {
    const color = powerColor(power);
    const pull = unitVec(aim.x - myStriker.x, aim.y - myStriker.y);
    const dir = { x: -pull.x, y: -pull.y };
    const ghost = findGhostBall(myStriker, dir, obstacles, CARROM_STRIKER_RADIUS);
    const path = ghost
        ? [myStriker, ghost.ghost]
        : aimWithBank(myStriker, dir, CARROM_BOARD_SIZE, CARROM_BOARD_SIZE, CARROM_STRIKER_RADIUS + 0.5, 90);
    const tip = path[path.length - 1];
    const prev = path[path.length - 2] ?? myStriker;
    const tipDir = unitVec(tip.x - prev.x, tip.y - prev.y);
    const tpx = -tipDir.y;
    const tpy = tipDir.x;
    const arrowLen = 3.5;
    const arrowWidth = 1.8;
    const apex = { x: tip.x + tipDir.x * arrowLen, y: tip.y + tipDir.y * arrowLen };
    const baseL = { x: tip.x + tpx * arrowWidth, y: tip.y + tpy * arrowWidth };
    const baseR = { x: tip.x - tpx * arrowWidth, y: tip.y - tpy * arrowWidth };
    // Finger / flick wedge behind the striker
    const flickGap = CARROM_STRIKER_RADIUS + 2 + power * 6;
    const flickLen = 10 + power * 8;
    const tipF = { x: myStriker.x + pull.x * flickGap, y: myStriker.y + pull.y * flickGap };
    const buttF = { x: tipF.x + pull.x * flickLen, y: tipF.y + pull.y * flickLen };
    const fpx = -pull.y;
    const fpy = pull.x;
    const flickPts = [
        `${tipF.x + fpx * 0.8},${tipF.y + fpy * 0.8}`,
        `${tipF.x - fpx * 0.8},${tipF.y - fpy * 0.8}`,
        `${buttF.x - fpx * 2.2},${buttF.y - fpy * 2.2}`,
        `${buttF.x + fpx * 2.2},${buttF.y + fpy * 2.2}`,
    ].join(' ');
    return (_jsxs(_Fragment, { children: [_jsx("polygon", { points: flickPts, fill: "rgba(248,250,252,0.55)", stroke: "rgba(0,0,0,0.25)", strokeWidth: 0.2 }), _jsx("line", { x1: aim.x, y1: aim.y, x2: myStriker.x, y2: myStriker.y, stroke: "#f8fafc", strokeWidth: 0.8, opacity: 0.85 }), path.slice(0, -1).map((p, i) => (_jsx("line", { x1: p.x, y1: p.y, x2: path[i + 1].x, y2: path[i + 1].y, stroke: color, strokeWidth: 1, strokeDasharray: i === 0 ? undefined : '1.5,1.1', opacity: i === 0 ? 1 : 0.75 }, i))), _jsx("polygon", { points: `${apex.x},${apex.y} ${baseL.x},${baseL.y} ${baseR.x},${baseR.y}`, fill: color }), ghost ? (_jsxs(_Fragment, { children: [_jsx("circle", { cx: ghost.ghost.x, cy: ghost.ghost.y, r: CARROM_STRIKER_RADIUS, fill: "none", stroke: color, strokeWidth: 0.55, strokeDasharray: "1.2,1" }), _jsx("line", { x1: ghost.ghost.x, y1: ghost.ghost.y, x2: ghost.target.x, y2: ghost.target.y, stroke: color, strokeWidth: 0.45, strokeDasharray: "1,1.2", opacity: 0.7 })] })) : null, _jsxs("text", { x: aim.x, y: aim.y - 5, fontSize: 5, fontWeight: "bold", fill: color, textAnchor: "middle", style: { userSelect: 'none', pointerEvents: 'none' }, children: [Math.round(power * 100), "%"] })] }));
}
function PowderSpots({ spots, radius }) {
    return (_jsx(_Fragment, { children: spots.map((s, i) => (_jsx("circle", { cx: s.x, cy: s.y, r: radius, fill: "rgba(255,255,255,0.045)", stroke: "rgba(255,255,255,0.1)", strokeWidth: 0.4 }, i))) }));
}
export function CarromBoard({ room, meId, busy, isSpectating, onStrike, onPowder, onRematch }) {
    const carrom = room.carrom;
    const powderLeft = carrom.powderLeft?.[meId] ?? 0;
    const powderSpots = carrom.powderSpots ?? [];
    const canPowder = !!onPowder && !busy && !isSpectating && carrom.phase !== 'done' &&
        powderLeft > 0 && carrom.playerIds.includes(meId);
    const [aim, setAim] = useState(null);
    const [replaying, setReplaying] = useState(false);
    const [animPos, setAnimPos] = useState({});
    const [placingPowder, setPlacingPowder] = useState(false);
    const svgRef = useRef(null);
    const dragStart = useRef(null);
    const dragged = useRef(false);
    const capturedPointerId = useRef(null);
    const lastVersion = useRef(carrom.version);
    const prefersReducedMotion = useRef(typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const myTurn = carrom.phase !== 'done' && carrom.playerIds[carrom.turnIndex] === meId;
    const canPlay = myTurn && !busy && !isSpectating;
    useEffect(() => {
        if (!canPowder)
            setPlacingPowder(false);
    }, [canPowder]);
    // Physics replay
    useEffect(() => {
        if (!carrom.lastShot || carrom.version === lastVersion.current)
            return;
        lastVersion.current = carrom.version;
        setReplaying(true);
        const cancel = playPhysicsFrames(carrom.lastShot.frames, (positions) => setAnimPos(positions), GAME_PHYSICS_FRAME_MS, () => { setAnimPos({}); setReplaying(false); }, prefersReducedMotion.current);
        return cancel;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [carrom.version, carrom.lastShot]);
    const myStriker = useMemo(() => {
        const side = carrom.sides[meId];
        return side
            ? carromBaselineSpot(side)
            : { x: CARROM_BOARD_SIZE / 2, y: CARROM_BOARD_SIZE - 22 };
    }, [carrom.sides, meId]);
    function getSvgCoords(e) {
        const svg = svgRef.current;
        if (!svg)
            return { x: 0, y: 0 };
        const pt = svg.createSVGPoint();
        pt.x = e.clientX;
        pt.y = e.clientY;
        return pt.matrixTransform(svg.getScreenCTM().inverse());
    }
    function handlePointerDown(e) {
        if ((!canPlay && !placingPowder) || e.button !== 0)
            return;
        e.currentTarget.setPointerCapture(e.pointerId);
        capturedPointerId.current = e.pointerId;
        dragged.current = false;
        dragStart.current = getSvgCoords(e);
        setAim(null);
    }
    function handlePointerMove(e) {
        if (capturedPointerId.current !== e.pointerId)
            return;
        const p = getSvgCoords(e);
        const start = dragStart.current;
        if (!start)
            return;
        if (!dragged.current && Math.hypot(p.x - start.x, p.y - start.y) > TAP_THRESHOLD) {
            dragged.current = true;
        }
        if (dragged.current && !placingPowder)
            setAim(p);
    }
    function handlePointerUp(e) {
        if (capturedPointerId.current !== e.pointerId)
            return;
        capturedPointerId.current = null;
        const p = getSvgCoords(e);
        setAim(null);
        if (placingPowder) {
            const x = Math.min(CARROM_BOARD_SIZE - CARROM_COIN_RADIUS, Math.max(CARROM_COIN_RADIUS, p.x));
            const y = Math.min(CARROM_BOARD_SIZE - CARROM_COIN_RADIUS, Math.max(CARROM_COIN_RADIUS, p.y));
            setPlacingPowder(false);
            onPowder?.(x, y);
            return;
        }
        if (!canPlay || !dragged.current)
            return;
        const dx = p.x - myStriker.x;
        const dy = p.y - myStriker.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 1)
            return;
        const power = Math.min(1, dist / MAX_DRAG_UNITS);
        if (power < MIN_POWER)
            return;
        onStrike(Math.atan2(-dy, -dx), power);
    }
    const nameOf = (id) => room.players?.find((p) => p.userId === id)?.name?.trim() || (id === meId ? 'You' : 'Player');
    const banner = placingPowder
        ? 'Tap the board where you want powder'
        : carrom.phase === 'done'
            ? carrom.winnerId === meId
                ? '🏆 You win!'
                : carrom.winnerId
                    ? `${nameOf(carrom.winnerId)} wins`
                    : "It's a tie"
            : myTurn
                ? carrom.pendingQueen === meId
                    ? 'Cover the queen — pot a coin to claim it'
                    : 'Your shot — drag and release'
                : carrom.pendingQueen === carrom.playerIds[carrom.turnIndex]
                    ? `${nameOf(carrom.playerIds[carrom.turnIndex])} must cover the queen`
                    : `${nameOf(carrom.playerIds[carrom.turnIndex])}'s shot`;
    const power = aim ? Math.min(1, Math.hypot(aim.x - myStriker.x, aim.y - myStriker.y) / MAX_DRAG_UNITS) : 0;
    const aimObstacles = useMemo(() => carrom.pieces
        .filter((p) => !p.potted && carromPieceKind(p.id) !== 'striker')
        .map((p) => ({
        x: animPos[p.id]?.x ?? p.x,
        y: animPos[p.id]?.y ?? p.y,
        r: CARROM_COIN_RADIUS,
    })), 
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [carrom.pieces, animPos]);
    const visiblePieces = carrom.pieces.filter((p) => replaying || !p.potted);
    return (_jsxs("div", { className: "carrom-page", children: [_jsxs("div", { className: `carrom-banner${canPlay || placingPowder ? ' live' : ''}`, children: [(canPlay || placingPowder) && _jsx("span", { className: "carrom-banner-dot" }), _jsx("span", { children: banner })] }), _jsx("div", { className: "carrom-scores", children: carrom.playerIds.map((id) => (_jsxs("div", { className: `carrom-score-chip${carrom.turnIndex === carrom.playerIds.indexOf(id) && carrom.phase !== 'done' ? ' active' : ''}`, children: [_jsxs("span", { className: "carrom-score-name", children: [nameOf(id), carrom.pendingQueen === id ? ' 👑' : ''] }), _jsx("span", { className: "carrom-score-value", children: carrom.scores[id] ?? 0 })] }, id))) }), _jsx("div", { className: "game-table-stage", children: _jsxs("div", { className: "carrom-board-wrap", children: [_jsxs("svg", { ref: svgRef, viewBox: `${-RAIL} ${-RAIL} ${CARROM_BOARD_SIZE + 2 * RAIL} ${CARROM_BOARD_SIZE + 2 * RAIL}`, style: {
                                display: 'block', width: '100%', height: '100%',
                                touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none',
                                cursor: canPlay || placingPowder ? 'crosshair' : 'default',
                            }, "aria-label": "Carrom board", onPointerDown: handlePointerDown, onPointerMove: handlePointerMove, onPointerUp: handlePointerUp, onPointerCancel: () => { setAim(null); capturedPointerId.current = null; }, children: [_jsxs("defs", { children: [_jsxs("radialGradient", { id: "carromFeltFill", cx: "50%", cy: "42%", r: "78%", children: [_jsx("stop", { offset: "0%", stopColor: "#f0d0a0" }), _jsx("stop", { offset: "55%", stopColor: "#d4a574" }), _jsx("stop", { offset: "100%", stopColor: "#a06a38" })] }), _jsxs("linearGradient", { id: "carromWoodFill", x1: "0%", y1: "0%", x2: "100%", y2: "100%", children: [_jsx("stop", { offset: "0%", stopColor: "#9a6436" }), _jsx("stop", { offset: "40%", stopColor: "#6b3f22" }), _jsx("stop", { offset: "100%", stopColor: "#2e1c10" })] }), _jsxs("radialGradient", { id: "strikerFill", cx: "35%", cy: "30%", r: "75%", children: [_jsx("stop", { offset: "0%", stopColor: "#fffdf2" }), _jsx("stop", { offset: "55%", stopColor: "#fde68a" }), _jsx("stop", { offset: "100%", stopColor: "#ca8a04" })] }), _jsxs("radialGradient", { id: "coinWhiteFill", cx: "35%", cy: "30%", r: "75%", children: [_jsx("stop", { offset: "0%", stopColor: "#ffffff" }), _jsx("stop", { offset: "70%", stopColor: "#e8ecf1" }), _jsx("stop", { offset: "100%", stopColor: "#aab2bf" })] }), _jsxs("radialGradient", { id: "coinBlackFill", cx: "35%", cy: "30%", r: "75%", children: [_jsx("stop", { offset: "0%", stopColor: "#4b5563" }), _jsx("stop", { offset: "65%", stopColor: "#1f2937" }), _jsx("stop", { offset: "100%", stopColor: "#030712" })] }), _jsxs("radialGradient", { id: "queenFill", cx: "35%", cy: "30%", r: "75%", children: [_jsx("stop", { offset: "0%", stopColor: "#fca5a5" }), _jsx("stop", { offset: "60%", stopColor: "#dc2626" }), _jsx("stop", { offset: "100%", stopColor: "#7f1d1d" })] }), _jsxs("radialGradient", { id: "carromPocketFill", cx: "45%", cy: "40%", r: "70%", children: [_jsx("stop", { offset: "0%", stopColor: "#222" }), _jsx("stop", { offset: "70%", stopColor: "#060606" }), _jsx("stop", { offset: "100%", stopColor: "#000000" })] })] }), _jsx("rect", { x: -RAIL, y: -RAIL, width: CARROM_BOARD_SIZE + 2 * RAIL, height: CARROM_BOARD_SIZE + 2 * RAIL, rx: 6, fill: "url(#carromWoodFill)" }), [-10, 5, 25, 45, 70, 95, 120, 145, 170, 195].map((y, i) => (_jsx("line", { x1: -RAIL + 1, y1: y, x2: CARROM_BOARD_SIZE + RAIL - 1, y2: y + (i % 2 ? 1.5 : -1), stroke: "rgba(0,0,0,0.14)", strokeWidth: 0.4 }, `g-${i}`))), _jsx("rect", { x: 0, y: 0, width: CARROM_BOARD_SIZE, height: CARROM_BOARD_SIZE, fill: "url(#carromFeltFill)" }), _jsx("circle", { cx: CARROM_BOARD_SIZE / 2, cy: CARROM_BOARD_SIZE / 2, r: CARROM_BOARD_SIZE * 0.42, fill: "rgba(255,255,255,0.07)" }), _jsx(PowderSpots, { spots: powderSpots, radius: CARROM_POWDER_RADIUS }), placingPowder && (_jsx("rect", { x: 0, y: 0, width: CARROM_BOARD_SIZE, height: CARROM_BOARD_SIZE, fill: "rgba(250,250,255,0.06)", stroke: "#facc15", strokeWidth: 0.7, strokeDasharray: "2,1.5" })), _jsx("rect", { x: CARROM_BOARD_SIZE * 0.08, y: CARROM_BOARD_SIZE * 0.08, width: CARROM_BOARD_SIZE * 0.84, height: CARROM_BOARD_SIZE * 0.84, fill: "none", stroke: "#5c3a21", strokeWidth: 0.75 }), _jsx("rect", { x: CARROM_BOARD_SIZE * 0.08, y: CARROM_BOARD_SIZE * 0.08, width: CARROM_BOARD_SIZE * 0.84, height: CARROM_BOARD_SIZE * 0.84, fill: "none", stroke: "#a67c52", strokeWidth: 0.25, opacity: 0.6 }), _jsx(CenterRosette, {}), Object.values(carrom.sides).map((side, i) => (_jsx(BaselineMarks, { side: side }, i))), CORNERS.map((c, i) => {
                                    const dx = c.x === 0 ? 1 : -1;
                                    const dy = c.y === 0 ? 1 : -1;
                                    const arrowPath = [
                                        `M ${c.x + dx * CARROM_POCKET_RADIUS * 1.5} ${c.y + dy * CARROM_POCKET_RADIUS * 1.5}`,
                                        `L ${c.x + dx * CARROM_POCKET_RADIUS * 4.2} ${c.y + dy * CARROM_POCKET_RADIUS * 1.5}`,
                                        `M ${c.x + dx * CARROM_POCKET_RADIUS * 1.5} ${c.y + dy * CARROM_POCKET_RADIUS * 1.5}`,
                                        `L ${c.x + dx * CARROM_POCKET_RADIUS * 1.5} ${c.y + dy * CARROM_POCKET_RADIUS * 4.2}`,
                                        `M ${c.x + dx * CARROM_POCKET_RADIUS * 1.8} ${c.y + dy * CARROM_POCKET_RADIUS * 1.8}`,
                                        `L ${c.x + dx * CARROM_POCKET_RADIUS * 3.6} ${c.y + dy * CARROM_POCKET_RADIUS * 3.6}`,
                                    ].join(' ');
                                    return (_jsxs("g", { opacity: 0.55, children: [_jsx("path", { d: arrowPath, stroke: "#6b4423", strokeWidth: 0.55, fill: "none" }), _jsx("circle", { cx: c.x + dx * CARROM_POCKET_RADIUS * 3.2, cy: c.y + dy * CARROM_POCKET_RADIUS * 3.2, r: 1.3, fill: "none", stroke: "#6b4423", strokeWidth: 0.4 })] }, `arrow-${i}`));
                                }), CORNERS.map((c, i) => (_jsx(Pocket, { x: c.x, y: c.y }, i))), visiblePieces.map((p) => {
                                    const pos = animPos[p.id] ?? p;
                                    return (_jsx("g", { transform: `translate(${pos.x} ${pos.y})`, children: _jsx(Piece, { id: p.id }) }, p.id));
                                }), canPlay && !replaying && (_jsx("circle", { cx: myStriker.x, cy: myStriker.y, r: CARROM_STRIKER_RADIUS + 1.5, fill: "none", stroke: "#facc15", strokeWidth: 0.6, strokeDasharray: "1.5,1.5" })), aim && (_jsx(AimMarker, { myStriker: myStriker, aim: aim, power: power, obstacles: aimObstacles }))] }), !canPlay && carrom.phase !== 'done' && (_jsx("div", { className: "carrom-dim-overlay", "aria-hidden": "true" }))] }) }), _jsx("div", { className: "carrom-power-track", "aria-label": `Power: ${Math.round(power * 100)}%`, children: _jsx("div", { className: "carrom-power-fill", style: { width: `${Math.round(power * 100)}%`, backgroundColor: powerColor(power) } }) }), carrom.lastEvent && (_jsx("p", { className: "carrom-event", children: carrom.lastEvent })), !isSpectating && onPowder && (_jsx("div", { className: "carrom-powder-row", children: _jsx("button", { type: "button", className: `carrom-powder-btn${placingPowder ? ' active' : ''}${!canPowder ? ' disabled' : ''}`, onClick: () => { if (canPowder)
                        setPlacingPowder((v) => !v); }, disabled: !canPowder, "aria-label": placingPowder ? 'Cancel powder placement' : `Place powder, ${powderLeft} left`, children: placingPowder
                        ? 'Cancel · tap board to dust'
                        : `Powder · ${powderLeft} left${powderSpots.length > 0 ? ` · ${powderSpots.length} on board` : ''}` }) })), carrom.phase === 'done' && (_jsx("div", { className: "carrom-result-overlay", children: _jsxs("div", { className: "carrom-result-card", children: [_jsx("span", { className: "carrom-result-trophy", children: "\uD83C\uDFC6" }), _jsx("strong", { children: carrom.winnerId === meId ? 'You won' : carrom.winnerId ? 'You lost' : "It's a tie" }), !isSpectating && onRematch && (_jsx("button", { type: "button", className: "btn btn-primary", onClick: onRematch, disabled: busy, children: "Play again" }))] }) }))] }));
}
