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
  onStrike: (angle: number, power: number) => void;
  onPowder?: (x: number, y: number) => void;
  /** Lets the parent ScrollView disable scrolling for the drag's duration —
   * a pull-back toward the bottom baseline is often nearly vertical, the same
   * direction the ScrollView scrolls in, so it can otherwise steal the
   * gesture mid-drag even though the board already claimed the responder. */
  onDragActiveChange?: (active: boolean) => void;
};

const MAX_DRAG_UNITS = 55;
const MIN_POWER = 0.08;
const TAP_THRESHOLD = 3;
/** Room around the felt, inside the Svg, so a corner pocket draws as a full
 * circle instead of the quarter that's left once the canvas clips it right
 * at the true corner. */
const RAIL = 16;
const CORNERS = [
  { x: 0, y: 0 },
  { x: CARROM_BOARD_SIZE, y: 0 },
  { x: 0, y: CARROM_BOARD_SIZE },
  { x: CARROM_BOARD_SIZE, y: CARROM_BOARD_SIZE },
];

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** Green → amber → red as the pull-back nears full power, like a real power meter. */
function powerColor(power: number): string {
  if (power < 0.5) return '#22c55e';
  if (power < 0.8) return '#eab308';
  return '#ef4444';
}

function Piece({ id, anim }: { id: number; anim: PieceAnim }) {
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
    kind === 'queen'
      ? '#7f1d1d'
      : carromCoinHex(id) === '#f8fafc'
        ? 'rgba(0,0,0,0.4)'
        : '#000';
  return (
    <>
      <AnimatedCircle
        cx={Animated.add(anim.x, r * 0.28)}
        cy={Animated.add(anim.y, r * 0.32)}
        r={r * 0.98}
        fill="rgba(0,0,0,0.32)"
      />
      <AnimatedCircle cx={anim.x} cy={anim.y} r={r} fill={fill} stroke={stroke} strokeWidth={0.4} />
      {/* Carved rings — classic wooden coin look */}
      <AnimatedCircle
        cx={anim.x}
        cy={anim.y}
        r={r * 0.72}
        fill="none"
        stroke={kind === 'queen' ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.22)'}
        strokeWidth={0.35}
      />
      <AnimatedCircle
        cx={anim.x}
        cy={anim.y}
        r={r * 0.42}
        fill="none"
        stroke={kind === 'striker' ? 'rgba(120,60,10,0.45)' : 'rgba(0,0,0,0.2)'}
        strokeWidth={0.3}
      />
      {kind === 'striker' ? (
        <AnimatedCircle
          cx={anim.x}
          cy={anim.y}
          r={r * 0.18}
          fill="rgba(255,255,255,0.55)"
        />
      ) : null}
      {kind === 'queen' ? (
        <AnimatedCircle
          cx={anim.x}
          cy={anim.y}
          r={r * 0.22}
          fill="#fef3c7"
          stroke="#7f1d1d"
          strokeWidth={0.25}
        />
      ) : null}
      {/* Specular */}
      <AnimatedCircle
        cx={Animated.subtract(anim.x, r * 0.3)}
        cy={Animated.subtract(anim.y, r * 0.35)}
        r={r * 0.22}
        fill="rgba(255,255,255,0.4)"
      />
    </>
  );
}

/** Classic carrom baseline marking: a line with two open circles either side
 * of the spot the striker is placed on — purely decorative, like the real
 * board's printed "charging line". */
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
    <G opacity={0.7}>
      <Line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#6b4423" strokeWidth={0.65} />
      <Line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke="#a67c52"
        strokeWidth={0.25}
        opacity={0.7}
      />
      <Circle
        cx={horizontal ? spot.x - dotOffset : spot.x}
        cy={horizontal ? spot.y : spot.y - dotOffset}
        r={1.6}
        fill="none"
        stroke="#6b4423"
        strokeWidth={0.45}
      />
      <Circle
        cx={horizontal ? spot.x + dotOffset : spot.x}
        cy={horizontal ? spot.y : spot.y + dotOffset}
        r={1.6}
        fill="none"
        stroke="#6b4423"
        strokeWidth={0.45}
      />
      <Circle cx={spot.x} cy={spot.y} r={1.1} fill="#6b4423" opacity={0.55} />
    </G>
  );
}

