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
  G,
  Line,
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
  CARROM_STRIKER_RADIUS,
  GAME_PHYSICS_FRAME_MS,
  carromBaselineSpot,
  carromCoinHex,
  carromPieceKind,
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
  onStrike: (angle: number, power: number) => void;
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
  const stroke = kind === 'queen' ? '#7f1d1d' : carromCoinHex(id) === '#f8fafc' ? 'rgba(0,0,0,0.35)' : '#000';
  return (
    <>
      <AnimatedCircle
        cx={Animated.add(anim.x, r * 0.22)}
        cy={Animated.add(anim.y, r * 0.22)}
        r={r * 0.96}
        fill="rgba(0,0,0,0.28)"
      />
      <AnimatedCircle
        cx={anim.x}
        cy={anim.y}
        r={r}
        fill={fill}
        stroke={stroke}
        strokeWidth={0.35}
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
    <G opacity={0.55}>
      <Line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#6b4423" strokeWidth={0.5} />
      <Circle
        cx={horizontal ? spot.x - dotOffset : spot.x}
        cy={horizontal ? spot.y : spot.y - dotOffset}
        r={1.4}
        fill="none"
        stroke="#6b4423"
        strokeWidth={0.4}
      />
      <Circle
        cx={horizontal ? spot.x + dotOffset : spot.x}
        cy={horizontal ? spot.y : spot.y + dotOffset}
        r={1.4}
        fill="none"
        stroke="#6b4423"
        strokeWidth={0.4}
      />
    </G>
  );
}

/**
 * Aim line + arrowhead showing exactly which way the striker will fly, and
 * a power % label — colour (and now shape) make the shot's direction and
 * strength legible at a glance instead of a faint dashed hint.
 */
