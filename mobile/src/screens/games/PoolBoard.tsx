import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  GestureResponderEvent,
  GestureResponderHandlers,
  LayoutChangeEvent,
  Pressable,
  Text,
  View,
} from 'react-native';
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  Polygon,
  RadialGradient,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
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
import { PieceAnim, playPhysicsFrames } from '../../games/playPhysicsFrames';
import { ThemeColors } from '../../theme';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { emitToast } from '../../ui/toastBus';
import { haptic } from '../../ui/haptics';
import { PowderFallBurst, PowderSpots } from './PowderDust';

type Props = {
  room: RoomView;
  meId: string;
  busy: boolean;
  onShoot: (angle: number, power: number, cueBallPos?: { x: number; y: number }) => void;
  onPowder?: (x: number, y: number) => void;
  /** Lets the parent ScrollView disable scrolling for the drag's duration —
   * see the same prop on CarromBoard for why. */
  onDragActiveChange?: (active: boolean) => void;
};

/** Table units you pull back for full power — past this, power just caps at 1. */
const MAX_DRAG_UNITS = 45;
const MIN_POWER = 0.08;
/** Movement under this (table units) is a tap — used only to place the cue ball. */
const TAP_THRESHOLD = 3;
/** Room around the felt, inside the Svg, so a corner pocket draws as a full
 * circle instead of the quarter that's left once the canvas clips it right
 * at the true corner. Kept at the table's own 2:1 ratio either way. */
const RAIL_X = 14;
const RAIL_Y = 7;
const CUSHION = 2.2;

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedLine = Animated.createAnimatedComponent(Line);
const AnimatedText = Animated.createAnimatedComponent(SvgText);