/** Center flower / rosette printed on classic carrom boards. */
function CenterRosette() {
  const cx = CARROM_BOARD_SIZE / 2;
  const cy = CARROM_BOARD_SIZE / 2;
  const petals = 8;
  const petalR = CARROM_BOARD_SIZE * 0.045;
  const ring = CARROM_BOARD_SIZE * 0.09;
  return (
    <G opacity={0.65}>
      <Circle
        cx={cx}
        cy={cy}
        r={CARROM_BOARD_SIZE * 0.14}
        fill="none"
        stroke="#6b4423"
        strokeWidth={0.7}
      />
      <Circle
        cx={cx}
        cy={cy}
        r={CARROM_BOARD_SIZE * 0.105}
        fill="none"
        stroke="#8b5a2b"
        strokeWidth={0.4}
        strokeDasharray="1.5,1"
      />
      {Array.from({ length: petals }, (_, i) => {
        const a = (i / petals) * Math.PI * 2;
        return (
          <Circle
            key={i}
            cx={cx + Math.cos(a) * ring}
            cy={cy + Math.sin(a) * ring}
            r={petalR}
            fill="none"
            stroke="#6b4423"
            strokeWidth={0.4}
          />
        );
      })}
      <Circle cx={cx} cy={cy} r={CARROM_BOARD_SIZE * 0.028} fill="#6b4423" opacity={0.5} />
    </G>
  );
}

function Pocket({ x, y }: { x: number; y: number }) {
  const r = CARROM_POCKET_RADIUS;
  return (
    <G>
      <Circle cx={x} cy={y} r={r + 1.4} fill="#1a120c" stroke="#4a3220" strokeWidth={0.5} />
      <Circle cx={x} cy={y} r={r} fill="url(#carromPocketFill)" />
      {[0.4, 0.65].map((f) => (
        <Circle
          key={f}
          cx={x}
          cy={y}
          r={r * f}
          fill="none"
          stroke="rgba(140,100,60,0.35)"
          strokeWidth={0.3}
        />
      ))}
    </G>
  );
}

/**
 * Aim line + ghost/bank preview + power % — colour makes strength obvious.
 */
