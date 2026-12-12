/**
 * Carrom board — web port of mobile's CarromBoard.tsx.
 *
 * Pull back from the striker spot on your baseline and release to flick;
 * the entire shot result comes from the server and is replayed here.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CarromPublicState,
  CarromSide,
  CARROM_BOARD_SIZE,
  CARROM_COIN_RADIUS,
  CARROM_POCKET_RADIUS,
  CARROM_POWDER_RADIUS,
  CARROM_STRIKER_RADIUS,
  GAME_PHYSICS_FRAME_MS,
  carromBaselineSpot,
  carromCoinHex,
  carromPieceKind,
  RoomView,
} from '../../api/games';
import { aimWithBank, findGhostBall, unitVec } from '../../games/aimGuides';
import { playPhysicsFrames, PiecePos } from '../../games/playPhysicsFrames';

type Props = {
  room: RoomView;
  meId: string;
  busy: boolean;
  isSpectating: boolean;
  onStrike: (angle: number, power: number) => void;
  onPowder?: (x: number, y: number) => void;
  onRematch?: () => void;
};

const MAX_DRAG_UNITS = 55;
const MIN_POWER = 0.08;
const TAP_THRESHOLD = 3;
/** Extra room inside the SVG viewBox so corner pockets render as full circles. */
const RAIL = 16;

const CORNERS: { x: number; y: number }[] = [
  { x: 0, y: 0 },
  { x: CARROM_BOARD_SIZE, y: 0 },
  { x: 0, y: CARROM_BOARD_SIZE },
  { x: CARROM_BOARD_SIZE, y: CARROM_BOARD_SIZE },
];

function powerColor(power: number): string {
  if (power < 0.5) return '#22c55e';
  if (power < 0.8) return '#eab308';
  return '#ef4444';
}

/** All geometry centred at (0,0); parent <g> carries the translate. */
function Piece({ id }: { id: number }) {
  const kind = carromPieceKind(id);
  const r = kind === 'striker' ? CARROM_STRIKER_RADIUS : CARROM_COIN_RADIUS;
  const fill =
    kind === 'striker'
      ? 'url(#strikerFill)'
      : kind === 'queen'
        ? 'url(#queenFill)'
        : carromCoinHex(id) === '#f8fafc'
          ? 'url(#coinWhiteFill)'
          : 'url(#coinBlackFill)';
  const stroke =
    kind === 'queen' ? '#7f1d1d' : carromCoinHex(id) === '#f8fafc' ? 'rgba(0,0,0,0.4)' : '#000';

  return (
    <>
      {/* drop shadow */}
      <circle cx={r * 0.28} cy={r * 0.32} r={r * 0.98} fill="rgba(0,0,0,0.32)" />
      <circle cx={0} cy={0} r={r} fill={fill} stroke={stroke} strokeWidth={0.4} />
      {/* carved rings */}
      <circle cx={0} cy={0} r={r * 0.72} fill="none"
        stroke={kind === 'queen' ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.22)'} strokeWidth={0.35} />
      <circle cx={0} cy={0} r={r * 0.42} fill="none"
        stroke={kind === 'striker' ? 'rgba(120,60,10,0.45)' : 'rgba(0,0,0,0.2)'} strokeWidth={0.3} />
      {kind === 'striker' && (
        <circle cx={0} cy={0} r={r * 0.18} fill="rgba(255,255,255,0.55)" />
      )}
      {kind === 'queen' && (
        <circle cx={0} cy={0} r={r * 0.22} fill="#fef3c7" stroke="#7f1d1d" strokeWidth={0.25} />
      )}
      {/* specular */}
      <circle cx={-r * 0.3} cy={-r * 0.35} r={r * 0.22} fill="rgba(255,255,255,0.4)" />
    </>
  );
}