function AimMarker({
  myStriker,
  aim,
  power,
}: {
  myStriker: { x: number; y: number };
  aim: { x: number; y: number };
  power: number;
}) {
  const color = powerColor(power);
  const trajEnd = {
    x: myStriker.x - (aim.x - myStriker.x) * 1.6,
    y: myStriker.y - (aim.y - myStriker.y) * 1.6,
  };
  const tdx = trajEnd.x - myStriker.x;
  const tdy = trajEnd.y - myStriker.y;
  const tlen = Math.hypot(tdx, tdy) || 1;
  const tux = tdx / tlen;
  const tuy = tdy / tlen;
  const tpx = -tuy;
  const tpy = tux;
  const arrowLen = 3.5;
  const arrowWidth = 1.8;
  const apex = { x: trajEnd.x + tux * arrowLen, y: trajEnd.y + tuy * arrowLen };
  const baseL = { x: trajEnd.x + tpx * arrowWidth, y: trajEnd.y + tpy * arrowWidth };
  const baseR = { x: trajEnd.x - tpx * arrowWidth, y: trajEnd.y - tpy * arrowWidth };

  return (
    <>
      {/* Pull-back guide, finger to striker. */}
      <Line x1={aim.x} y1={aim.y} x2={myStriker.x} y2={myStriker.y} stroke="#f8fafc" strokeWidth={0.8} />
      {/* Shot trajectory, coloured by power, with an arrowhead at the end. */}
      <Line x1={myStriker.x} y1={myStriker.y} x2={trajEnd.x} y2={trajEnd.y} stroke={color} strokeWidth={1} />
      <Polygon points={`${apex.x},${apex.y} ${baseL.x},${baseL.y} ${baseR.x},${baseR.y}`} fill={color} />
      <SvgText
        x={aim.x}
        y={aim.y - 4}
        fontSize={5}
        fontWeight="bold"
        fill={color}
        textAnchor="middle"
      >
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
export function CarromBoard({ room, meId, busy, onStrike }: Props) {
  const styles = useThemedStyles(boardStyles);
  const carrom = room.carrom as CarromPublicState;
  const [boardWidth, setBoardWidth] = useState(300);
  const [aim, setAim] = useState<{ x: number; y: number } | null>(null);
  const [replaying, setReplaying] = useState(false);

  const myTurn = carrom.phase !== 'done' && carrom.playerIds[carrom.turnIndex] === meId;
  const canPlay = myTurn && !busy;

  const latest = useRef({ canPlay, carrom, onStrike });
  latest.current = { canPlay, carrom, onStrike };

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
    setReplaying(true);
    const cancel = playPhysicsFrames(
      carrom.lastShot.frames,
      pieceAnims.current,
      GAME_PHYSICS_FRAME_MS,
      () => {
        carrom.pieces.forEach((p) => animFor(p.id, p.x, p.y).x.setValue(p.x));
        carrom.pieces.forEach((p) => animFor(p.id, p.x, p.y).y.setValue(p.y));
        setReplaying(false);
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
    onStartShouldSetResponder: () => latest.current.canPlay,
    onResponderTerminationRequest: () => false,
    onResponderGrant: (e: GestureResponderEvent) => {
      dragged.current = false;
      dragStart.current = toBoardUnits(e.nativeEvent.locationX, e.nativeEvent.locationY);
      setAim(null);
    },
    onResponderMove: (e: GestureResponderEvent) => {
      const p = toBoardUnits(e.nativeEvent.locationX, e.nativeEvent.locationY);
      const start = dragStart.current;
      if (start && !dragged.current && Math.hypot(p.x - start.x, p.y - start.y) > TAP_THRESHOLD) {
        dragged.current = true;
      }
      if (dragged.current) setAim(p);
    },
    onResponderRelease: (e: GestureResponderEvent) => {
      const p = toBoardUnits(e.nativeEvent.locationX, e.nativeEvent.locationY);
      setAim(null);
      if (!dragged.current) return;
      const dx = p.x - myStriker.x;
      const dy = p.y - myStriker.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1) return;
      const power = Math.min(1, dist / MAX_DRAG_UNITS);
      if (power < MIN_POWER) return;
      latest.current.onStrike(Math.atan2(-dy, -dx), power);
    },
    onResponderTerminate: () => setAim(null),
  };

  const onLayout = (e: LayoutChangeEvent) => setBoardWidth(e.nativeEvent.layout.width);

  const nameOf = (id: string) =>
    room.players?.find((p) => p.userId === id)?.name?.trim() || (id === meId ? 'You' : 'Player');

  const winnerName = carrom.winnerId ? nameOf(carrom.winnerId) : null;
  const banner =
    carrom.phase === 'done'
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

  return (
    <View style={styles.root}>
      <View style={[styles.banner, canPlay && styles.bannerLive]}>
        {canPlay ? <View style={styles.bannerDot} /> : null}
        <Text style={styles.bannerText}>{banner}</Text>
      </View>

      <View style={styles.scores}>
        {carrom.playerIds.map((id) => (
          <View key={id} style={[styles.scoreChip, carrom.turnIndex === carrom.playerIds.indexOf(id) && carrom.phase !== 'done' && styles.scoreChipActive]}>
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
          if (canPlay) return;
          haptic('warning');
          emitToast(myTurn ? 'Hold on — your last move is still sending' : 'Wait for your turn');
        }}
        {...(canPlay ? boardHandlers : {})}
      >
        <Svg
          width={boardWidth}
          height={boardWidth}
          viewBox={`${-RAIL} ${-RAIL} ${CARROM_BOARD_SIZE + 2 * RAIL} ${CARROM_BOARD_SIZE + 2 * RAIL}`}
        >
          <Defs>
            <RadialGradient id="feltFill" cx="50%" cy="45%" r="75%">
              <Stop offset="0%" stopColor="#e7bd86" />
              <Stop offset="65%" stopColor="#cf9f68" />
              <Stop offset="100%" stopColor="#a8773f" />
            </RadialGradient>
            <RadialGradient id="woodFill" cx="50%" cy="25%" r="85%">
              <Stop offset="0%" stopColor="#8a5a2f" />
              <Stop offset="55%" stopColor="#5c3a21" />
              <Stop offset="100%" stopColor="#2e1c10" />
            </RadialGradient>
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
              <Stop offset="0%" stopColor="#1a1a1a" />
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
          <Rect x={0} y={0} width={CARROM_BOARD_SIZE} height={CARROM_BOARD_SIZE} fill="url(#feltFill)" />
          <Rect
            x={CARROM_BOARD_SIZE * 0.08}
            y={CARROM_BOARD_SIZE * 0.08}
            width={CARROM_BOARD_SIZE * 0.84}
            height={CARROM_BOARD_SIZE * 0.84}
            fill="none"
            stroke="#5c3a21"
            strokeWidth={0.6}
          />
          <Circle
            cx={CARROM_BOARD_SIZE / 2}
            cy={CARROM_BOARD_SIZE / 2}
            r={CARROM_BOARD_SIZE * 0.14}
            fill="none"
            stroke="#5c3a21"
            strokeWidth={0.5}
            opacity={0.7}
          />
          {Object.values(carrom.sides).map((side, i) => (
            <BaselineMarks key={i} side={side} />
          ))}
          {CORNERS.map((c, i) => {
            // Guide lines angled into the pocket, like the printed arrows on
            // a real carrom board that show a banked shot's line.
            const dx = c.x === 0 ? 1 : -1;
            const dy = c.y === 0 ? 1 : -1;
            return (
              <G key={`arrow-${i}`} opacity={0.5}>
                <Line
                  x1={c.x + dx * CARROM_POCKET_RADIUS * 1.6}
                  y1={c.y + dy * 2.5}
                  x2={c.x + dx * CARROM_POCKET_RADIUS * 4}
                  y2={c.y + dy * 2.5}
                  stroke="#6b4423"
                  strokeWidth={0.5}
                />
                <Line
                  x1={c.x + dx * 2.5}
                  y1={c.y + dy * CARROM_POCKET_RADIUS * 1.6}
                  x2={c.x + dx * 2.5}
                  y2={c.y + dy * CARROM_POCKET_RADIUS * 4}
                  stroke="#6b4423"
                  strokeWidth={0.5}
                />
              </G>
            );
          })}
          {CORNERS.map((c, i) => (
            <Circle
              key={i}
              cx={c.x}
              cy={c.y}
              r={CARROM_POCKET_RADIUS}
              fill="url(#carromPocketFill)"
              stroke="rgba(255,255,255,0.1)"
              strokeWidth={0.4}
            />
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
            <AimMarker myStriker={myStriker} aim={aim} power={power} />
          ) : null}
        </Svg>
        {!canPlay && carrom.phase !== 'done' ? (
          <View style={styles.dimOverlay} pointerEvents="none" />
        ) : null}
      </View>

      <View style={styles.powerTrack}>
        <View style={[styles.powerFill, { width: `${Math.round(power * 100)}%` }]} />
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
      borderRadius: 8,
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
    powerFill: { height: '100%' as const, backgroundColor: '#ef4444' },

    event: { color: c.textDim, fontSize: 11, textAlign: 'center' as const },
  };
}
