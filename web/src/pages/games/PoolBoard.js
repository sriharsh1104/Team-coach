import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * 8-Ball Pool board — web port of mobile's PoolBoard.tsx.
 *
 * Pull back from the cue ball and release to shoot; the entire shot result
 * (every bounce, every pocket) comes from the server and is replayed here.
 * Ball-in-hand: tap to spot the cue ball before dragging to aim.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { GAME_PHYSICS_FRAME_MS, POOL_BALL_HEX, POOL_BALL_RADIUS, POOL_POCKET_RADIUS, POOL_POCKETS, POOL_POWDER_RADIUS, POOL_TABLE_HEIGHT, POOL_TABLE_WIDTH, poolBallGroup, } from '../../api/games';
import { aimWithBank, findGhostBall, unitVec } from '../../games/aimGuides';
import { playPhysicsFrames } from '../../games/playPhysicsFrames';
/** Table units you pull back for full power. */
const MAX_DRAG_UNITS = 45;
const MIN_POWER = 0.08;
/** Movement under this is treated as a tap (for ball-in-hand placement). */
const TAP_THRESHOLD = 3;
/** Extra room around the felt in the SVG viewBox so corner pockets are fully visible. */
const RAIL_X = 14;
const RAIL_Y = 7;
const CUSHION = 2.2;
function clamp255(n) {
    return Math.max(0, Math.min(255, Math.round(n)));
}
function lighten(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const r = clamp255(((n >> 16) & 255) + (255 - ((n >> 16) & 255)) * amt);
    const g = clamp255(((n >> 8) & 255) + (255 - ((n >> 8) & 255)) * amt);
    const b = clamp255((n & 255) + (255 - (n & 255)) * amt);
    return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}
function darken(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const r = clamp255(((n >> 16) & 255) * (1 - amt));
    const g = clamp255(((n >> 8) & 255) * (1 - amt));
    const b = clamp255((n & 255) * (1 - amt));
    return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}