function AimMarker({
  myStriker,
  aim,
  power,
  obstacles,
}: {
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
    : aimWithBank(
        myStriker,
        dir,
        CARROM_BOARD_SIZE,
        CARROM_BOARD_SIZE,
        CARROM_STRIKER_RADIUS + 0.5,
        90,
      );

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

  // Finger / flick wedge behind the striker (pull direction).
  const flickGap = CARROM_STRIKER_RADIUS + 2 + power * 6;
  const flickLen = 10 + power * 8;
  const tipF = {
    x: myStriker.x + pull.x * flickGap,
    y: myStriker.y + pull.y * flickGap,
  };
  const buttF = {
    x: tipF.x + pull.x * flickLen,
    y: tipF.y + pull.y * flickLen,
  };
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
      <Polygon points={flickPts} fill="rgba(248,250,252,0.55)" stroke="rgba(0,0,0,0.25)" strokeWidth={0.2} />
      <Line
        x1={aim.x}
        y1={aim.y}
        x2={myStriker.x}
        y2={myStriker.y}
        stroke="#f8fafc"
        strokeWidth={0.8}
        opacity={0.85}
      />
      {path.slice(0, -1).map((p, i) => (
        <Line
          key={i}
          x1={p.x}
          y1={p.y}
          x2={path[i + 1].x}
          y2={path[i + 1].y}
          stroke={color}
          strokeWidth={1}
          strokeDasharray={i === 0 ? undefined : '1.5,1.1'}
          opacity={i === 0 ? 1 : 0.75}
        />
      ))}
      <Polygon points={`${apex.x},${apex.y} ${baseL.x},${baseL.y} ${baseR.x},${baseR.y}`} fill={color} />
      {ghost ? (
        <>
          <Circle
            cx={ghost.ghost.x}
            cy={ghost.ghost.y}
            r={CARROM_STRIKER_RADIUS}
            fill="none"
            stroke={color}
            strokeWidth={0.55}
            strokeDasharray="1.2,1"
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
      <SvgText x={aim.x} y={aim.y - 4} fontSize={5} fontWeight="bold" fill={color} textAnchor="middle">
        {Math.round(power * 100)}%
      </SvgText>
    </>
  );
}

/**
 * Carrom — 2 to 4 players, one shared board, no colour ownership.
 *
 * Pull back from the striker (always spotted at the centre of your own
 * baseline) and release to flick it; the whole result comes back from the
 * server already decided, and this screen just plays it back. Pocket any
 * coin for a point; pot the queen and cover it with a coin on your very
 * next stroke for a bonus.
 */
export function CarromBoard({ room, meId, busy, onStrike, onPowder, onDragActiveChange }: Props) {
  const styles = useThemedStyles(boardStyles);
  const carrom = room.carrom as CarromPublicState;
  const powderLeft = carrom.powderLeft?.[meId] ?? 0;
  const powderSpots = carrom.powderSpots ?? [];
  const canPowder =
    !!onPowder &&
    !busy &&
    carrom.phase !== 'done' &&
    powderLeft > 0 &&
    carrom.playerIds.includes(meId);
  const [boardWidth, setBoardWidth] = useState(300);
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
      setFallingPowder({ x: last.x, y: last.y, key: carrom.version });
      haptic('light');
    }
    prevPowderCount.current = powderSpots.length;
  }, [powderSpots, carrom.version]);

  useEffect(() => {
    if (!canPowder) setPlacingPowder(false);
  }, [canPowder]);

  const myTurn = carrom.phase !== 'done' && carrom.playerIds[carrom.turnIndex] === meId;
  const canPlay = myTurn && !busy;

  const latest = useRef({ canPlay, carrom, onStrike, onPowder, placingPowder, onDragActiveChange });
  latest.current = { canPlay, carrom, onStrike, onPowder, placingPowder, onDragActiveChange };

  // One Animated.Value pair per piece, lazily created and reused for its
  // whole lifetime — the replay below writes straight into these, so a
  // stroke's motion never has to wait on a React re-render to stay smooth.
  const pieceAnims = useRef<Record<number, PieceAnim>>({});
  function animFor(id: number, x: number, y: number): PieceAnim {
    if (!pieceAnims.current[id]) {
      pieceAnims.current[id] = { x: new Animated.Value(x), y: new Animated.Value(y) };
    }
    return pieceAnims.current[id];
  }
  carrom.pieces.forEach((p) => animFor(p.id, p.x, p.y));

  // Replay the last stroke in real time whenever a new one lands, then
  // settle on the authoritative resting state.
  const lastVersion = useRef(carrom.version);
  useEffect(() => {
    if (!carrom.lastShot || carrom.version === lastVersion.current) return;
    lastVersion.current = carrom.version;
    haptic('medium');
    setReplaying(true);
    const cancel = playPhysicsFrames(
      carrom.lastShot.frames,
      pieceAnims.current,
      GAME_PHYSICS_FRAME_MS,
      () => {
        carrom.pieces.forEach((p) => animFor(p.id, p.x, p.y).x.setValue(p.x));
        carrom.pieces.forEach((p) => animFor(p.id, p.x, p.y).y.setValue(p.y));
        setReplaying(false);
        if (carrom.pieces.some((p) => p.potted && carromPieceKind(p.id) !== 'striker')) {
          haptic('success');
        }
      },
    );
    return cancel;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fires once per stroke, not per piece move
  }, [carrom.version, carrom.lastShot]);

  const visiblePieces = carrom.pieces.filter((p) => replaying || !p.potted);

  const myStriker = useMemo(() => {
    const side = carrom.sides[meId];
    return side ? carromBaselineSpot(side) : { x: CARROM_BOARD_SIZE / 2, y: CARROM_BOARD_SIZE - 22 };
  }, [carrom.sides, meId]);

  function toBoardUnits(locationX: number, locationY: number) {
    const w = boardWidth || 1;
    // The Svg's viewBox is inset by RAIL on every side (so a corner pocket
    // draws as a full circle), so a touch's fraction of the view has to be
    // scaled against the padded size and then shifted back by -RAIL — mapping
    // straight to 0..CARROM_BOARD_SIZE here left every touch off-scale and
    // off-origin from where the board itself was actually drawn.
    const padded = CARROM_BOARD_SIZE + 2 * RAIL;
    return {
      x: (locationX / w) * padded - RAIL,
      y: (locationY / w) * padded - RAIL,
    };
  }

  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);

  const boardHandlers: GestureResponderHandlers = {
    onStartShouldSetResponder: () =>
      latest.current.canPlay || latest.current.placingPowder,
    onResponderTerminationRequest: () => false,
    onResponderGrant: (e: GestureResponderEvent) => {
      dragged.current = false;
      dragStart.current = toBoardUnits(e.nativeEvent.locationX, e.nativeEvent.locationY);
      setAim(null);
    },
    onResponderMove: (e: GestureResponderEvent) => {
      if (latest.current.placingPowder) return;
      const p = toBoardUnits(e.nativeEvent.locationX, e.nativeEvent.locationY);
      const start = dragStart.current;
      if (start && !dragged.current && Math.hypot(p.x - start.x, p.y - start.y) > TAP_THRESHOLD) {
        dragged.current = true;
        latest.current.onDragActiveChange?.(true);
      }
      if (dragged.current) setAim(p);
    },
    onResponderRelease: (e: GestureResponderEvent) => {
      const p = toBoardUnits(e.nativeEvent.locationX, e.nativeEvent.locationY);
      setAim(null);
      latest.current.onDragActiveChange?.(false);
      if (latest.current.placingPowder) {
        const x = Math.min(
          CARROM_BOARD_SIZE - CARROM_COIN_RADIUS,
          Math.max(CARROM_COIN_RADIUS, p.x),
        );
        const y = Math.min(
          CARROM_BOARD_SIZE - CARROM_COIN_RADIUS,
          Math.max(CARROM_COIN_RADIUS, p.y),
        );
        setPlacingPowder(false);
        latest.current.onPowder?.(x, y);
        return;
      }
      if (!latest.current.canPlay) return;
      if (!dragged.current) return;
      const dx = p.x - myStriker.x;
      const dy = p.y - myStriker.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1) return;
      const power = Math.min(1, dist / MAX_DRAG_UNITS);
      if (power < MIN_POWER) return;
      haptic('light');
      latest.current.onStrike(Math.atan2(-dy, -dx), power);
    },
    onResponderTerminate: () => {
      setAim(null);
      latest.current.onDragActiveChange?.(false);
    },
  };

  const onLayout = (e: LayoutChangeEvent) => setBoardWidth(e.nativeEvent.layout.width);

  const nameOf = (id: string) =>
    room.players?.find((p) => p.userId === id)?.name?.trim() || (id === meId ? 'You' : 'Player');

  const winnerName = carrom.winnerId ? nameOf(carrom.winnerId) : null;
  const banner = placingPowder
    ? 'Tap the board where you want powder'
    : carrom.phase === 'done'
      ? carrom.winnerId === meId
        ? '🏆 You win!'
        : carrom.winnerId
          ? `${winnerName} wins`
          : "It's a tie"
      : myTurn
        ? carrom.pendingQueen === meId
          ? 'Cover the queen — pot a coin to claim it'
          : 'Your shot — pull back and release'
        : carrom.pendingQueen === carrom.playerIds[carrom.turnIndex]
          ? `${nameOf(carrom.playerIds[carrom.turnIndex])} must cover the queen`
          : `${nameOf(carrom.playerIds[carrom.turnIndex])}'s shot`;

  const power = aim ? Math.min(1, Math.hypot(aim.x - myStriker.x, aim.y - myStriker.y) / MAX_DRAG_UNITS) : 0;

  const aimObstacles = useMemo(
    () =>
      visiblePieces
        .filter((p) => carromPieceKind(p.id) !== 'striker')
        .map((p) => ({
          x: p.x,
          y: p.y,
          r: CARROM_COIN_RADIUS,
        })),
    [visiblePieces],
  );

  return (
    <View style={styles.root}>
      <View style={[styles.banner, (canPlay || placingPowder) && styles.bannerLive]}>
        {canPlay || placingPowder ? <View style={styles.bannerDot} /> : null}
        <Text style={styles.bannerText}>{banner}</Text>
      </View>

      <View style={styles.scores}>
        {carrom.playerIds.map((id) => (
          <View
            key={id}
            style={[
              styles.scoreChip,
              carrom.turnIndex === carrom.playerIds.indexOf(id) &&
                carrom.phase !== 'done' &&
                styles.scoreChipActive,
            ]}
          >
            <Text style={styles.scoreName} numberOfLines={1}>
              {nameOf(id)}
              {carrom.pendingQueen === id ? ' 👑' : ''}
            </Text>
            <Text style={styles.scoreValue}>{carrom.scores[id] ?? 0}</Text>
          </View>
        ))}
      </View>

      <View
        style={styles.boardWrap}
        onLayout={onLayout}
        accessibilityLabel="Carrom board"
        // A blocked drag used to do nothing at all — onStartShouldSetResponder
        // just returns false and the Responder system never calls back here.
        // onTouchStart fires regardless, so a touch while it's not your turn
        // gets a clear nudge instead of silently going nowhere.
        onTouchStart={() => {
          if (canPlay || placingPowder) return;
          haptic('warning');
          emitToast(myTurn ? 'Hold on — your last move is still sending' : 'Wait for your turn');
        }}
        {...(canPlay || placingPowder ? boardHandlers : {})}
      >
        <Svg
          width={boardWidth}
          height={boardWidth}
          viewBox={`${-RAIL} ${-RAIL} ${CARROM_BOARD_SIZE + 2 * RAIL} ${CARROM_BOARD_SIZE + 2 * RAIL}`}
        >
          <Defs>
            <RadialGradient id="feltFill" cx="50%" cy="42%" r="78%">
              <Stop offset="0%" stopColor="#f0d0a0" />
              <Stop offset="55%" stopColor="#d4a574" />
              <Stop offset="100%" stopColor="#a06a38" />
            </RadialGradient>
            <LinearGradient id="woodFill" x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0%" stopColor="#9a6436" />
              <Stop offset="40%" stopColor="#6b3f22" />
              <Stop offset="100%" stopColor="#2e1c10" />
            </LinearGradient>
            <RadialGradient id="strikerFill" cx="35%" cy="30%" r="75%">
              <Stop offset="0%" stopColor="#fffdf2" />
              <Stop offset="55%" stopColor="#fde68a" />
              <Stop offset="100%" stopColor="#ca8a04" />
            </RadialGradient>
            <RadialGradient id="coinWhiteFill" cx="35%" cy="30%" r="75%">
              <Stop offset="0%" stopColor="#ffffff" />
              <Stop offset="70%" stopColor="#e8ecf1" />
              <Stop offset="100%" stopColor="#aab2bf" />
            </RadialGradient>
            <RadialGradient id="coinBlackFill" cx="35%" cy="30%" r="75%">
              <Stop offset="0%" stopColor="#4b5563" />
              <Stop offset="65%" stopColor="#1f2937" />
              <Stop offset="100%" stopColor="#030712" />
            </RadialGradient>
            <RadialGradient id="queenFill" cx="35%" cy="30%" r="75%">
              <Stop offset="0%" stopColor="#fca5a5" />
              <Stop offset="60%" stopColor="#dc2626" />
              <Stop offset="100%" stopColor="#7f1d1d" />
            </RadialGradient>
            <RadialGradient id="carromPocketFill" cx="45%" cy="40%" r="70%">
              <Stop offset="0%" stopColor="#222" />
              <Stop offset="70%" stopColor="#060606" />
              <Stop offset="100%" stopColor="#000000" />
            </RadialGradient>
          </Defs>

          <Rect
            x={-RAIL}
            y={-RAIL}
            width={CARROM_BOARD_SIZE + 2 * RAIL}
            height={CARROM_BOARD_SIZE + 2 * RAIL}
            rx={6}
            fill="url(#woodFill)"
          />
          {/* Wood grain */}
          {[-10, 5, 25, 45, 70, 95, 120, 145, 170, 195].map((y, i) => (
            <Line
              key={`g-${i}`}
              x1={-RAIL + 1}
              y1={y}
              x2={CARROM_BOARD_SIZE + RAIL - 1}
              y2={y + (i % 2 ? 1.5 : -1)}
              stroke="rgba(0,0,0,0.14)"
              strokeWidth={0.4}
            />
          ))}

          <Rect x={0} y={0} width={CARROM_BOARD_SIZE} height={CARROM_BOARD_SIZE} fill="url(#feltFill)" />
          <Circle
            cx={CARROM_BOARD_SIZE / 2}
            cy={CARROM_BOARD_SIZE / 2}
            r={CARROM_BOARD_SIZE * 0.42}
            fill="rgba(255,255,255,0.07)"
          />
          <PowderSpots spots={powderSpots} radius={CARROM_POWDER_RADIUS} />
          {fallingPowder ? (
            <PowderFallBurst
              key={fallingPowder.key}
              x={fallingPowder.x}
              y={fallingPowder.y}
              radius={CARROM_POWDER_RADIUS}
              onDone={() => setFallingPowder(null)}
            />
          ) : null}
          {placingPowder ? (
            <Rect
              x={0}
              y={0}
              width={CARROM_BOARD_SIZE}
              height={CARROM_BOARD_SIZE}
              fill="rgba(250,250,255,0.06)"
              stroke="#facc15"
              strokeWidth={0.7}
              strokeDasharray="2,1.5"
            />
          ) : null}

          <Rect
            x={CARROM_BOARD_SIZE * 0.08}
            y={CARROM_BOARD_SIZE * 0.08}
            width={CARROM_BOARD_SIZE * 0.84}
            height={CARROM_BOARD_SIZE * 0.84}
            fill="none"
            stroke="#5c3a21"
            strokeWidth={0.75}
          />
          <Rect
            x={CARROM_BOARD_SIZE * 0.08}
            y={CARROM_BOARD_SIZE * 0.08}
            width={CARROM_BOARD_SIZE * 0.84}
            height={CARROM_BOARD_SIZE * 0.84}
            fill="none"
            stroke="#a67c52"
            strokeWidth={0.25}
            opacity={0.6}
          />

          <CenterRosette />

          {Object.values(carrom.sides).map((side, i) => (
            <BaselineMarks key={i} side={side} />
          ))}

          {/* Diagonal arrows into pockets — classic printed bank guides */}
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
              <G key={`arrow-${i}`} opacity={0.55}>
                <Path d={arrowPath} stroke="#6b4423" strokeWidth={0.55} fill="none" />
                <Circle
                  cx={c.x + dx * CARROM_POCKET_RADIUS * 3.2}
                  cy={c.y + dy * CARROM_POCKET_RADIUS * 3.2}
                  r={1.3}
                  fill="none"
                  stroke="#6b4423"
                  strokeWidth={0.4}
                />
              </G>
            );
          })}

          {CORNERS.map((c, i) => (
            <Pocket key={i} x={c.x} y={c.y} />
          ))}
          {visiblePieces.map((p) => (
            <Piece key={p.id} id={p.id} anim={animFor(p.id, p.x, p.y)} />
          ))}
          {canPlay && !replaying ? (
            <Circle
              cx={myStriker.x}
              cy={myStriker.y}
              r={CARROM_STRIKER_RADIUS + 1.5}
              fill="none"
              stroke="#facc15"
              strokeWidth={0.6}
              strokeDasharray="1.5,1.5"
            />
          ) : null}
          {aim ? (
            <AimMarker
              myStriker={myStriker}
              aim={aim}
              power={power}
              obstacles={aimObstacles}
            />
          ) : null}
        </Svg>
        {!canPlay && carrom.phase !== 'done' ? (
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
              ? 'Cancel · tap board to dust'
              : `Powder · ${powderLeft} left`}
            {!placingPowder && powderSpots.length > 0
              ? ` · ${powderSpots.length} on board`
              : ''}
          </Text>
        </Pressable>
      </View>

      {carrom.lastEvent ? (
        <Text style={styles.event} numberOfLines={1}>
          {carrom.lastEvent}
        </Text>
      ) : null}
    </View>
  );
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

    scores: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 6, justifyContent: 'center' as const },
    scoreChip: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 999,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
    },
    scoreChipActive: {
      borderColor: 'rgba(34,197,94,0.55)',
      backgroundColor: 'rgba(34,197,94,0.12)',
    },
    scoreName: { color: c.text, fontSize: 12, fontWeight: '700' as const, maxWidth: 90 },
    scoreValue: {
      color: c.textMuted,
      fontSize: 12,
      fontWeight: '900' as const,
      fontVariant: ['tabular-nums'] as never,
    },

    boardWrap: {
      width: '100%' as const,
      aspectRatio: 1,
      borderRadius: 10,
      overflow: 'hidden' as const,
      borderWidth: 6,
      borderColor: '#5c3a21',
      backgroundColor: '#d2a679',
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
      backgroundColor: 'rgba(255,248,220,0.14)',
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

    event: { color: c.textDim, fontSize: 11, textAlign: 'center' as const },
  };
}