function BaselineMarks({ side }: { side: CarromSide }) {
  const spot = carromBaselineSpot(side);
  const horizontal = side === 'bottom' || side === 'top';
  const half = CARROM_BOARD_SIZE * 0.22;
  const dotOffset = CARROM_BOARD_SIZE * 0.1;
  const x1 = horizontal ? spot.x - half : spot.x;
  const y1 = horizontal ? spot.y : spot.y - half;
  const x2 = horizontal ? spot.x + half : spot.x;
  const y2 = horizontal ? spot.y : spot.y + half;
  return (
    <g opacity={0.7}>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#6b4423" strokeWidth={0.65} />
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#a67c52" strokeWidth={0.25} opacity={0.7} />
      <circle
        cx={horizontal ? spot.x - dotOffset : spot.x}
        cy={horizontal ? spot.y : spot.y - dotOffset}
        r={1.6} fill="none" stroke="#6b4423" strokeWidth={0.45}
      />
      <circle
        cx={horizontal ? spot.x + dotOffset : spot.x}
        cy={horizontal ? spot.y : spot.y + dotOffset}
        r={1.6} fill="none" stroke="#6b4423" strokeWidth={0.45}
      />
      <circle cx={spot.x} cy={spot.y} r={1.1} fill="#6b4423" opacity={0.55} />
    </g>
  );
}

function CenterRosette() {
  const cx = CARROM_BOARD_SIZE / 2;
  const cy = CARROM_BOARD_SIZE / 2;
  const petals = 8;
  const petalR = CARROM_BOARD_SIZE * 0.045;
  const ring = CARROM_BOARD_SIZE * 0.09;
  return (
    <g opacity={0.65}>
      <circle cx={cx} cy={cy} r={CARROM_BOARD_SIZE * 0.14} fill="none" stroke="#6b4423" strokeWidth={0.7} />
      <circle cx={cx} cy={cy} r={CARROM_BOARD_SIZE * 0.105} fill="none"
        stroke="#8b5a2b" strokeWidth={0.4} strokeDasharray="1.5,1" />
      {Array.from({ length: petals }, (_, i) => {
        const a = (i / petals) * Math.PI * 2;
        return (
          <circle
            key={i}
            cx={cx + Math.cos(a) * ring} cy={cy + Math.sin(a) * ring}
            r={petalR} fill="none" stroke="#6b4423" strokeWidth={0.4}
          />
        );
      })}
      <circle cx={cx} cy={cy} r={CARROM_BOARD_SIZE * 0.028} fill="#6b4423" opacity={0.5} />
    </g>
  );
}

function Pocket({ x, y }: { x: number; y: number }) {
  const r = CARROM_POCKET_RADIUS;
  return (
    <g>
      <circle cx={x} cy={y} r={r + 1.4} fill="#1a120c" stroke="#4a3220" strokeWidth={0.5} />
      <circle cx={x} cy={y} r={r} fill="url(#carromPocketFill)" />
      {[0.4, 0.65].map((f) => (
        <circle
          key={f} cx={x} cy={y} r={r * f}
          fill="none" stroke="rgba(140,100,60,0.35)" strokeWidth={0.3}
        />
      ))}
    </g>
  );
}