function ballGradId(hex) {
    return `ball-${hex.replace('#', '')}`;
}
/** Green → amber → red power meter colour. */
function powerColor(power) {
    if (power < 0.5)
        return '#22c55e';
    if (power < 0.8)
        return '#eab308';
    return '#ef4444';
}
/** All ball geometry centred at (0,0); parent <g> carries the translate. */
function Ball({ id }) {
    const group = poolBallGroup(id);
    const isCue = id === 0;
    const r = POOL_BALL_RADIUS;
    const hex = isCue ? null : POOL_BALL_HEX[id];
    const baseFill = isCue
        ? 'url(#cueBallFill)'
        : group === 'stripes'
            ? 'url(#stripeBaseFill)'
            : `url(#${ballGradId(hex)})`;
    return (_jsxs(_Fragment, { children: [_jsx("circle", { cx: r * 0.28, cy: r * 0.32, r: r * 0.98, fill: "rgba(0,0,0,0.35)" }), _jsx("circle", { cx: 0, cy: 0, r: r, fill: baseFill, stroke: "rgba(0,0,0,0.4)", strokeWidth: 0.22 }), group === 'stripes' && hex ? (_jsxs(_Fragment, { children: [_jsx("line", { x1: -r * 0.92, x2: r * 0.92, y1: 0, y2: 0, stroke: hex, strokeWidth: r * 1.05, strokeLinecap: "butt" }), _jsx("line", { x1: -r * 0.88, x2: r * 0.88, y1: -r * 0.48, y2: -r * 0.48, stroke: "rgba(255,255,255,0.35)", strokeWidth: 0.2 }), _jsx("line", { x1: -r * 0.88, x2: r * 0.88, y1: r * 0.48, y2: r * 0.48, stroke: "rgba(0,0,0,0.25)", strokeWidth: 0.2 })] })) : null, _jsx("circle", { cx: -r * 0.32, cy: -r * 0.38, r: r * 0.28, fill: "rgba(255,255,255,0.45)" }), !isCue ? (_jsxs(_Fragment, { children: [_jsx("circle", { cx: 0, cy: 0, r: r * 0.5, fill: "#f8fafc", stroke: "rgba(0,0,0,0.2)", strokeWidth: 0.14 }), _jsx("text", { x: 0, y: r * 0.3, fontSize: r * 1.0, fontWeight: "bold", fill: "#1f2937", textAnchor: "middle", dominantBaseline: "middle", style: { userSelect: 'none', pointerEvents: 'none' }, children: id })] })) : (_jsx("circle", { cx: r * 0.15, cy: r * 0.1, r: r * 0.18, fill: "rgba(96,165,250,0.35)" }))] }));
}
function Pocket({ x, y, r }) {
    return (_jsxs("g", { children: [_jsx("circle", { cx: x, cy: y, r: r + 1.1, fill: "#1a120c", stroke: "#3f2a1a", strokeWidth: 0.45 }), _jsx("circle", { cx: x, cy: y, r: r, fill: "url(#pocketFill)" }), [0.35, 0.55, 0.75].map((f) => (_jsx("circle", { cx: x, cy: y, r: r * f, fill: "none", stroke: "rgba(120,90,60,0.35)", strokeWidth: 0.25 }, f))), [0, 45, 90, 135].map((deg) => {
                const rad = (deg * Math.PI) / 180;
                return (_jsx("line", { x1: x + Math.cos(rad) * r * 0.2, y1: y + Math.sin(rad) * r * 0.2, x2: x + Math.cos(rad) * r * 0.85, y2: y + Math.sin(rad) * r * 0.85, stroke: "rgba(120,90,60,0.3)", strokeWidth: 0.22 }, deg));
            })] }));
}
function CueStick({ cue, aim, power }) {
    const dx = aim.x - cue.x;
    const dy = aim.y - cue.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;
    const px = -uy;
    const py = ux;
    const gap = POOL_BALL_RADIUS + 1.5 + power * 9;
    const length = 38;
    const tipWidth = 0.32;
    const buttWidth = 1.35;
    const tip = { x: cue.x + ux * gap, y: cue.y + uy * gap };
    const butt = { x: tip.x + ux * length, y: tip.y + uy * length };
    const wrapStart = { x: tip.x + ux * length * 0.62, y: tip.y + uy * length * 0.62 };
    const pts = [
        `${tip.x + px * tipWidth},${tip.y + py * tipWidth}`,
        `${tip.x - px * tipWidth},${tip.y - py * tipWidth}`,
        `${butt.x - px * buttWidth},${butt.y - py * buttWidth}`,
        `${butt.x + px * buttWidth},${butt.y + py * buttWidth}`,
    ].join(' ');
    const wrapPts = [
        `${wrapStart.x + px * 0.85},${wrapStart.y + py * 0.85}`,
        `${wrapStart.x - px * 0.85},${wrapStart.y - py * 0.85}`,
        `${butt.x - px * buttWidth},${butt.y - py * buttWidth}`,
        `${butt.x + px * buttWidth},${butt.y + py * buttWidth}`,
    ].join(' ');
    return (_jsxs(_Fragment, { children: [_jsx("polygon", { points: pts, fill: "url(#cueWoodFill)", stroke: "rgba(0,0,0,0.45)", strokeWidth: 0.15 }), _jsx("polygon", { points: wrapPts, fill: "#2a2118", opacity: 0.85 }), _jsx("circle", { cx: tip.x, cy: tip.y, r: tipWidth * 1.5, fill: "#93c5fd", stroke: "rgba(0,0,0,0.35)", strokeWidth: 0.12 }), _jsx("circle", { cx: tip.x, cy: tip.y, r: tipWidth * 0.7, fill: "#e0f2fe" })] }));
}
function AimMarker({ cue, aim, power, obstacles }) {
    const color = powerColor(power);
    const pull = unitVec(aim.x - cue.x, aim.y - cue.y);
    const dir = { x: -pull.x, y: -pull.y };
    const ghost = findGhostBall(cue, dir, obstacles, POOL_BALL_RADIUS);
    const path = ghost
        ? [cue, ghost.ghost]
        : aimWithBank(cue, dir, POOL_TABLE_WIDTH, POOL_TABLE_HEIGHT, POOL_BALL_RADIUS + 0.4, 70);
    const tip = path[path.length - 1];
    const prev = path[path.length - 2] ?? cue;
    const tipDir = unitVec(tip.x - prev.x, tip.y - prev.y);
    const tpx = -tipDir.y;
    const tpy = tipDir.x;
    const arrowLen = 2.8;
    const arrowWidth = 1.4;
    const apex = { x: tip.x + tipDir.x * arrowLen, y: tip.y + tipDir.y * arrowLen };
    const baseL = { x: tip.x + tpx * arrowWidth, y: tip.y + tpy * arrowWidth };
    const baseR = { x: tip.x - tpx * arrowWidth, y: tip.y - tpy * arrowWidth };
    return (_jsxs(_Fragment, { children: [path.slice(0, -1).map((p, i) => (_jsx("line", { x1: p.x, y1: p.y, x2: path[i + 1].x, y2: path[i + 1].y, stroke: color, strokeWidth: 0.75, strokeDasharray: i === 0 ? undefined : '1.4,1.1', opacity: i === 0 ? 1 : 0.75 }, i))), _jsx("polygon", { points: `${apex.x},${apex.y} ${baseL.x},${baseL.y} ${baseR.x},${baseR.y}`, fill: color }), ghost ? (_jsxs(_Fragment, { children: [_jsx("circle", { cx: ghost.ghost.x, cy: ghost.ghost.y, r: POOL_BALL_RADIUS, fill: "none", stroke: color, strokeWidth: 0.55, strokeDasharray: "1.2,1", opacity: 0.9 }), _jsx("line", { x1: ghost.ghost.x, y1: ghost.ghost.y, x2: ghost.target.x, y2: ghost.target.y, stroke: color, strokeWidth: 0.45, strokeDasharray: "1,1.2", opacity: 0.7 })] })) : null, _jsxs("text", { x: aim.x, y: aim.y - 4, fontSize: 4.5, fontWeight: "bold", fill: color, textAnchor: "middle", style: { userSelect: 'none', pointerEvents: 'none' }, children: [Math.round(power * 100), "%"] })] }));
}
function PowderSpots({ spots, radius }) {
    return (_jsx(_Fragment, { children: spots.map((s, i) => (_jsx("circle", { cx: s.x, cy: s.y, r: radius, fill: "rgba(255,255,255,0.045)", stroke: "rgba(255,255,255,0.1)", strokeWidth: 0.4 }, i))) }));
}
export function PoolBoard({ room, meId, busy, isSpectating, onShoot, onPowder, onRematch }) {
    const pool = room.pool;
    const powderLeft = pool.powderLeft?.[meId] ?? 0;
    const powderSpots = pool.powderSpots ?? [];
    const canPowder = !!onPowder && !busy && !isSpectating && pool.phase !== 'done' &&
        powderLeft > 0 && pool.playerIds.includes(meId);
    const [cuePlacement, setCuePlacement] = useState(null);
    const [aim, setAim] = useState(null);
    const [replaying, setReplaying] = useState(false);
    const [animPos, setAnimPos] = useState({});
    const [placingPowder, setPlacingPowder] = useState(false);
    const svgRef = useRef(null);
    const dragStart = useRef(null);
    const dragged = useRef(false);
    const capturedPointerId = useRef(null);
    const lastVersion = useRef(pool.version);
    const prefersReducedMotion = useRef(typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const myTurn = pool.phase !== 'done' && pool.playerIds[pool.turnIndex] === meId;
    const canPlay = myTurn && !busy && !isSpectating;
    // Reset ball-in-hand placement when it's no longer in-hand or turn changes
    useEffect(() => {
        if (!pool.ballInHand)
            setCuePlacement(null);
    }, [pool.ballInHand, pool.turnIndex]);
    useEffect(() => {
        if (!canPowder)
            setPlacingPowder(false);
    }, [canPowder]);
    // Physics replay
    useEffect(() => {
        if (!pool.lastShot || pool.version === lastVersion.current)
            return;
        lastVersion.current = pool.version;
        setReplaying(true);
        const cancel = playPhysicsFrames(pool.lastShot.frames, (positions) => setAnimPos(positions), GAME_PHYSICS_FRAME_MS, () => { setAnimPos({}); setReplaying(false); }, prefersReducedMotion.current);
        return cancel;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pool.version, pool.lastShot]);
    function effectiveCue() {
        return pool.ballInHand && cuePlacement ? cuePlacement : pool.balls[0];
    }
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
            const x = Math.min(POOL_TABLE_WIDTH - POOL_BALL_RADIUS, Math.max(POOL_BALL_RADIUS, p.x));
            const y = Math.min(POOL_TABLE_HEIGHT - POOL_BALL_RADIUS, Math.max(POOL_BALL_RADIUS, p.y));
            setPlacingPowder(false);
            onPowder?.(x, y);
            return;
        }
        if (!canPlay)
            return;
        if (!dragged.current) {
            if (pool.ballInHand) {
                setCuePlacement({
                    x: Math.min(POOL_TABLE_WIDTH - POOL_BALL_RADIUS, Math.max(POOL_BALL_RADIUS, p.x)),
                    y: Math.min(POOL_TABLE_HEIGHT - POOL_BALL_RADIUS, Math.max(POOL_BALL_RADIUS, p.y)),
                });
            }
            return;
        }
        const cue = effectiveCue();
        const dx = p.x - cue.x;
        const dy = p.y - cue.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 1)
            return;
        const power = Math.min(1, dist / MAX_DRAG_UNITS);
        if (power < MIN_POWER)
            return;
        onShoot(Math.atan2(-dy, -dx), power, pool.ballInHand ? cue : undefined);
    }
    const nameOf = (id) => room.players?.find((p) => p.userId === id)?.name?.trim() || (id === meId ? 'You' : 'Player');
    const myGroup = pool.groups[meId];
    const groupLabel = myGroup === 'solids' ? 'You: Solids' : myGroup === 'stripes' ? 'You: Stripes' : 'Table Open';
    const banner = placingPowder
        ? 'Tap the table where you want powder'
        : pool.phase === 'done'
            ? pool.winnerId === meId ? '🏆 You win!' : `${nameOf(pool.winnerId ?? '')} wins`
            : myTurn
                ? pool.ballInHand
                    ? 'Ball in hand — tap to spot, then drag to aim'
                    : 'Your shot — drag back and release'
                : `${nameOf(pool.playerIds[pool.turnIndex])}'s shot`;
    const cue = effectiveCue();
    const power = aim ? Math.min(1, Math.hypot(aim.x - cue.x, aim.y - cue.y) / MAX_DRAG_UNITS) : 0;
    const uniqueBallHexes = useMemo(() => [...new Set(Object.values(POOL_BALL_HEX))], []);
    const aimObstacles = useMemo(() => pool.balls
        .filter((b) => !b.potted && b.id !== 0)
        .map((b) => ({ x: animPos[b.id]?.x ?? b.x, y: animPos[b.id]?.y ?? b.y, r: POOL_BALL_RADIUS })), 
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pool.balls, animPos]);
    const visibleBalls = pool.balls.filter((b) => replaying || !b.potted);
    return (_jsxs("div", { className: "pool-page", children: [_jsxs("div", { className: `pool-banner${canPlay || placingPowder ? ' live' : ''}`, children: [(canPlay || placingPowder) && _jsx("span", { className: "pool-banner-dot" }), _jsx("span", { children: banner })] }), _jsxs("div", { className: "pool-info-row", children: [_jsx("span", { className: "pool-group-label", children: groupLabel }), pool.lastEvent ? _jsx("span", { className: "pool-event", children: pool.lastEvent }) : null] }), _jsx("div", { className: "game-table-stage", children: _jsxs("div", { className: "pool-board-wrap", children: [_jsxs("svg", { ref: svgRef, viewBox: `${-RAIL_X} ${-RAIL_Y} ${POOL_TABLE_WIDTH + 2 * RAIL_X} ${POOL_TABLE_HEIGHT + 2 * RAIL_Y}`, style: {
                                display: 'block', width: '100%', height: '100%',
                                touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none',
                                cursor: canPlay || placingPowder ? 'crosshair' : 'default',
                            }, "aria-label": "Pool table", onPointerDown: handlePointerDown, onPointerMove: handlePointerMove, onPointerUp: handlePointerUp, onPointerCancel: () => { setAim(null); capturedPointerId.current = null; }, children: [_jsxs("defs", { children: [_jsxs("radialGradient", { id: "poolFeltFill", cx: "48%", cy: "38%", r: "78%", children: [_jsx("stop", { offset: "0%", stopColor: "#2bb86a" }), _jsx("stop", { offset: "45%", stopColor: "#178a45" }), _jsx("stop", { offset: "100%", stopColor: "#0a4d28" })] }), _jsxs("linearGradient", { id: "poolWoodFill", x1: "0%", y1: "0%", x2: "100%", y2: "100%", children: [_jsx("stop", { offset: "0%", stopColor: "#9a6436" }), _jsx("stop", { offset: "35%", stopColor: "#6b3f22" }), _jsx("stop", { offset: "70%", stopColor: "#4a2a16" }), _jsx("stop", { offset: "100%", stopColor: "#2a170c" })] }), _jsxs("linearGradient", { id: "cushionFill", x1: "0%", y1: "0%", x2: "0%", y2: "100%", children: [_jsx("stop", { offset: "0%", stopColor: "#0f6b38" }), _jsx("stop", { offset: "50%", stopColor: "#0a4f2a" }), _jsx("stop", { offset: "100%", stopColor: "#083d20" })] }), _jsxs("radialGradient", { id: "pocketFill", cx: "45%", cy: "40%", r: "70%", children: [_jsx("stop", { offset: "0%", stopColor: "#222" }), _jsx("stop", { offset: "55%", stopColor: "#0a0a0a" }), _jsx("stop", { offset: "100%", stopColor: "#000" })] }), _jsxs("radialGradient", { id: "cueBallFill", cx: "35%", cy: "30%", r: "75%", children: [_jsx("stop", { offset: "0%", stopColor: "#fffef7" }), _jsx("stop", { offset: "55%", stopColor: "#fdf6e3" }), _jsx("stop", { offset: "100%", stopColor: "#d9cfb3" })] }), _jsxs("radialGradient", { id: "stripeBaseFill", cx: "35%", cy: "30%", r: "75%", children: [_jsx("stop", { offset: "0%", stopColor: "#ffffff" }), _jsx("stop", { offset: "60%", stopColor: "#f1f5f9" }), _jsx("stop", { offset: "100%", stopColor: "#cbd5e1" })] }), _jsxs("radialGradient", { id: "cueWoodFill", cx: "40%", cy: "50%", r: "60%", gradientUnits: "objectBoundingBox", children: [_jsx("stop", { offset: "0%", stopColor: "#d4a574" }), _jsx("stop", { offset: "55%", stopColor: "#8b5a2b" }), _jsx("stop", { offset: "100%", stopColor: "#4a2e12" })] }), uniqueBallHexes.map((hex) => (_jsxs("radialGradient", { id: ballGradId(hex), cx: "35%", cy: "30%", r: "75%", children: [_jsx("stop", { offset: "0%", stopColor: lighten(hex, 0.65) }), _jsx("stop", { offset: "55%", stopColor: hex }), _jsx("stop", { offset: "100%", stopColor: darken(hex, 0.35) })] }, hex)))] }), _jsx("rect", { x: -RAIL_X, y: -RAIL_Y, width: POOL_TABLE_WIDTH + 2 * RAIL_X, height: POOL_TABLE_HEIGHT + 2 * RAIL_Y, rx: 5, fill: "url(#poolWoodFill)" }), [-8, -3, 2, 8, 14, 22, 30, 38, 48, 58, 70, 82, 92].map((y, i) => (_jsx("line", { x1: -RAIL_X + 1, y1: y, x2: POOL_TABLE_WIDTH + RAIL_X - 1, y2: y + (i % 2 === 0 ? 1.2 : -0.8), stroke: "rgba(0,0,0,0.12)", strokeWidth: 0.35 }, `grain-${i}`))), _jsx("rect", { x: 0, y: 0, width: POOL_TABLE_WIDTH, height: POOL_TABLE_HEIGHT, rx: 2.5, fill: "url(#poolFeltFill)" }), _jsx("ellipse", { cx: POOL_TABLE_WIDTH / 2, cy: POOL_TABLE_HEIGHT / 2, rx: POOL_TABLE_WIDTH * 0.42, ry: POOL_TABLE_HEIGHT * 0.38, fill: "rgba(255,255,255,0.06)" }), _jsx(PowderSpots, { spots: powderSpots, radius: POOL_POWDER_RADIUS }), placingPowder && (_jsx("rect", { x: 0, y: 0, width: POOL_TABLE_WIDTH, height: POOL_TABLE_HEIGHT, fill: "rgba(250,250,255,0.06)", stroke: "#facc15", strokeWidth: 0.7, strokeDasharray: "2,1.5" })), _jsx("rect", { x: 0, y: 0, width: POOL_TABLE_WIDTH, height: CUSHION, fill: "url(#cushionFill)", opacity: 0.9 }), _jsx("rect", { x: 0, y: POOL_TABLE_HEIGHT - CUSHION, width: POOL_TABLE_WIDTH, height: CUSHION, fill: "url(#cushionFill)", opacity: 0.9 }), _jsx("rect", { x: 0, y: 0, width: CUSHION, height: POOL_TABLE_HEIGHT, fill: "url(#cushionFill)", opacity: 0.9 }), _jsx("rect", { x: POOL_TABLE_WIDTH - CUSHION, y: 0, width: CUSHION, height: POOL_TABLE_HEIGHT, fill: "url(#cushionFill)", opacity: 0.9 }), _jsx("rect", { x: CUSHION, y: CUSHION, width: POOL_TABLE_WIDTH - 2 * CUSHION, height: 0.35, fill: "rgba(255,255,255,0.12)" }), _jsx("line", { x1: POOL_TABLE_WIDTH * 0.25, y1: CUSHION + 0.5, x2: POOL_TABLE_WIDTH * 0.25, y2: POOL_TABLE_HEIGHT - CUSHION - 0.5, stroke: "rgba(255,255,255,0.14)", strokeWidth: 0.35, strokeDasharray: "1.5,1.2" }), _jsx("circle", { cx: POOL_TABLE_WIDTH * 0.25, cy: POOL_TABLE_HEIGHT / 2, r: 0.7, fill: "rgba(255,255,255,0.35)" }), _jsx("circle", { cx: POOL_TABLE_WIDTH * 0.75, cy: POOL_TABLE_HEIGHT / 2, r: 0.7, fill: "rgba(255,255,255,0.28)" }), [0.17, 0.33, 0.67, 0.83].map((f, i) => (_jsxs("g", { children: [_jsx("rect", { x: POOL_TABLE_WIDTH * f - 0.7, y: -RAIL_Y / 2 - 0.7, width: 1.4, height: 1.4, fill: "#f0e2c4", opacity: 0.7, transform: `rotate(45 ${POOL_TABLE_WIDTH * f} ${-RAIL_Y / 2})` }), _jsx("rect", { x: POOL_TABLE_WIDTH * f - 0.7, y: POOL_TABLE_HEIGHT + RAIL_Y / 2 - 0.7, width: 1.4, height: 1.4, fill: "#f0e2c4", opacity: 0.7, transform: `rotate(45 ${POOL_TABLE_WIDTH * f} ${POOL_TABLE_HEIGHT + RAIL_Y / 2})` })] }, `railx-${i}`))), [0.25, 0.75].map((f, i) => (_jsxs("g", { children: [_jsx("rect", { x: -RAIL_X / 2 - 0.7, y: POOL_TABLE_HEIGHT * f - 0.7, width: 1.4, height: 1.4, fill: "#f0e2c4", opacity: 0.7, transform: `rotate(45 ${-RAIL_X / 2} ${POOL_TABLE_HEIGHT * f})` }), _jsx("rect", { x: POOL_TABLE_WIDTH + RAIL_X / 2 - 0.7, y: POOL_TABLE_HEIGHT * f - 0.7, width: 1.4, height: 1.4, fill: "#f0e2c4", opacity: 0.7, transform: `rotate(45 ${POOL_TABLE_WIDTH + RAIL_X / 2} ${POOL_TABLE_HEIGHT * f})` })] }, `raily-${i}`))), POOL_POCKETS.map((p, i) => (_jsx(Pocket, { x: p.x, y: p.y, r: POOL_POCKET_RADIUS }, i))), visibleBalls.map((b) => {
                                    const pos = animPos[b.id] ?? b;
                                    return (_jsx("g", { transform: `translate(${pos.x} ${pos.y})`, children: _jsx(Ball, { id: b.id }) }, b.id));
                                }), pool.ballInHand && myTurn && !cuePlacement && (_jsx("circle", { cx: cue.x, cy: cue.y, r: POOL_BALL_RADIUS + 1.2, fill: "none", stroke: "#facc15", strokeWidth: 0.6, strokeDasharray: "1.5,1.5" })), aim && canPlay && !replaying && (_jsx(CueStick, { cue: cue, aim: aim, power: power })), aim && (_jsx(AimMarker, { cue: cue, aim: aim, power: power, obstacles: aimObstacles }))] }), !canPlay && pool.phase !== 'done' && (_jsx("div", { className: "pool-dim-overlay", "aria-hidden": "true" }))] }) }), _jsx("div", { className: "pool-power-track", "aria-label": `Power: ${Math.round(power * 100)}%`, children: _jsx("div", { className: "pool-power-fill", style: { width: `${Math.round(power * 100)}%`, backgroundColor: powerColor(power) } }) }), !isSpectating && onPowder && (_jsx("div", { className: "pool-powder-row", children: _jsx("button", { type: "button", className: `pool-powder-btn${placingPowder ? ' active' : ''}${!canPowder ? ' disabled' : ''}`, onClick: () => { if (canPowder)
                        setPlacingPowder((v) => !v); }, disabled: !canPowder, "aria-label": placingPowder ? 'Cancel powder placement' : `Place powder, ${powderLeft} left`, children: placingPowder
                        ? 'Cancel · tap table to dust'
                        : `Powder · ${powderLeft} left${powderSpots.length > 0 ? ` · ${powderSpots.length} on table` : ''}` }) })), pool.phase === 'done' && (_jsx("div", { className: "pool-result-overlay", children: _jsxs("div", { className: "pool-result-card", children: [_jsx("span", { className: "pool-result-trophy", children: "\uD83C\uDFC6" }), _jsx("strong", { children: pool.winnerId === meId ? 'You won' : pool.winnerId ? 'You lost' : 'Draw' }), !isSpectating && onRematch && (_jsx("button", { type: "button", className: "btn btn-primary", onClick: onRematch, disabled: busy, children: "Play again" }))] }) }))] }));
}
