/**
 * 8-Ball Pool board — web port of mobile's PoolBoard.tsx.
 *
 * Pull back from the cue ball and release to shoot; the entire shot result
 * (every bounce, every pocket) comes from the server and is replayed here.
 * Ball-in-hand: tap to spot the cue ball before dragging to aim.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  GAME_PHYSICS_FRAME_MS,
  PoolPublicState,
  POOL_BALL_HEX,
  POOL_BALL_RADIUS,
  POOL_POCKET_RADIUS,
  POOL_POCKETS,
  POOL_POWDER_RADIUS,
  POOL_TABLE_HEIGHT,
  POOL_TABLE_WIDTH,
  poolBallGroup,
  RoomView,
} from '../../api/games';
import { aimWithBank, findGhostBall, unitVec } from '../../games/aimGuides';
import { playPhysicsFrames, PiecePos } from '../../games/playPhysicsFrames';

type Props = {
  room: RoomView;
  meId: string;
  busy: boolean;
  isSpectating: boolean;
  onShoot: (angle: number, power: number, cueBallPos?: { x: number; y: number }) => void;
  onPowder?: (x: number, y: number) => void;
  onRematch?: () => void;
};

/** Table units you pull back for full power. */
const MAX_DRAG_UNITS = 45;
const MIN_POWER = 0.08;
/** Movement under this is treated as a tap (for ball-in-hand placement). */
const TAP_THRESHOLD = 3;
/** Extra room around the felt in the SVG viewBox so corner pockets are fully visible. */
const RAIL_X = 14;
const RAIL_Y = 7;
const CUSHION = 2.2;

