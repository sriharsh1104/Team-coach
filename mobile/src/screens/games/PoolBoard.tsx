import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  GestureResponderEvent,
  GestureResponderHandlers,
  LayoutChangeEvent,
  Text,
  View,
} from 'react-native';
import Svg, {
  Circle,
  Defs,
  Line,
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
  POOL_TABLE_HEIGHT,
  POOL_TABLE_WIDTH,
  poolBallGroup,
  RoomView,
} from '../../api/games';
import { PieceAnim, playPhysicsFrames } from '../../games/playPhysicsFrames';
import { ThemeColors } from '../../theme';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { emitToast } from '../../ui/toastBus';
import { haptic } from '../../ui/haptics';

type Props = {
  room: RoomView;
  meId: string;
  busy: boolean;
  onShoot: (angle: number, power: number, cueBallPos?: { x: number; y: number }) => void;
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
        cx={Animated.add(anim.x, r * 0.22)}
        cy={Animated.add(anim.y, r * 0.22)}
        r={r * 0.96}
        fill="rgba(0,0,0,0.28)"
      />
      <AnimatedCircle cx={anim.x} cy={anim.y} r={r} fill={baseFill} stroke="rgba(0,0,0,0.35)" strokeWidth={0.2} />
      {group === 'stripes' && hex ? (
        <AnimatedLine
          x1={Animated.subtract(anim.x, r)}
          x2={Animated.add(anim.x, r)}
          y1={anim.y}
          y2={anim.y}
          stroke={hex}
          strokeWidth={r * 1.15}
          strokeLinecap="round"
        />
      ) : null}
      {!isCue ? (
        <>
          <AnimatedCircle
            cx={anim.x}
            cy={anim.y}
            r={r * 0.52}
            fill="#f8fafc"
            stroke="rgba(0,0,0,0.15)"
            strokeWidth={0.12}
          />
          <AnimatedText
            x={anim.x}
            y={Animated.add(anim.y, r * 0.32)}
            fontSize={r * 1.05}
            fontWeight="bold"
            fill="#1f2937"
            textAnchor="middle"
          >
            {id}
          </AnimatedText>
        </>
      ) : null}
    </>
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
  const length = 34;
  const tipWidth = 0.35;
  const buttWidth = 1.2;

  const tip = { x: cue.x + ux * gap, y: cue.y + uy * gap };
  const butt = { x: tip.x + ux * length, y: tip.y + uy * length };

  const points = [
    { x: tip.x + px * tipWidth, y: tip.y + py * tipWidth },
    { x: tip.x - px * tipWidth, y: tip.y - py * tipWidth },
    { x: butt.x - px * buttWidth, y: butt.y - py * buttWidth },
    { x: butt.x + px * buttWidth, y: butt.y + py * buttWidth },
  ]
    .map((p) => `${p.x},${p.y}`)
    .join(' ');

  return (
    <>
      <Polygon points={points} fill="url(#cueWoodFill)" stroke="rgba(0,0,0,0.45)" strokeWidth={0.15} />
      <Circle cx={tip.x} cy={tip.y} r={tipWidth * 1.3} fill="#60a5fa" stroke="rgba(0,0,0,0.3)" strokeWidth={0.1} />
    </>
  );
}

/**
 * Shot trajectory line + arrowhead (colour-coded by power) and a power %
 * label — shows exactly which way the cue ball will fly and how hard,
 * instead of a faint dashed hint.
 */