function clamp255(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

/** Lightens a #rrggbb hex toward white by `amt` (0–1) — used for the gloss stop of a ball's gradient. */
function lighten(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp255(((n >> 16) & 255) + (255 - ((n >> 16) & 255)) * amt);
  const g = clamp255(((n >> 8) & 255) + (255 - ((n >> 8) & 255)) * amt);
  const b = clamp255((n & 255) + (255 - (n & 255)) * amt);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

/** Darkens a #rrggbb hex by `amt` (0–1) — the rim stop of a ball's gradient. */
function darken(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp255(((n >> 16) & 255) * (1 - amt));
  const g = clamp255(((n >> 8) & 255) * (1 - amt));
  const b = clamp255((n & 255) * (1 - amt));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

/** Strips the '#' so a hex can live inside an SVG id. */
function ballGradId(hex: string): string {
  return `ball-${hex.replace('#', '')}`;
}

function Ball({ id, anim }: { id: number; anim: PieceAnim }) {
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
      <AnimatedCircle
        cx={Animated.add(anim.x, r * 0.28)}
        cy={Animated.add(anim.y, r * 0.32)}
        r={r * 0.98}
        fill="rgba(0,0,0,0.35)"
      />
      <AnimatedCircle cx={anim.x} cy={anim.y} r={r} fill={baseFill} stroke="rgba(0,0,0,0.4)" strokeWidth={0.22} />
      {group === 'stripes' && hex ? (
        <>
          <AnimatedLine
            x1={Animated.subtract(anim.x, r * 0.92)}
            x2={Animated.add(anim.x, r * 0.92)}
            y1={anim.y}
            y2={anim.y}
            stroke={hex}
            strokeWidth={r * 1.05}
            strokeLinecap="butt"
          />
          <AnimatedLine
            x1={Animated.subtract(anim.x, r * 0.88)}
            x2={Animated.add(anim.x, r * 0.88)}
            y1={Animated.subtract(anim.y, r * 0.48)}
            y2={Animated.subtract(anim.y, r * 0.48)}
            stroke="rgba(255,255,255,0.35)"
            strokeWidth={0.2}
          />
          <AnimatedLine
            x1={Animated.subtract(anim.x, r * 0.88)}
            x2={Animated.add(anim.x, r * 0.88)}
            y1={Animated.add(anim.y, r * 0.48)}
            y2={Animated.add(anim.y, r * 0.48)}
            stroke="rgba(0,0,0,0.25)"
            strokeWidth={0.2}
          />
        </>
      ) : null}
      {/* Specular highlight — sells the ball as glossy resin. */}
      <AnimatedCircle
        cx={Animated.subtract(anim.x, r * 0.32)}
        cy={Animated.subtract(anim.y, r * 0.38)}
        r={r * 0.28}
        fill="rgba(255,255,255,0.45)"
      />
      {!isCue ? (
        <>
          <AnimatedCircle
            cx={anim.x}
            cy={anim.y}
            r={r * 0.5}
            fill="#f8fafc"
            stroke="rgba(0,0,0,0.2)"
            strokeWidth={0.14}
          />
          <AnimatedText
            x={anim.x}
            y={Animated.add(anim.y, r * 0.3)}
            fontSize={r * 1.0}
            fontWeight="bold"
            fill="#1f2937"
            textAnchor="middle"
          >
            {id}
          </AnimatedText>
        </>
      ) : (
        <AnimatedCircle
          cx={Animated.add(anim.x, r * 0.15)}
          cy={Animated.add(anim.y, r * 0.1)}
          r={r * 0.18}
          fill="rgba(96,165,250,0.35)"
        />
      )}
    </>
  );
}

function Pocket({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <G>
      {/* Leather rim */}
      <Circle cx={x} cy={y} r={r + 1.1} fill="#1a120c" stroke="#3f2a1a" strokeWidth={0.45} />
      <Circle cx={x} cy={y} r={r} fill="url(#pocketFill)" />
      {/* Net mesh — concentric rings + spokes */}
      {[0.35, 0.55, 0.75].map((f) => (
        <Circle
          key={f}
          cx={x}
          cy={y}
          r={r * f}
          fill="none"
          stroke="rgba(120,90,60,0.35)"
          strokeWidth={0.25}
        />
      ))}
      {[0, 45, 90, 135].map((deg) => {
        const rad = (deg * Math.PI) / 180;
        return (
          <Line
            key={deg}
            x1={x + Math.cos(rad) * r * 0.2}
            y1={y + Math.sin(rad) * r * 0.2}
            x2={x + Math.cos(rad) * r * 0.85}
            y2={y + Math.sin(rad) * r * 0.85}
            stroke="rgba(120,90,60,0.3)"
            strokeWidth={0.22}
          />
        );
      })}
    </G>
  );
}

/**
 * Wooden cue stick, drawn only while actively pulling back — tip hovers just
 * behind the cue ball and the gap widens with power, same visual language
 * as a real cue; the shaft tapers (thin tip, thick butt) via a 4-point
 * polygon rather than a constant-width line.
 */
function CueStick({ cue, aim, power }: { cue: { x: number; y: number }; aim: { x: number; y: number }; power: number }) {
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

  const points = [
    { x: tip.x + px * tipWidth, y: tip.y + py * tipWidth },
    { x: tip.x - px * tipWidth, y: tip.y - py * tipWidth },
    { x: butt.x - px * buttWidth, y: butt.y - py * buttWidth },
    { x: butt.x + px * buttWidth, y: butt.y + py * buttWidth },
  ]
    .map((p) => `${p.x},${p.y}`)
    .join(' ');

  const wrapPts = [
    { x: wrapStart.x + px * 0.85, y: wrapStart.y + py * 0.85 },
    { x: wrapStart.x - px * 0.85, y: wrapStart.y - py * 0.85 },
    { x: butt.x - px * buttWidth, y: butt.y - py * buttWidth },
    { x: butt.x + px * buttWidth, y: butt.y + py * buttWidth },
  ]
    .map((p) => `${p.x},${p.y}`)
    .join(' ');

  return (
    <>
      <Polygon points={points} fill="url(#cueWoodFill)" stroke="rgba(0,0,0,0.45)" strokeWidth={0.15} />
      <Polygon points={wrapPts} fill="#2a2118" opacity={0.85} />
      <Circle cx={tip.x} cy={tip.y} r={tipWidth * 1.5} fill="#93c5fd" stroke="rgba(0,0,0,0.35)" strokeWidth={0.12} />
      <Circle cx={tip.x} cy={tip.y} r={tipWidth * 0.7} fill="#e0f2fe" />
    </>
  );
}

/**
 * Shot trajectory with ghost-ball / bank preview — colour-coded by power.
 */
function AimMarker({
  cue,
  aim,
  power,
  obstacles,
}: {
  cue: { x: number; y: number };
  aim: { x: number; y: number };
  power: number;
  obstacles: { x: number; y: number; r: number }[];
}) {
  const color = powerColor(power);
  const pull = unitVec(aim.x - cue.x, aim.y - cue.y);
  // Shot flies opposite the pull-back.
  const dir = { x: -pull.x, y: -pull.y };
  const ghost = findGhostBall(cue, dir, obstacles, POOL_BALL_RADIUS);
  const path = ghost
    ? [cue, ghost.ghost]
    : aimWithBank(
        cue,
        dir,
        POOL_TABLE_WIDTH,
        POOL_TABLE_HEIGHT,
        POOL_BALL_RADIUS + 0.4,
        70,
      );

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
        <Line
          key={i}
          x1={p.x}
          y1={p.y}
          x2={path[i + 1].x}
          y2={path[i + 1].y}
          stroke={color}
          strokeWidth={0.75}
          strokeDasharray={i === 0 ? undefined : '1.4,1.1'}
          opacity={i === 0 ? 1 : 0.75}
        />
      ))}
      <Polygon points={`${apex.x},${apex.y} ${baseL.x},${baseL.y} ${baseR.x},${baseR.y}`} fill={color} />
      {ghost ? (
        <>
          <Circle
            cx={ghost.ghost.x}
            cy={ghost.ghost.y}
            r={POOL_BALL_RADIUS}
            fill="none"
            stroke={color}
            strokeWidth={0.55}
            strokeDasharray="1.2,1"
            opacity={0.9}
          />
          <Line
            x1={ghost.ghost.x}
            y1={ghost.ghost.y}
            x2={ghost.target.x}
            y2={ghost.target.y}
            stroke={color}
            strokeWidth={0.45}
            strokeDasharray="1,1.2"
            opacity={0.7}
          />
        </>
      ) : null}
      <SvgText x={aim.x} y={aim.y - 4} fontSize={4.5} fontWeight="bold" fill={color} textAnchor="middle">
        {Math.round(power * 100)}%
      </SvgText>
    </>
  );
}