function clamp255(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function lighten(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp255(((n >> 16) & 255) + (255 - ((n >> 16) & 255)) * amt);
  const g = clamp255(((n >> 8) & 255) + (255 - ((n >> 8) & 255)) * amt);
  const b = clamp255((n & 255) + (255 - (n & 255)) * amt);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

function darken(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp255(((n >> 16) & 255) * (1 - amt));
  const g = clamp255(((n >> 8) & 255) * (1 - amt));
  const b = clamp255((n & 255) * (1 - amt));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

function ballGradId(hex: string): string {
  return `ball-${hex.replace('#', '')}`;
}

/** Green → amber → red power meter colour. */
function powerColor(power: number): string {
  if (power < 0.5) return '#22c55e';
  if (power < 0.8) return '#eab308';
  return '#ef4444';
}

/** All ball geometry centred at (0,0); parent <g> carries the translate. */
function Ball({ id }: { id: number }) {
  const group = poolBallGroup(id);
  const isCue = id === 0;
  const r = POOL_BALL_RADIUS;
  const hex = isCue ? null : POOL_BALL_HEX[id];
  const baseFill = isCue
    ? 'url(#cueBallFill)'
    : group === 'stripes'
      ? 'url(#stripeBaseFill)'
      : `url(#${ballGradId(hex!)})`;
  return (
    <>
      {/* drop shadow */}
      <circle cx={r * 0.28} cy={r * 0.32} r={r * 0.98} fill="rgba(0,0,0,0.35)" />
      <circle cx={0} cy={0} r={r} fill={baseFill} stroke="rgba(0,0,0,0.4)" strokeWidth={0.22} />
      {group === 'stripes' && hex ? (
        <>
          <line
            x1={-r * 0.92} x2={r * 0.92} y1={0} y2={0}
            stroke={hex} strokeWidth={r * 1.05} strokeLinecap="butt"
          />
          <line
            x1={-r * 0.88} x2={r * 0.88} y1={-r * 0.48} y2={-r * 0.48}
            stroke="rgba(255,255,255,0.35)" strokeWidth={0.2}
          />
          <line
            x1={-r * 0.88} x2={r * 0.88} y1={r * 0.48} y2={r * 0.48}
            stroke="rgba(0,0,0,0.25)" strokeWidth={0.2}
          />
        </>
      ) : null}
      {/* specular highlight */}
      <circle cx={-r * 0.32} cy={-r * 0.38} r={r * 0.28} fill="rgba(255,255,255,0.45)" />
      {!isCue ? (
        <>
          <circle cx={0} cy={0} r={r * 0.5} fill="#f8fafc" stroke="rgba(0,0,0,0.2)" strokeWidth={0.14} />
          <text
            x={0} y={r * 0.3}
            fontSize={r * 1.0} fontWeight="bold" fill="#1f2937"
            textAnchor="middle" dominantBaseline="middle"
            style={{ userSelect: 'none', pointerEvents: 'none' }}
          >
            {id}
          </text>
        </>
      ) : (
        <circle cx={r * 0.15} cy={r * 0.1} r={r * 0.18} fill="rgba(96,165,250,0.35)" />
      )}
    </>
  );
}

function Pocket({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <g>
      <circle cx={x} cy={y} r={r + 1.1} fill="#1a120c" stroke="#3f2a1a" strokeWidth={0.45} />
      <circle cx={x} cy={y} r={r} fill="url(#pocketFill)" />
      {[0.35, 0.55, 0.75].map((f) => (
        <circle
          key={f} cx={x} cy={y} r={r * f}
          fill="none" stroke="rgba(120,90,60,0.35)" strokeWidth={0.25}
        />
      ))}
      {[0, 45, 90, 135].map((deg) => {
        const rad = (deg * Math.PI) / 180;
        return (
          <line
            key={deg}
            x1={x + Math.cos(rad) * r * 0.2} y1={y + Math.sin(rad) * r * 0.2}
            x2={x + Math.cos(rad) * r * 0.85} y2={y + Math.sin(rad) * r * 0.85}
            stroke="rgba(120,90,60,0.3)" strokeWidth={0.22}
          />
        );
      })}
    </g>
  );
}

function CueStick({ cue, aim, power }: {
  cue: { x: number; y: number };
  aim: { x: number; y: number };
  power: number;
}) {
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

  return (
    <>
      <polygon points={pts} fill="url(#cueWoodFill)" stroke="rgba(0,0,0,0.45)" strokeWidth={0.15} />
      <polygon points={wrapPts} fill="#2a2118" opacity={0.85} />
      <circle cx={tip.x} cy={tip.y} r={tipWidth * 1.5} fill="#93c5fd" stroke="rgba(0,0,0,0.35)" strokeWidth={0.12} />
      <circle cx={tip.x} cy={tip.y} r={tipWidth * 0.7} fill="#e0f2fe" />
    </>
  );
}

function AimMarker({ cue, aim, power, obstacles }: {
  cue: { x: number; y: number };
  aim: { x: number; y: number };
  power: number;
  obstacles: { x: number; y: number; r: number }[];
}) {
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

  return (
    <>
      {path.slice(0, -1).map((p, i) => (
        <line
          key={i}
          x1={p.x} y1={p.y} x2={path[i + 1].x} y2={path[i + 1].y}
          stroke={color} strokeWidth={0.75}
          strokeDasharray={i === 0 ? undefined : '1.4,1.1'}
          opacity={i === 0 ? 1 : 0.75}
        />
      ))}
      <polygon points={`${apex.x},${apex.y} ${baseL.x},${baseL.y} ${baseR.x},${baseR.y}`} fill={color} />
      {ghost ? (
        <>
          <circle
            cx={ghost.ghost.x} cy={ghost.ghost.y} r={POOL_BALL_RADIUS}
            fill="none" stroke={color} strokeWidth={0.55} strokeDasharray="1.2,1" opacity={0.9}
          />
          <line
            x1={ghost.ghost.x} y1={ghost.ghost.y} x2={ghost.target.x} y2={ghost.target.y}
            stroke={color} strokeWidth={0.45} strokeDasharray="1,1.2" opacity={0.7}
          />
        </>
      ) : null}
      <text
        x={aim.x} y={aim.y - 4}
        fontSize={4.5} fontWeight="bold" fill={color} textAnchor="middle"
        style={{ userSelect: 'none', pointerEvents: 'none' }}
      >
        {Math.round(power * 100)}%
      </text>
    </>
  );
}

function PowderSpots({ spots, radius }: { spots: { x: number; y: number; by: string }[]; radius: number }) {
  return (
    <>
      {spots.map((s, i) => (
        <circle
          key={i} cx={s.x} cy={s.y} r={radius}
          fill="rgba(255,255,255,0.045)" stroke="rgba(255,255,255,0.1)" strokeWidth={0.4}
        />
      ))}
    </>
  );
}

export function PoolBoard({ room, meId, busy, isSpectating, onShoot, onPowder, onRematch }: Props) {
  const pool = room.pool as PoolPublicState;
  const powderLeft = pool.powderLeft?.[meId] ?? 0;
  const powderSpots = pool.powderSpots ?? [];
  const canPowder =
    !!onPowder && !busy && !isSpectating && pool.phase !== 'done' &&
    powderLeft > 0 && pool.playerIds.includes(meId);

  const [cuePlacement, setCuePlacement] = useState<{ x: number; y: number } | null>(null);
  const [aim, setAim] = useState<{ x: number; y: number } | null>(null);
  const [replaying, setReplaying] = useState(false);
  const [animPos, setAnimPos] = useState<Record<number, PiecePos>>({});
  const [placingPowder, setPlacingPowder] = useState(false);

  const svgRef = useRef<SVGSVGElement>(null);
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const capturedPointerId = useRef<number | null>(null);
  const lastVersion = useRef(pool.version);
  const prefersReducedMotion = useRef(
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  const myTurn = pool.phase !== 'done' && pool.playerIds[pool.turnIndex] === meId;
  const canPlay = myTurn && !busy && !isSpectating;

  // Reset ball-in-hand placement when it's no longer in-hand or turn changes
  useEffect(() => {
    if (!pool.ballInHand) setCuePlacement(null);
  }, [pool.ballInHand, pool.turnIndex]);

  useEffect(() => {
    if (!canPowder) setPlacingPowder(false);
  }, [canPowder]);

  // Physics replay
  useEffect(() => {
    if (!pool.lastShot || pool.version === lastVersion.current) return;
    lastVersion.current = pool.version;
    setReplaying(true);
    const cancel = playPhysicsFrames(
      pool.lastShot.frames,
      (positions) => setAnimPos(positions),
      GAME_PHYSICS_FRAME_MS,
      () => { setAnimPos({}); setReplaying(false); },
      prefersReducedMotion.current,
    );
    return cancel;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool.version, pool.lastShot]);

  function effectiveCue() {
    return pool.ballInHand && cuePlacement ? cuePlacement : pool.balls[0];
  }

  function getSvgCoords(e: React.PointerEvent<SVGSVGElement>): { x: number; y: number } {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    return pt.matrixTransform(svg.getScreenCTM()!.inverse());
  }

  function handlePointerDown(e: React.PointerEvent<SVGSVGElement>) {
    if ((!canPlay && !placingPowder) || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    capturedPointerId.current = e.pointerId;
    dragged.current = false;
    dragStart.current = getSvgCoords(e);
    setAim(null);
  }

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>) {
    if (capturedPointerId.current !== e.pointerId) return;
    const p = getSvgCoords(e);
    const start = dragStart.current;
    if (!start) return;
    if (!dragged.current && Math.hypot(p.x - start.x, p.y - start.y) > TAP_THRESHOLD) {
      dragged.current = true;
    }
    if (dragged.current && !placingPowder) setAim(p);
  }

  function handlePointerUp(e: React.PointerEvent<SVGSVGElement>) {
    if (capturedPointerId.current !== e.pointerId) return;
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

    if (!canPlay) return;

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
    if (dist < 1) return;
    const power = Math.min(1, dist / MAX_DRAG_UNITS);
    if (power < MIN_POWER) return;
    onShoot(Math.atan2(-dy, -dx), power, pool.ballInHand ? cue : undefined);
  }

  const nameOf = (id: string) =>
    room.players?.find((p) => p.userId === id)?.name?.trim() || (id === meId ? 'You' : 'Player');

  const myGroup = pool.groups[meId];
  const groupLabel =
    myGroup === 'solids' ? 'You: Solids' : myGroup === 'stripes' ? 'You: Stripes' : 'Table Open';

  const banner =
    placingPowder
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

  const aimObstacles = useMemo(
    () => pool.balls
      .filter((b) => !b.potted && b.id !== 0)
      .map((b) => ({ x: animPos[b.id]?.x ?? b.x, y: animPos[b.id]?.y ?? b.y, r: POOL_BALL_RADIUS })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pool.balls, animPos],
  );

  const visibleBalls = pool.balls.filter((b) => replaying || !b.potted);

  return (
    <div className="pool-page">
      {/* Status banner */}
      <div className={`pool-banner${canPlay || placingPowder ? ' live' : ''}`}>
        {(canPlay || placingPowder) && <span className="pool-banner-dot" />}
        <span>{banner}</span>
      </div>

      {/* Group / event info */}
      <div className="pool-info-row">
        <span className="pool-group-label">{groupLabel}</span>
        {pool.lastEvent ? <span className="pool-event">{pool.lastEvent}</span> : null}
      </div>

      {/* 3D stage + table */}
      <div className="game-table-stage">
        <div className="pool-board-wrap">
          <svg
            ref={svgRef}
            viewBox={`${-RAIL_X} ${-RAIL_Y} ${POOL_TABLE_WIDTH + 2 * RAIL_X} ${POOL_TABLE_HEIGHT + 2 * RAIL_Y}`}
            style={{
              display: 'block', width: '100%', height: '100%',
              touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none',
              cursor: canPlay || placingPowder ? 'crosshair' : 'default',
            } as React.CSSProperties}
            aria-label="Pool table"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={() => { setAim(null); capturedPointerId.current = null; }}
          >
            <defs>
              <radialGradient id="poolFeltFill" cx="48%" cy="38%" r="78%">
                <stop offset="0%" stopColor="#2bb86a" />
                <stop offset="45%" stopColor="#178a45" />
                <stop offset="100%" stopColor="#0a4d28" />
              </radialGradient>
              <linearGradient id="poolWoodFill" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#9a6436" />
                <stop offset="35%" stopColor="#6b3f22" />
                <stop offset="70%" stopColor="#4a2a16" />
                <stop offset="100%" stopColor="#2a170c" />
              </linearGradient>
              <linearGradient id="cushionFill" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#0f6b38" />
                <stop offset="50%" stopColor="#0a4f2a" />
                <stop offset="100%" stopColor="#083d20" />
              </linearGradient>
              <radialGradient id="pocketFill" cx="45%" cy="40%" r="70%">
                <stop offset="0%" stopColor="#222" />
                <stop offset="55%" stopColor="#0a0a0a" />
                <stop offset="100%" stopColor="#000" />
              </radialGradient>
              <radialGradient id="cueBallFill" cx="35%" cy="30%" r="75%">
                <stop offset="0%" stopColor="#fffef7" />
                <stop offset="55%" stopColor="#fdf6e3" />
                <stop offset="100%" stopColor="#d9cfb3" />
              </radialGradient>
              <radialGradient id="stripeBaseFill" cx="35%" cy="30%" r="75%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="60%" stopColor="#f1f5f9" />
                <stop offset="100%" stopColor="#cbd5e1" />
              </radialGradient>
              <radialGradient id="cueWoodFill" cx="40%" cy="50%" r="60%" gradientUnits="objectBoundingBox">
                <stop offset="0%" stopColor="#d4a574" />
                <stop offset="55%" stopColor="#8b5a2b" />
                <stop offset="100%" stopColor="#4a2e12" />
              </radialGradient>
              {uniqueBallHexes.map((hex) => (
                <radialGradient key={hex} id={ballGradId(hex)} cx="35%" cy="30%" r="75%">
                  <stop offset="0%" stopColor={lighten(hex, 0.65)} />
                  <stop offset="55%" stopColor={hex} />
                  <stop offset="100%" stopColor={darken(hex, 0.35)} />
                </radialGradient>
              ))}
            </defs>

            {/* Outer wood apron */}
            <rect
              x={-RAIL_X} y={-RAIL_Y}
              width={POOL_TABLE_WIDTH + 2 * RAIL_X} height={POOL_TABLE_HEIGHT + 2 * RAIL_Y}
              rx={5} fill="url(#poolWoodFill)"
            />
            {/* Wood grain streaks */}
            {[-8, -3, 2, 8, 14, 22, 30, 38, 48, 58, 70, 82, 92].map((y, i) => (
              <line
                key={`grain-${i}`}
                x1={-RAIL_X + 1} y1={y}
                x2={POOL_TABLE_WIDTH + RAIL_X - 1} y2={y + (i % 2 === 0 ? 1.2 : -0.8)}
                stroke="rgba(0,0,0,0.12)" strokeWidth={0.35}
              />
            ))}

            {/* Felt */}
            <rect x={0} y={0} width={POOL_TABLE_WIDTH} height={POOL_TABLE_HEIGHT} rx={2.5} fill="url(#poolFeltFill)" />
            {/* Soft overhead lamp wash */}
            <ellipse
              cx={POOL_TABLE_WIDTH / 2} cy={POOL_TABLE_HEIGHT / 2}
              rx={POOL_TABLE_WIDTH * 0.42} ry={POOL_TABLE_HEIGHT * 0.38}
              fill="rgba(255,255,255,0.06)"
            />

            <PowderSpots spots={powderSpots} radius={POOL_POWDER_RADIUS} />
            {placingPowder && (
              <rect
                x={0} y={0} width={POOL_TABLE_WIDTH} height={POOL_TABLE_HEIGHT}
                fill="rgba(250,250,255,0.06)" stroke="#facc15" strokeWidth={0.7} strokeDasharray="2,1.5"
              />
            )}

            {/* Cushion bevels */}
            <rect x={0} y={0} width={POOL_TABLE_WIDTH} height={CUSHION} fill="url(#cushionFill)" opacity={0.9} />
            <rect x={0} y={POOL_TABLE_HEIGHT - CUSHION} width={POOL_TABLE_WIDTH} height={CUSHION} fill="url(#cushionFill)" opacity={0.9} />
            <rect x={0} y={0} width={CUSHION} height={POOL_TABLE_HEIGHT} fill="url(#cushionFill)" opacity={0.9} />
            <rect x={POOL_TABLE_WIDTH - CUSHION} y={0} width={CUSHION} height={POOL_TABLE_HEIGHT} fill="url(#cushionFill)" opacity={0.9} />
            {/* Cushion highlight */}
            <rect x={CUSHION} y={CUSHION} width={POOL_TABLE_WIDTH - 2 * CUSHION} height={0.35} fill="rgba(255,255,255,0.12)" />

            {/* Head string + rack spot */}
            <line
              x1={POOL_TABLE_WIDTH * 0.25} y1={CUSHION + 0.5}
              x2={POOL_TABLE_WIDTH * 0.25} y2={POOL_TABLE_HEIGHT - CUSHION - 0.5}
              stroke="rgba(255,255,255,0.14)" strokeWidth={0.35} strokeDasharray="1.5,1.2"
            />
            <circle cx={POOL_TABLE_WIDTH * 0.25} cy={POOL_TABLE_HEIGHT / 2} r={0.7} fill="rgba(255,255,255,0.35)" />
            <circle cx={POOL_TABLE_WIDTH * 0.75} cy={POOL_TABLE_HEIGHT / 2} r={0.7} fill="rgba(255,255,255,0.28)" />

            {/* Rail diamonds */}
            {[0.17, 0.33, 0.67, 0.83].map((f, i) => (
              <g key={`railx-${i}`}>
                <rect
                  x={POOL_TABLE_WIDTH * f - 0.7} y={-RAIL_Y / 2 - 0.7}
                  width={1.4} height={1.4} fill="#f0e2c4" opacity={0.7}
                  transform={`rotate(45 ${POOL_TABLE_WIDTH * f} ${-RAIL_Y / 2})`}
                />
                <rect
                  x={POOL_TABLE_WIDTH * f - 0.7} y={POOL_TABLE_HEIGHT + RAIL_Y / 2 - 0.7}
                  width={1.4} height={1.4} fill="#f0e2c4" opacity={0.7}
                  transform={`rotate(45 ${POOL_TABLE_WIDTH * f} ${POOL_TABLE_HEIGHT + RAIL_Y / 2})`}
                />
              </g>
            ))}
            {[0.25, 0.75].map((f, i) => (
              <g key={`raily-${i}`}>
                <rect
                  x={-RAIL_X / 2 - 0.7} y={POOL_TABLE_HEIGHT * f - 0.7}
                  width={1.4} height={1.4} fill="#f0e2c4" opacity={0.7}
                  transform={`rotate(45 ${-RAIL_X / 2} ${POOL_TABLE_HEIGHT * f})`}
                />
                <rect
                  x={POOL_TABLE_WIDTH + RAIL_X / 2 - 0.7} y={POOL_TABLE_HEIGHT * f - 0.7}
                  width={1.4} height={1.4} fill="#f0e2c4" opacity={0.7}
                  transform={`rotate(45 ${POOL_TABLE_WIDTH + RAIL_X / 2} ${POOL_TABLE_HEIGHT * f})`}
                />
              </g>
            ))}

            {POOL_POCKETS.map((p, i) => (
              <Pocket key={i} x={p.x} y={p.y} r={POOL_POCKET_RADIUS} />
            ))}

            {/* Balls */}
            {visibleBalls.map((b) => {
              const pos = animPos[b.id] ?? b;
              return (
                <g key={b.id} transform={`translate(${pos.x} ${pos.y})`}>
                  <Ball id={b.id} />
                </g>
              );
            })}

            {/* Ball-in-hand indicator ring */}
            {pool.ballInHand && myTurn && !cuePlacement && (
              <circle
                cx={cue.x} cy={cue.y} r={POOL_BALL_RADIUS + 1.2}
                fill="none" stroke="#facc15" strokeWidth={0.6} strokeDasharray="1.5,1.5"
              />
            )}

            {/* Aim guide & cue stick */}
            {aim && canPlay && !replaying && (
              <CueStick cue={cue} aim={aim} power={power} />
            )}
            {aim && (
              <AimMarker cue={cue} aim={aim} power={power} obstacles={aimObstacles} />
            )}
          </svg>

          {!canPlay && pool.phase !== 'done' && (
            <div className="pool-dim-overlay" aria-hidden="true" />
          )}
        </div>
      </div>

      {/* Power bar */}
      <div className="pool-power-track" aria-label={`Power: ${Math.round(power * 100)}%`}>
        <div
          className="pool-power-fill"
          style={{ width: `${Math.round(power * 100)}%`, backgroundColor: powerColor(power) }}
        />
      </div>

      {/* Powder button */}
      {!isSpectating && onPowder && (
        <div className="pool-powder-row">
          <button
            type="button"
            className={`pool-powder-btn${placingPowder ? ' active' : ''}${!canPowder ? ' disabled' : ''}`}
            onClick={() => { if (canPowder) setPlacingPowder((v) => !v); }}
            disabled={!canPowder}
            aria-label={placingPowder ? 'Cancel powder placement' : `Place powder, ${powderLeft} left`}
          >
            {placingPowder
              ? 'Cancel · tap table to dust'
              : `Powder · ${powderLeft} left${powderSpots.length > 0 ? ` · ${powderSpots.length} on table` : ''}`}
          </button>
        </div>
      )}

      {/* Result overlay */}
      {pool.phase === 'done' && (
        <div className="pool-result-overlay">
          <div className="pool-result-card">
            <span className="pool-result-trophy">🏆</span>
            <strong>{pool.winnerId === meId ? 'You won' : pool.winnerId ? 'You lost' : 'Draw'}</strong>
            {!isSpectating && onRematch && (
              <button type="button" className="btn btn-primary" onClick={onRematch} disabled={busy}>
                Play again
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