function AimMarker({
  cue,
  aim,
  power,
}: {
  cue: { x: number; y: number };
  aim: { x: number; y: number };
  power: number;
}) {
  const color = powerColor(power);
  const trajEnd = { x: cue.x - (aim.x - cue.x) * 1.6, y: cue.y - (aim.y - cue.y) * 1.6 };
  const tdx = trajEnd.x - cue.x;
  const tdy = trajEnd.y - cue.y;
  const tlen = Math.hypot(tdx, tdy) || 1;
  const tux = tdx / tlen;
  const tuy = tdy / tlen;
  const tpx = -tuy;
  const tpy = tux;
  const arrowLen = 3;
  const arrowWidth = 1.5;
  const apex = { x: trajEnd.x + tux * arrowLen, y: trajEnd.y + tuy * arrowLen };
  const baseL = { x: trajEnd.x + tpx * arrowWidth, y: trajEnd.y + tpy * arrowWidth };
  const baseR = { x: trajEnd.x - tpx * arrowWidth, y: trajEnd.y - tpy * arrowWidth };

  return (
    <>
      <Line x1={cue.x} y1={cue.y} x2={trajEnd.x} y2={trajEnd.y} stroke={color} strokeWidth={0.8} />
      <Polygon points={`${apex.x},${apex.y} ${baseL.x},${baseL.y} ${baseR.x},${baseR.y}`} fill={color} />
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
export function PoolBoard({ room, meId, busy, onShoot }: Props) {
  const styles = useThemedStyles(boardStyles);
  const pool = room.pool as PoolPublicState;
  const [tableWidth, setTableWidth] = useState(300);
  const tableHeight = tableWidth / 2;
  const [cuePlacement, setCuePlacement] = useState<{ x: number; y: number } | null>(null);
  const [aim, setAim] = useState<{ x: number; y: number } | null>(null);
  const [replaying, setReplaying] = useState(false);

  const myTurn = pool.phase !== 'done' && pool.playerIds[pool.turnIndex] === meId;
  const canPlay = myTurn && !busy;

  const latest = useRef({ canPlay, pool, onShoot, cuePlacement });
  latest.current = { canPlay, pool, onShoot, cuePlacement };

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
    setReplaying(true);
    const cancel = playPhysicsFrames(
      pool.lastShot.frames,
      ballAnims.current,
      GAME_PHYSICS_FRAME_MS,
      () => {
        pool.balls.forEach((b) => animFor(b.id, b.x, b.y).x.setValue(b.x));
        pool.balls.forEach((b) => animFor(b.id, b.x, b.y).y.setValue(b.y));
        setReplaying(false);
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
    onStartShouldSetResponder: () => latest.current.canPlay,
    onResponderTerminationRequest: () => false,
    onResponderGrant: (e: GestureResponderEvent) => {
      dragged.current = false;
      dragStart.current = toTableUnits(e.nativeEvent.locationX, e.nativeEvent.locationY);
      setAim(null);
    },
    onResponderMove: (e: GestureResponderEvent) => {
      const p = toTableUnits(e.nativeEvent.locationX, e.nativeEvent.locationY);
      const start = dragStart.current;
      if (start && !dragged.current && Math.hypot(p.x - start.x, p.y - start.y) > TAP_THRESHOLD) {
        dragged.current = true;
      }
      if (dragged.current) setAim(p);
    },
    onResponderRelease: (e: GestureResponderEvent) => {
      const p = toTableUnits(e.nativeEvent.locationX, e.nativeEvent.locationY);
      const { pool: ps, onShoot: shoot } = latest.current;
      setAim(null);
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
      shoot(Math.atan2(-dy, -dx), power, ps.ballInHand ? cue : undefined);
    },
    onResponderTerminate: () => setAim(null),
  };

  const onLayout = (e: LayoutChangeEvent) => setTableWidth(e.nativeEvent.layout.width);

  const nameOf = (id: string) =>
    room.players?.find((p) => p.userId === id)?.name?.trim() ||
    (id === meId ? 'You' : 'Player');

  const myGroup = pool.groups[meId];
  const groupLabel =
    myGroup === 'solids' ? 'You: Solids' : myGroup === 'stripes' ? 'You: Stripes' : 'Table open';

  const winnerName = pool.winnerId ? nameOf(pool.winnerId) : null;
  const banner =
    pool.phase === 'done'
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

  return (
    <View style={styles.root}>
      <View style={[styles.banner, canPlay && styles.bannerLive]}>
        {canPlay ? <View style={styles.bannerDot} /> : null}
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
          if (canPlay) return;
          haptic('warning');
          emitToast(myTurn ? 'Hold on — your last move is still sending' : 'Wait for your turn');
        }}
        {...(canPlay ? tableHandlers : {})}
      >
        <Svg
          width={tableWidth}
          height={tableHeight}
          viewBox={`${-RAIL_X} ${-RAIL_Y} ${POOL_TABLE_WIDTH + 2 * RAIL_X} ${POOL_TABLE_HEIGHT + 2 * RAIL_Y}`}
        >
          <Defs>
            <RadialGradient id="poolFeltFill" cx="50%" cy="42%" r="75%">
              <Stop offset="0%" stopColor="#1f9d58" />
              <Stop offset="65%" stopColor="#15803d" />
              <Stop offset="100%" stopColor="#0d5c2b" />
            </RadialGradient>
            <RadialGradient id="poolWoodFill" cx="50%" cy="25%" r="85%">
              <Stop offset="0%" stopColor="#8a5a2f" />
              <Stop offset="55%" stopColor="#5c3a21" />
              <Stop offset="100%" stopColor="#2e1c10" />
            </RadialGradient>
            <RadialGradient id="pocketFill" cx="45%" cy="40%" r="70%">
              <Stop offset="0%" stopColor="#1a1a1a" />
              <Stop offset="70%" stopColor="#060606" />
              <Stop offset="100%" stopColor="#000000" />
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
              <Stop offset="0%" stopColor="#c89b6a" />
              <Stop offset="55%" stopColor="#8b5a2b" />
              <Stop offset="100%" stopColor="#5a3715" />
            </RadialGradient>
            {uniqueBallHexes.map((hex) => (
              <RadialGradient key={hex} id={ballGradId(hex)} cx="35%" cy="30%" r="75%">
                <Stop offset="0%" stopColor={lighten(hex, 0.65)} />
                <Stop offset="55%" stopColor={hex} />
                <Stop offset="100%" stopColor={darken(hex, 0.35)} />
              </RadialGradient>
            ))}
          </Defs>

          <Rect
            x={-RAIL_X}
            y={-RAIL_Y}
            width={POOL_TABLE_WIDTH + 2 * RAIL_X}
            height={POOL_TABLE_HEIGHT + 2 * RAIL_Y}
            rx={5}
            fill="url(#poolWoodFill)"
          />
          <Rect x={0} y={0} width={POOL_TABLE_WIDTH} height={POOL_TABLE_HEIGHT} rx={3} fill="url(#poolFeltFill)" />

          {/* Rail diamonds — classic pool-table sighting marks, purely decorative. */}
          {[0.17, 0.33, 0.67, 0.83].map((f, i) => (
            <React.Fragment key={`railx-${i}`}>
              <Rect
                x={POOL_TABLE_WIDTH * f - 0.6}
                y={-RAIL_Y / 2 - 0.6}
                width={1.2}
                height={1.2}
                fill="#e7d9b8"
                opacity={0.55}
                transform={`rotate(45 ${POOL_TABLE_WIDTH * f} ${-RAIL_Y / 2})`}
              />
              <Rect
                x={POOL_TABLE_WIDTH * f - 0.6}
                y={POOL_TABLE_HEIGHT + RAIL_Y / 2 - 0.6}
                width={1.2}
                height={1.2}
                fill="#e7d9b8"
                opacity={0.55}
                transform={`rotate(45 ${POOL_TABLE_WIDTH * f} ${POOL_TABLE_HEIGHT + RAIL_Y / 2})`}
              />
            </React.Fragment>
          ))}
          {[0.25, 0.75].map((f, i) => (
            <React.Fragment key={`raily-${i}`}>
              <Rect
                x={-RAIL_X / 2 - 0.6}
                y={POOL_TABLE_HEIGHT * f - 0.6}
                width={1.2}
                height={1.2}
                fill="#e7d9b8"
                opacity={0.55}
                transform={`rotate(45 ${-RAIL_X / 2} ${POOL_TABLE_HEIGHT * f})`}
              />
              <Rect
                x={POOL_TABLE_WIDTH + RAIL_X / 2 - 0.6}
                y={POOL_TABLE_HEIGHT * f - 0.6}
                width={1.2}
                height={1.2}
                fill="#e7d9b8"
                opacity={0.55}
                transform={`rotate(45 ${POOL_TABLE_WIDTH + RAIL_X / 2} ${POOL_TABLE_HEIGHT * f})`}
              />
            </React.Fragment>
          ))}

          {POOL_POCKETS.map((p, i) => (
            <Circle
              key={i}
              cx={p.x}
              cy={p.y}
              r={POOL_POCKET_RADIUS}
              fill="url(#pocketFill)"
              stroke="rgba(255,255,255,0.12)"
              strokeWidth={0.4}
            />
          ))}
          {visibleBalls.map((b) => (
            <Ball key={b.id} id={b.id} anim={animFor(b.id, b.x, b.y)} />
          ))}
          {aim && canPlay && !replaying ? <CueStick cue={cue} aim={aim} power={power} /> : null}
          {aim ? <AimMarker cue={cue} aim={aim} power={power} /> : null}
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
    </View>
  );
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
      borderRadius: 8,
      overflow: 'hidden' as const,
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
  };
}