/**
 * 8-Ball Pool — one shot is one action.
 *
 * Pull back from the cue ball (like a slingshot) and release to shoot; the
 * whole result — every bounce, every ball that drops — comes back from the
 * server already decided, and this screen just plays it back. When it's
 * ball in hand, a tap spots the cue ball before the next pull-back aims it.
 */
export function PoolBoard({ room, meId, busy, onShoot, onPowder, onDragActiveChange }: Props) {
  const styles = useThemedStyles(boardStyles);
  const pool = room.pool as PoolPublicState;
  const powderLeft = pool.powderLeft?.[meId] ?? 0;
  const powderSpots = pool.powderSpots ?? [];
  const canPowder =
    !!onPowder && !busy && pool.phase !== 'done' && powderLeft > 0 && pool.playerIds.includes(meId);
  const [tableWidth, setTableWidth] = useState(300);
  const tableHeight = tableWidth / 2;
  const [cuePlacement, setCuePlacement] = useState<{ x: number; y: number } | null>(null);
  const [aim, setAim] = useState<{ x: number; y: number } | null>(null);
  const [replaying, setReplaying] = useState(false);
  const [placingPowder, setPlacingPowder] = useState(false);
  const [fallingPowder, setFallingPowder] = useState<{ x: number; y: number; key: number } | null>(
    null,
  );
  const prevPowderCount = useRef(powderSpots.length);

  useEffect(() => {
    if (powderSpots.length > prevPowderCount.current) {
      const last = powderSpots[powderSpots.length - 1];
      setFallingPowder({ x: last.x, y: last.y, key: pool.version });
      haptic('light');
    }
    prevPowderCount.current = powderSpots.length;
  }, [powderSpots, pool.version]);

  useEffect(() => {
    if (!canPowder) setPlacingPowder(false);
  }, [canPowder]);

  const myTurn = pool.phase !== 'done' && pool.playerIds[pool.turnIndex] === meId;
  const canPlay = myTurn && !busy;

  const latest = useRef({ canPlay, pool, onShoot, onPowder, cuePlacement, placingPowder, onDragActiveChange });
  latest.current = { canPlay, pool, onShoot, onPowder, cuePlacement, placingPowder, onDragActiveChange };

  useEffect(() => {
    if (!pool.ballInHand) setCuePlacement(null);
  }, [pool.ballInHand, pool.turnIndex]);

  // One Animated.Value pair per ball, lazily created and reused for its
  // whole lifetime — the replay below writes straight into these, so a
  // shot's motion never has to wait on a React re-render to stay smooth.
  const ballAnims = useRef<Record<number, PieceAnim>>({});
  function animFor(id: number, x: number, y: number): PieceAnim {
    if (!ballAnims.current[id]) {
      ballAnims.current[id] = { x: new Animated.Value(x), y: new Animated.Value(y) };
    }
    return ballAnims.current[id];
  }
  pool.balls.forEach((b) => animFor(b.id, b.x, b.y));

  // Replay the last shot in real time whenever a new one lands, then settle
  // on the authoritative resting state.
  const lastVersion = useRef(pool.version);
  useEffect(() => {
    if (!pool.lastShot || pool.version === lastVersion.current) return;
    lastVersion.current = pool.version;
    haptic('medium');
    setReplaying(true);
    const cancel = playPhysicsFrames(
      pool.lastShot.frames,
      ballAnims.current,
      GAME_PHYSICS_FRAME_MS,
      () => {
        pool.balls.forEach((b) => animFor(b.id, b.x, b.y).x.setValue(b.x));
        pool.balls.forEach((b) => animFor(b.id, b.x, b.y).y.setValue(b.y));
        setReplaying(false);
        if (pool.balls.some((b) => b.potted && b.id !== 0)) haptic('success');
      },
    );
    return cancel;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fires once per shot, not per ball move
  }, [pool.version, pool.lastShot]);

  const visibleBalls = pool.balls.filter((b) => replaying || !b.potted);

  function effectiveCue(): { x: number; y: number } {
    const { pool: p, cuePlacement: cp } = latest.current;
    return p.ballInHand && cp ? cp : p.balls[0];
  }

  function toTableUnits(locationX: number, locationY: number) {
    const w = tableWidth || 1;
    const h = tableHeight || 1;
    // The Svg's viewBox is inset by RAIL_X/RAIL_Y on every side (so a corner
    // pocket draws as a full circle), so a touch's fraction of the view has
    // to be scaled against the padded size and shifted back by -RAIL —
    // mapping straight to 0..POOL_TABLE_WIDTH/HEIGHT left every touch
    // off-scale and off-origin from where the table itself was actually drawn.
    const paddedW = POOL_TABLE_WIDTH + 2 * RAIL_X;
    const paddedH = POOL_TABLE_HEIGHT + 2 * RAIL_Y;
    return {
      x: (locationX / w) * paddedW - RAIL_X,
      y: (locationY / h) * paddedH - RAIL_Y,
    };
  }

  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);

  const tableHandlers: GestureResponderHandlers = {
    onStartShouldSetResponder: () =>
      latest.current.canPlay || latest.current.placingPowder,
    onResponderTerminationRequest: () => false,
    onResponderGrant: (e: GestureResponderEvent) => {
      dragged.current = false;
      dragStart.current = toTableUnits(e.nativeEvent.locationX, e.nativeEvent.locationY);
      setAim(null);
    },
    onResponderMove: (e: GestureResponderEvent) => {
      if (latest.current.placingPowder) return;
      const p = toTableUnits(e.nativeEvent.locationX, e.nativeEvent.locationY);
      const start = dragStart.current;
      if (start && !dragged.current && Math.hypot(p.x - start.x, p.y - start.y) > TAP_THRESHOLD) {
        dragged.current = true;
        latest.current.onDragActiveChange?.(true);
      }
      if (dragged.current) setAim(p);
    },
    onResponderRelease: (e: GestureResponderEvent) => {
      const p = toTableUnits(e.nativeEvent.locationX, e.nativeEvent.locationY);
      const { pool: ps, onShoot: shoot, onPowder: dust, placingPowder: placing } =
        latest.current;
      setAim(null);
      latest.current.onDragActiveChange?.(false);
      if (placing) {
        const x = Math.min(
          POOL_TABLE_WIDTH - POOL_BALL_RADIUS,
          Math.max(POOL_BALL_RADIUS, p.x),
        );
        const y = Math.min(
          POOL_TABLE_HEIGHT - POOL_BALL_RADIUS,
          Math.max(POOL_BALL_RADIUS, p.y),
        );
        setPlacingPowder(false);
        dust?.(x, y);
        return;
      }
      if (!latest.current.canPlay) return;
      if (!dragged.current) {
        if (ps.ballInHand) {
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
      haptic('light');
      shoot(Math.atan2(-dy, -dx), power, ps.ballInHand ? cue : undefined);
    },
    onResponderTerminate: () => {
      setAim(null);
      latest.current.onDragActiveChange?.(false);
    },
  };

  const onLayout = (e: LayoutChangeEvent) => setTableWidth(e.nativeEvent.layout.width);

  const nameOf = (id: string) =>
    room.players?.find((p) => p.userId === id)?.name?.trim() ||
    (id === meId ? 'You' : 'Player');

  const myGroup = pool.groups[meId];
  const groupLabel =
    myGroup === 'solids' ? 'You: Solids' : myGroup === 'stripes' ? 'You: Stripes' : 'Table open';

  const winnerName = pool.winnerId ? nameOf(pool.winnerId) : null;
  const banner = placingPowder
    ? 'Tap the table where you want powder'
    : pool.phase === 'done'
      ? pool.winnerId === meId
        ? '🏆 You win!'
        : `${winnerName} wins`
      : myTurn
        ? pool.ballInHand
          ? 'Ball in hand — tap to spot it, then pull back to shoot'
          : 'Your shot — pull back and release'
        : `${nameOf(pool.playerIds[pool.turnIndex])}'s shot`;

  const cue = effectiveCue();
  const power = aim ? Math.min(1, Math.hypot(aim.x - cue.x, aim.y - cue.y) / MAX_DRAG_UNITS) : 0;

  // Every distinct solid colour needs its own radial gradient (defined once,
  // reused by 1–7 and their 9–15 stripe twins alike).
  const uniqueBallHexes = useMemo(() => [...new Set(Object.values(POOL_BALL_HEX))], []);

  const aimObstacles = useMemo(
    () =>
      visibleBalls
        .filter((b) => b.id !== 0)
        .map((b) => ({ x: b.x, y: b.y, r: POOL_BALL_RADIUS })),
    [visibleBalls],
  );

  return (
    <View style={styles.root}>
      <View style={[styles.banner, (canPlay || placingPowder) && styles.bannerLive]}>
        {canPlay || placingPowder ? <View style={styles.bannerDot} /> : null}
        <Text style={styles.bannerText}>{banner}</Text>
      </View>

      <View style={styles.groups}>
        <Text style={styles.groupText}>{groupLabel}</Text>
        {pool.lastEvent ? (
          <Text style={styles.event} numberOfLines={1}>
            {pool.lastEvent}
          </Text>
        ) : null}
      </View>

      <View
        style={styles.tableWrap}
        onLayout={onLayout}
        accessibilityLabel="Pool table"
        // A blocked drag used to do nothing at all — onStartShouldSetResponder
        // just returns false and the Responder system never calls back here.
        // onTouchStart fires regardless, so a touch while it's not your turn
        // gets a clear nudge instead of silently going nowhere.
        onTouchStart={() => {
          if (canPlay || placingPowder) return;
          haptic('warning');
          emitToast(myTurn ? 'Hold on — your last move is still sending' : 'Wait for your turn');
        }}
        {...(canPlay || placingPowder ? tableHandlers : {})}
      >
        <Svg
          width={tableWidth}
          height={tableHeight}
          viewBox={`${-RAIL_X} ${-RAIL_Y} ${POOL_TABLE_WIDTH + 2 * RAIL_X} ${POOL_TABLE_HEIGHT + 2 * RAIL_Y}`}
        >
          <Defs>
            <RadialGradient id="poolFeltFill" cx="48%" cy="38%" r="78%">
              <Stop offset="0%" stopColor="#2bb86a" />
              <Stop offset="45%" stopColor="#178a45" />
              <Stop offset="100%" stopColor="#0a4d28" />
            </RadialGradient>
            <LinearGradient id="poolWoodFill" x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0%" stopColor="#9a6436" />
              <Stop offset="35%" stopColor="#6b3f22" />
              <Stop offset="70%" stopColor="#4a2a16" />
              <Stop offset="100%" stopColor="#2a170c" />
            </LinearGradient>
            <LinearGradient id="cushionFill" x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor="#0f6b38" />
              <Stop offset="50%" stopColor="#0a4f2a" />
              <Stop offset="100%" stopColor="#083d20" />
            </LinearGradient>
            <RadialGradient id="pocketFill" cx="45%" cy="40%" r="70%">
              <Stop offset="0%" stopColor="#222" />
              <Stop offset="55%" stopColor="#0a0a0a" />
              <Stop offset="100%" stopColor="#000" />
            </RadialGradient>
            <RadialGradient id="cueBallFill" cx="35%" cy="30%" r="75%">
              <Stop offset="0%" stopColor="#fffef7" />
              <Stop offset="55%" stopColor="#fdf6e3" />
              <Stop offset="100%" stopColor="#d9cfb3" />
            </RadialGradient>
            <RadialGradient id="stripeBaseFill" cx="35%" cy="30%" r="75%">
              <Stop offset="0%" stopColor="#ffffff" />
              <Stop offset="60%" stopColor="#f1f5f9" />
              <Stop offset="100%" stopColor="#cbd5e1" />
            </RadialGradient>
            <RadialGradient id="cueWoodFill" cx="40%" cy="50%" r="60%" gradientUnits="objectBoundingBox">
              <Stop offset="0%" stopColor="#d4a574" />
              <Stop offset="55%" stopColor="#8b5a2b" />
              <Stop offset="100%" stopColor="#4a2e12" />
            </RadialGradient>
            {uniqueBallHexes.map((hex) => (
              <RadialGradient key={hex} id={ballGradId(hex)} cx="35%" cy="30%" r="75%">
                <Stop offset="0%" stopColor={lighten(hex, 0.65)} />
                <Stop offset="55%" stopColor={hex} />
                <Stop offset="100%" stopColor={darken(hex, 0.35)} />
              </RadialGradient>
            ))}
          </Defs>

          {/* Outer wood apron */}
          <Rect
            x={-RAIL_X}
            y={-RAIL_Y}
            width={POOL_TABLE_WIDTH + 2 * RAIL_X}
            height={POOL_TABLE_HEIGHT + 2 * RAIL_Y}
            rx={5}
            fill="url(#poolWoodFill)"
          />
          {/* Wood grain streaks */}
          {[-8, -3, 2, 8, 14, 22, 30, 38, 48, 58, 70, 82, 92].map((y, i) => (
            <Line
              key={`grain-${i}`}
              x1={-RAIL_X + 1}
              y1={y}
              x2={POOL_TABLE_WIDTH + RAIL_X - 1}
              y2={y + (i % 2 === 0 ? 1.2 : -0.8)}
              stroke="rgba(0,0,0,0.12)"
              strokeWidth={0.35}
            />
          ))}

          {/* Felt */}
          <Rect x={0} y={0} width={POOL_TABLE_WIDTH} height={POOL_TABLE_HEIGHT} rx={2.5} fill="url(#poolFeltFill)" />
          {/* Soft lighting wash */}
          <EllipseLight />
          <PowderSpots spots={powderSpots} radius={POOL_POWDER_RADIUS} />
          {fallingPowder ? (
            <PowderFallBurst
              key={fallingPowder.key}
              x={fallingPowder.x}
              y={fallingPowder.y}
              radius={POOL_POWDER_RADIUS}
              onDone={() => setFallingPowder(null)}
            />
          ) : null}
          {placingPowder ? (
            <Rect
              x={0}
              y={0}
              width={POOL_TABLE_WIDTH}
              height={POOL_TABLE_HEIGHT}
              fill="rgba(250,250,255,0.06)"
              stroke="#facc15"
              strokeWidth={0.7}
              strokeDasharray="2,1.5"
            />
          ) : null}

          {/* Cushion bevels */}
          <Rect x={0} y={0} width={POOL_TABLE_WIDTH} height={CUSHION} fill="url(#cushionFill)" opacity={0.9} />
          <Rect
            x={0}
            y={POOL_TABLE_HEIGHT - CUSHION}
            width={POOL_TABLE_WIDTH}
            height={CUSHION}
            fill="url(#cushionFill)"
            opacity={0.9}
          />
          <Rect x={0} y={0} width={CUSHION} height={POOL_TABLE_HEIGHT} fill="url(#cushionFill)" opacity={0.9} />
          <Rect
            x={POOL_TABLE_WIDTH - CUSHION}
            y={0}
            width={CUSHION}
            height={POOL_TABLE_HEIGHT}
            fill="url(#cushionFill)"
            opacity={0.9}
          />
          {/* Cushion highlight lip */}
          <Rect x={CUSHION} y={CUSHION} width={POOL_TABLE_WIDTH - 2 * CUSHION} height={0.35} fill="rgba(255,255,255,0.12)" />
          <Rect
            x={CUSHION}
            y={POOL_TABLE_HEIGHT - CUSHION - 0.35}
            width={POOL_TABLE_WIDTH - 2 * CUSHION}
            height={0.35}
            fill="rgba(0,0,0,0.2)"
          />

          {/* Kitchen / head string + spots */}
          <Line
            x1={POOL_TABLE_WIDTH * 0.25}
            y1={CUSHION + 0.5}
            x2={POOL_TABLE_WIDTH * 0.25}
            y2={POOL_TABLE_HEIGHT - CUSHION - 0.5}
            stroke="rgba(255,255,255,0.14)"
            strokeWidth={0.35}
            strokeDasharray="1.5,1.2"
          />
          <Circle cx={POOL_TABLE_WIDTH * 0.25} cy={POOL_TABLE_HEIGHT / 2} r={0.7} fill="rgba(255,255,255,0.35)" />
          <Circle cx={POOL_TABLE_WIDTH * 0.75} cy={POOL_TABLE_HEIGHT / 2} r={0.7} fill="rgba(255,255,255,0.28)" />

          {/* Rail diamonds — classic pool-table sighting marks. */}
          {[0.17, 0.33, 0.67, 0.83].map((f, i) => (
            <React.Fragment key={`railx-${i}`}>
              <Rect
                x={POOL_TABLE_WIDTH * f - 0.7}
                y={-RAIL_Y / 2 - 0.7}
                width={1.4}
                height={1.4}
                fill="#f0e2c4"
                opacity={0.7}
                transform={`rotate(45 ${POOL_TABLE_WIDTH * f} ${-RAIL_Y / 2})`}
              />
              <Rect
                x={POOL_TABLE_WIDTH * f - 0.7}
                y={POOL_TABLE_HEIGHT + RAIL_Y / 2 - 0.7}
                width={1.4}
                height={1.4}
                fill="#f0e2c4"
                opacity={0.7}
                transform={`rotate(45 ${POOL_TABLE_WIDTH * f} ${POOL_TABLE_HEIGHT + RAIL_Y / 2})`}
              />
            </React.Fragment>
          ))}
          {[0.25, 0.75].map((f, i) => (
            <React.Fragment key={`raily-${i}`}>
              <Rect
                x={-RAIL_X / 2 - 0.7}
                y={POOL_TABLE_HEIGHT * f - 0.7}
                width={1.4}
                height={1.4}
                fill="#f0e2c4"
                opacity={0.7}
                transform={`rotate(45 ${-RAIL_X / 2} ${POOL_TABLE_HEIGHT * f})`}
              />
              <Rect
                x={POOL_TABLE_WIDTH + RAIL_X / 2 - 0.7}
                y={POOL_TABLE_HEIGHT * f - 0.7}
                width={1.4}
                height={1.4}
                fill="#f0e2c4"
                opacity={0.7}
                transform={`rotate(45 ${POOL_TABLE_WIDTH + RAIL_X / 2} ${POOL_TABLE_HEIGHT * f})`}
              />
            </React.Fragment>
          ))}

          {POOL_POCKETS.map((p, i) => (
            <Pocket key={i} x={p.x} y={p.y} r={POOL_POCKET_RADIUS} />
          ))}
          {visibleBalls.map((b) => (
            <Ball key={b.id} id={b.id} anim={animFor(b.id, b.x, b.y)} />
          ))}
          {aim && canPlay && !replaying ? <CueStick cue={cue} aim={aim} power={power} /> : null}
          {aim ? <AimMarker cue={cue} aim={aim} power={power} obstacles={aimObstacles} /> : null}
          {pool.ballInHand && myTurn && !cuePlacement ? (
            <Circle
              cx={cue.x}
              cy={cue.y}
              r={POOL_BALL_RADIUS + 1.2}
              fill="none"
              stroke="#facc15"
              strokeWidth={0.6}
              strokeDasharray="1.5,1.5"
            />
          ) : null}
        </Svg>
        {!canPlay && pool.phase !== 'done' ? (
          <View style={styles.dimOverlay} pointerEvents="none" />
        ) : null}
      </View>

      <View style={styles.powerTrack}>
        <View
          style={[
            styles.powerFill,
            { width: `${Math.round(power * 100)}%`, backgroundColor: powerColor(power) },
          ]}
        />
      </View>

      <View style={styles.powderRow}>
        <Pressable
          onPress={() => {
            if (!canPowder) return;
            haptic('light');
            setPlacingPowder((v) => !v);
          }}
          disabled={!canPowder}
          style={[
            styles.powderBtn,
            placingPowder && styles.powderBtnActive,
            !canPowder && styles.powderBtnDisabled,
          ]}
          accessibilityRole="button"
          accessibilityLabel={
            placingPowder
              ? 'Cancel powder placement'
              : `Place powder, ${powderLeft} left`
          }
        >
          <Text style={styles.powderBtnText}>
            {placingPowder
              ? 'Cancel · tap table to dust'
              : `Powder · ${powderLeft} left`}
            {!placingPowder && powderSpots.length > 0
              ? ` · ${powderSpots.length} on table`
              : ''}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Soft overhead lamp wash on the felt — ellipse via stretched circle path. */
function EllipseLight() {
  const cx = POOL_TABLE_WIDTH / 2;
  const cy = POOL_TABLE_HEIGHT / 2;
  const rx = POOL_TABLE_WIDTH * 0.42;
  const ry = POOL_TABLE_HEIGHT * 0.38;
  const d = `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx - rx} ${cy}`;
  return <Path d={d} fill="rgba(255,255,255,0.06)" />;
}

/** Green → amber → red as the pull-back nears full power, like a real power meter. */
function powerColor(power: number): string {
  if (power < 0.5) return '#22c55e';
  if (power < 0.8) return '#eab308';
  return '#ef4444';
}

function boardStyles(c: ThemeColors) {
  return {
    root: { padding: 16, gap: 12 },

    banner: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      alignSelf: 'center' as const,
      gap: 8,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 999,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
    },
    bannerLive: {
      borderColor: 'rgba(34,197,94,0.55)',
      backgroundColor: 'rgba(34,197,94,0.12)',
    },
    bannerDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#22c55e' },
    bannerText: { color: c.text, fontSize: 13, fontWeight: '800' as const, textAlign: 'center' as const },

    groups: { alignItems: 'center' as const, gap: 2 },
    groupText: { color: c.textMuted, fontSize: 12, fontWeight: '800' as const },
    event: { color: c.textDim, fontSize: 11, textAlign: 'center' as const },

    tableWrap: {
      width: '100%' as const,
      aspectRatio: 2,
      borderRadius: 10,
      overflow: 'hidden' as const,
      borderWidth: 1,
      borderColor: 'rgba(0,0,0,0.35)',
    },
    dimOverlay: {
      position: 'absolute' as const,
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: 'rgba(0,0,0,0.3)',
    },

    powerTrack: {
      height: 8,
      borderRadius: 4,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      overflow: 'hidden' as const,
    },
    powerFill: { height: '100%' as const },

    powderRow: { alignItems: 'center' as const },
    powderBtn: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 999,
      backgroundColor: 'rgba(250,250,250,0.12)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.22)',
    },
    powderBtnActive: {
      borderColor: 'rgba(250,204,21,0.7)',
      backgroundColor: 'rgba(250,204,21,0.15)',
    },
    powderBtnDisabled: { opacity: 0.4 },
    powderBtnText: {
      color: c.text,
      fontSize: 12,
      fontWeight: '800' as const,
    },
  };
}