function AimMarker({ myStriker, aim, power, obstacles }: {
  myStriker: { x: number; y: number };
  aim: { x: number; y: number };
  power: number;
  obstacles: { x: number; y: number; r: number }[];
}) {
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

  return (
    <>
      <polygon points={flickPts} fill="rgba(248,250,252,0.55)" stroke="rgba(0,0,0,0.25)" strokeWidth={0.2} />
      <line
        x1={aim.x} y1={aim.y} x2={myStriker.x} y2={myStriker.y}
        stroke="#f8fafc" strokeWidth={0.8} opacity={0.85}
      />
      {path.slice(0, -1).map((p, i) => (
        <line
          key={i}
          x1={p.x} y1={p.y} x2={path[i + 1].x} y2={path[i + 1].y}
          stroke={color} strokeWidth={1}
          strokeDasharray={i === 0 ? undefined : '1.5,1.1'}
          opacity={i === 0 ? 1 : 0.75}
        />
      ))}
      <polygon points={`${apex.x},${apex.y} ${baseL.x},${baseL.y} ${baseR.x},${baseR.y}`} fill={color} />
      {ghost ? (
        <>
          <circle
            cx={ghost.ghost.x} cy={ghost.ghost.y} r={CARROM_STRIKER_RADIUS}
            fill="none" stroke={color} strokeWidth={0.55} strokeDasharray="1.2,1"
          />
          <line
            x1={ghost.ghost.x} y1={ghost.ghost.y} x2={ghost.target.x} y2={ghost.target.y}
            stroke={color} strokeWidth={0.45} strokeDasharray="1,1.2" opacity={0.7}
          />
        </>
      ) : null}
      <text
        x={aim.x} y={aim.y - 5}
        fontSize={5} fontWeight="bold" fill={color} textAnchor="middle"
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

export function CarromBoard({ room, meId, busy, isSpectating, onStrike, onPowder, onRematch }: Props) {
  const carrom = room.carrom as CarromPublicState;
  const powderLeft = carrom.powderLeft?.[meId] ?? 0;
  const powderSpots = carrom.powderSpots ?? [];
  const canPowder =
    !!onPowder && !busy && !isSpectating && carrom.phase !== 'done' &&
    powderLeft > 0 && carrom.playerIds.includes(meId);

  const [aim, setAim] = useState<{ x: number; y: number } | null>(null);
  const [replaying, setReplaying] = useState(false);
  const [animPos, setAnimPos] = useState<Record<number, PiecePos>>({});
  const [placingPowder, setPlacingPowder] = useState(false);

  const svgRef = useRef<SVGSVGElement>(null);
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const capturedPointerId = useRef<number | null>(null);
  const lastVersion = useRef(carrom.version);
  const prefersReducedMotion = useRef(
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  const myTurn = carrom.phase !== 'done' && carrom.playerIds[carrom.turnIndex] === meId;
  const canPlay = myTurn && !busy && !isSpectating;

  useEffect(() => {
    if (!canPowder) setPlacingPowder(false);
  }, [canPowder]);

  // Physics replay
  useEffect(() => {
    if (!carrom.lastShot || carrom.version === lastVersion.current) return;
    lastVersion.current = carrom.version;
    setReplaying(true);
    const cancel = playPhysicsFrames(
      carrom.lastShot.frames,
      (positions) => setAnimPos(positions),
      GAME_PHYSICS_FRAME_MS,
      () => { setAnimPos({}); setReplaying(false); },
      prefersReducedMotion.current,
    );
    return cancel;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carrom.version, carrom.lastShot]);

  const myStriker = useMemo(() => {
    const side = carrom.sides[meId];
    return side
      ? carromBaselineSpot(side)
      : { x: CARROM_BOARD_SIZE / 2, y: CARROM_BOARD_SIZE - 22 };
  }, [carrom.sides, meId]);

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
      const x = Math.min(CARROM_BOARD_SIZE - CARROM_COIN_RADIUS, Math.max(CARROM_COIN_RADIUS, p.x));
      const y = Math.min(CARROM_BOARD_SIZE - CARROM_COIN_RADIUS, Math.max(CARROM_COIN_RADIUS, p.y));
      setPlacingPowder(false);
      onPowder?.(x, y);
      return;
    }

    if (!canPlay || !dragged.current) return;

    const dx = p.x - myStriker.x;
    const dy = p.y - myStriker.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) return;
    const power = Math.min(1, dist / MAX_DRAG_UNITS);
    if (power < MIN_POWER) return;
    onStrike(Math.atan2(-dy, -dx), power);
  }

  const nameOf = (id: string) =>
    room.players?.find((p) => p.userId === id)?.name?.trim() || (id === meId ? 'You' : 'Player');

  const banner =
    placingPowder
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

  const aimObstacles = useMemo(
    () =>
      carrom.pieces
        .filter((p) => !p.potted && carromPieceKind(p.id) !== 'striker')
        .map((p) => ({
          x: animPos[p.id]?.x ?? p.x,
          y: animPos[p.id]?.y ?? p.y,
          r: CARROM_COIN_RADIUS,
        })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [carrom.pieces, animPos],
  );

  const visiblePieces = carrom.pieces.filter((p) => replaying || !p.potted);

  return (
    <div className="carrom-page">
      {/* Status banner */}
      <div className={`carrom-banner${canPlay || placingPowder ? ' live' : ''}`}>
        {(canPlay || placingPowder) && <span className="carrom-banner-dot" />}
        <span>{banner}</span>
      </div>

      {/* Scores */}
      <div className="carrom-scores">
        {carrom.playerIds.map((id) => (
          <div
            key={id}
            className={`carrom-score-chip${carrom.turnIndex === carrom.playerIds.indexOf(id) && carrom.phase !== 'done' ? ' active' : ''}`}
          >
            <span className="carrom-score-name">
              {nameOf(id)}{carrom.pendingQueen === id ? ' 👑' : ''}
            </span>
            <span className="carrom-score-value">{carrom.scores[id] ?? 0}</span>
          </div>
        ))}
      </div>

      {/* 3D stage + board */}
      <div className="game-table-stage">
        <div className="carrom-board-wrap">
          <svg
            ref={svgRef}
            viewBox={`${-RAIL} ${-RAIL} ${CARROM_BOARD_SIZE + 2 * RAIL} ${CARROM_BOARD_SIZE + 2 * RAIL}`}
            style={{
              display: 'block', width: '100%', height: '100%',
              touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none',
              cursor: canPlay || placingPowder ? 'crosshair' : 'default',
            } as React.CSSProperties}
            aria-label="Carrom board"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={() => { setAim(null); capturedPointerId.current = null; }}
          >
            <defs>
              <radialGradient id="carromFeltFill" cx="50%" cy="42%" r="78%">
                <stop offset="0%" stopColor="#f0d0a0" />
                <stop offset="55%" stopColor="#d4a574" />
                <stop offset="100%" stopColor="#a06a38" />
              </radialGradient>
              <linearGradient id="carromWoodFill" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#9a6436" />
                <stop offset="40%" stopColor="#6b3f22" />
                <stop offset="100%" stopColor="#2e1c10" />
              </linearGradient>
              <radialGradient id="strikerFill" cx="35%" cy="30%" r="75%">
                <stop offset="0%" stopColor="#fffdf2" />
                <stop offset="55%" stopColor="#fde68a" />
                <stop offset="100%" stopColor="#ca8a04" />
              </radialGradient>
              <radialGradient id="coinWhiteFill" cx="35%" cy="30%" r="75%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="70%" stopColor="#e8ecf1" />
                <stop offset="100%" stopColor="#aab2bf" />
              </radialGradient>
              <radialGradient id="coinBlackFill" cx="35%" cy="30%" r="75%">
                <stop offset="0%" stopColor="#4b5563" />
                <stop offset="65%" stopColor="#1f2937" />
                <stop offset="100%" stopColor="#030712" />
              </radialGradient>
              <radialGradient id="queenFill" cx="35%" cy="30%" r="75%">
                <stop offset="0%" stopColor="#fca5a5" />
                <stop offset="60%" stopColor="#dc2626" />
                <stop offset="100%" stopColor="#7f1d1d" />
              </radialGradient>
              <radialGradient id="carromPocketFill" cx="45%" cy="40%" r="70%">
                <stop offset="0%" stopColor="#222" />
                <stop offset="70%" stopColor="#060606" />
                <stop offset="100%" stopColor="#000000" />
              </radialGradient>
            </defs>

            {/* Outer wood frame */}
            <rect
              x={-RAIL} y={-RAIL}
              width={CARROM_BOARD_SIZE + 2 * RAIL} height={CARROM_BOARD_SIZE + 2 * RAIL}
              rx={6} fill="url(#carromWoodFill)"
            />
            {/* Wood grain */}
            {[-10, 5, 25, 45, 70, 95, 120, 145, 170, 195].map((y, i) => (
              <line
                key={`g-${i}`}
                x1={-RAIL + 1} y1={y}
                x2={CARROM_BOARD_SIZE + RAIL - 1} y2={y + (i % 2 ? 1.5 : -1)}
                stroke="rgba(0,0,0,0.14)" strokeWidth={0.4}
              />
            ))}

            {/* Playing surface */}
            <rect x={0} y={0} width={CARROM_BOARD_SIZE} height={CARROM_BOARD_SIZE} fill="url(#carromFeltFill)" />
            {/* Soft vignette */}
            <circle
              cx={CARROM_BOARD_SIZE / 2} cy={CARROM_BOARD_SIZE / 2}
              r={CARROM_BOARD_SIZE * 0.42} fill="rgba(255,255,255,0.07)"
            />

            <PowderSpots spots={powderSpots} radius={CARROM_POWDER_RADIUS} />
            {placingPowder && (
              <rect
                x={0} y={0} width={CARROM_BOARD_SIZE} height={CARROM_BOARD_SIZE}
                fill="rgba(250,250,255,0.06)" stroke="#facc15" strokeWidth={0.7} strokeDasharray="2,1.5"
              />
            )}

            {/* Inner border lines */}
            <rect
              x={CARROM_BOARD_SIZE * 0.08} y={CARROM_BOARD_SIZE * 0.08}
              width={CARROM_BOARD_SIZE * 0.84} height={CARROM_BOARD_SIZE * 0.84}
              fill="none" stroke="#5c3a21" strokeWidth={0.75}
            />
            <rect
              x={CARROM_BOARD_SIZE * 0.08} y={CARROM_BOARD_SIZE * 0.08}
              width={CARROM_BOARD_SIZE * 0.84} height={CARROM_BOARD_SIZE * 0.84}
              fill="none" stroke="#a67c52" strokeWidth={0.25} opacity={0.6}
            />

            <CenterRosette />
            {Object.values(carrom.sides).map((side, i) => (
              <BaselineMarks key={i} side={side} />
            ))}

            {/* Diagonal pocket arrows */}
            {CORNERS.map((c, i) => {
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
              return (
                <g key={`arrow-${i}`} opacity={0.55}>
                  <path d={arrowPath} stroke="#6b4423" strokeWidth={0.55} fill="none" />
                  <circle
                    cx={c.x + dx * CARROM_POCKET_RADIUS * 3.2}
                    cy={c.y + dy * CARROM_POCKET_RADIUS * 3.2}
                    r={1.3} fill="none" stroke="#6b4423" strokeWidth={0.4}
                  />
                </g>
              );
            })}

            {CORNERS.map((c, i) => (
              <Pocket key={i} x={c.x} y={c.y} />
            ))}

            {/* Pieces */}
            {visiblePieces.map((p) => {
              const pos = animPos[p.id] ?? p;
              return (
                <g key={p.id} transform={`translate(${pos.x} ${pos.y})`}>
                  <Piece id={p.id} />
                </g>
              );
            })}

            {/* Active striker highlight */}
            {canPlay && !replaying && (
              <circle
                cx={myStriker.x} cy={myStriker.y}
                r={CARROM_STRIKER_RADIUS + 1.5}
                fill="none" stroke="#facc15" strokeWidth={0.6} strokeDasharray="1.5,1.5"
              />
            )}

            {aim && (
              <AimMarker myStriker={myStriker} aim={aim} power={power} obstacles={aimObstacles} />
            )}
          </svg>

          {!canPlay && carrom.phase !== 'done' && (
            <div className="carrom-dim-overlay" aria-hidden="true" />
          )}
        </div>
      </div>

      {/* Power bar */}
      <div className="carrom-power-track" aria-label={`Power: ${Math.round(power * 100)}%`}>
        <div
          className="carrom-power-fill"
          style={{ width: `${Math.round(power * 100)}%`, backgroundColor: powerColor(power) }}
        />
      </div>

      {carrom.lastEvent && (
        <p className="carrom-event">{carrom.lastEvent}</p>
      )}

      {/* Powder button */}
      {!isSpectating && onPowder && (
        <div className="carrom-powder-row">
          <button
            type="button"
            className={`carrom-powder-btn${placingPowder ? ' active' : ''}${!canPowder ? ' disabled' : ''}`}
            onClick={() => { if (canPowder) setPlacingPowder((v) => !v); }}
            disabled={!canPowder}
            aria-label={placingPowder ? 'Cancel powder placement' : `Place powder, ${powderLeft} left`}
          >
            {placingPowder
              ? 'Cancel · tap board to dust'
              : `Powder · ${powderLeft} left${powderSpots.length > 0 ? ` · ${powderSpots.length} on board` : ''}`}
          </button>
        </div>
      )}

      {/* Result overlay */}
      {carrom.phase === 'done' && (
        <div className="carrom-result-overlay">
          <div className="carrom-result-card">
            <span className="carrom-result-trophy">🏆</span>
            <strong>
              {carrom.winnerId === meId ? 'You won' : carrom.winnerId ? 'You lost' : "It's a tie"}
            </strong>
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
