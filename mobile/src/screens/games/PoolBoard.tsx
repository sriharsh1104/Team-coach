import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  GestureResponderEvent,
  GestureResponderHandlers,
  LayoutChangeEvent,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, Line, Rect, Text as SvgText } from 'react-native-svg';
import {
  PoolBall,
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
import { ThemeColors } from '../../theme';
import { useThemedStyles } from '../../theme/useThemedStyles';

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
const REPLAY_FRAME_MS = 1000 / 24;

function Ball({ ball }: { ball: PoolBall }) {
  const group = poolBallGroup(ball.id);
  const hex = ball.id === 0 ? '#f8fafc' : POOL_BALL_HEX[ball.id];
  return (
    <>
      <Circle
        cx={ball.x}
        cy={ball.y}
        r={POOL_BALL_RADIUS}
        fill={hex}
        stroke="rgba(0,0,0,0.35)"
        strokeWidth={0.25}
      />
      {group === 'stripes' ? (
        <Circle cx={ball.x} cy={ball.y} r={POOL_BALL_RADIUS * 0.56} fill="#f8fafc" />
      ) : null}
      {ball.id !== 0 ? (
        <SvgText
          x={ball.x}
          y={ball.y + POOL_BALL_RADIUS * 0.35}
          fontSize={POOL_BALL_RADIUS * 1.2}
          fontWeight="bold"
          fill={group === 'stripes' ? hex : '#f8fafc'}
          textAnchor="middle"
        >
          {ball.id}
        </SvgText>
      ) : null}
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
  const [replayFrame, setReplayFrame] = useState<number | null>(null);

  const myTurn = pool.phase !== 'done' && pool.playerIds[pool.turnIndex] === meId;
  const canPlay = myTurn && !busy;

  const latest = useRef({ canPlay, pool, onShoot, cuePlacement });
  latest.current = { canPlay, pool, onShoot, cuePlacement };

  useEffect(() => {
    if (!pool.ballInHand) setCuePlacement(null);
  }, [pool.ballInHand, pool.turnIndex]);

  // Replay the last shot whenever a new one lands, then settle on the real state.
  const lastVersion = useRef(pool.version);
  useEffect(() => {
    if (!pool.lastShot || pool.version === lastVersion.current) return;
    lastVersion.current = pool.version;
    const frames = pool.lastShot.frames;
    if (frames.length === 0) return;
    let i = 0;
    setReplayFrame(0);
    const id = setInterval(() => {
      i += 1;
      if (i >= frames.length) {
        clearInterval(id);
        setReplayFrame(null);
        return;
      }
      setReplayFrame(i);
    }, REPLAY_FRAME_MS);
    return () => clearInterval(id);
  }, [pool.version, pool.lastShot]);

  const displayBalls = useMemo(() => {
    if (replayFrame !== null && pool.lastShot) {
      const frame = pool.lastShot.frames[replayFrame];
      return pool.balls.map((b, i) => ({ ...b, x: frame[i]?.x ?? b.x, y: frame[i]?.y ?? b.y }));
    }
    return pool.balls;
  }, [replayFrame, pool.lastShot, pool.balls]);

  const visibleBalls = displayBalls.filter((b) => replayFrame !== null || !b.potted);

  function effectiveCue(): { x: number; y: number } {
    const { pool: p, cuePlacement: cp } = latest.current;
    return p.ballInHand && cp ? cp : p.balls[0];
  }

  function toTableUnits(locationX: number, locationY: number) {
    const w = tableWidth || 1;
    const h = tableHeight || 1;
    return { x: (locationX / w) * POOL_TABLE_WIDTH, y: (locationY / h) * POOL_TABLE_HEIGHT };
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
        {...(canPlay ? tableHandlers : {})}
      >
        <Svg
          width={tableWidth}
          height={tableHeight}
          viewBox={`0 0 ${POOL_TABLE_WIDTH} ${POOL_TABLE_HEIGHT}`}
        >
          <Rect x={0} y={0} width={POOL_TABLE_WIDTH} height={POOL_TABLE_HEIGHT} rx={3} fill="#15803d" />
          {POOL_POCKETS.map((p, i) => (
            <Circle key={i} cx={p.x} cy={p.y} r={POOL_POCKET_RADIUS} fill="#0a0a0a" />
          ))}
          {visibleBalls.map((b) => (
            <Ball key={b.id} ball={b} />
          ))}
          {aim ? (
            <>
              <Line x1={aim.x} y1={aim.y} x2={cue.x} y2={cue.y} stroke="#f8fafc" strokeWidth={0.8} />
              <Line
                x1={cue.x}
                y1={cue.y}
                x2={cue.x - (aim.x - cue.x) * 1.6}
                y2={cue.y - (aim.y - cue.y) * 1.6}
                stroke="rgba(248,250,252,0.5)"
                strokeWidth={0.5}
                strokeDasharray="2,2"
              />
            </>
          ) : null}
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
      </View>

      <View style={styles.powerTrack}>
        <View style={[styles.powerFill, { width: `${Math.round(power * 100)}%` }]} />
      </View>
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

    groups: { alignItems: 'center' as const, gap: 2 },
    groupText: { color: c.textMuted, fontSize: 12, fontWeight: '800' as const },
    event: { color: c.textDim, fontSize: 11, textAlign: 'center' as const },

    tableWrap: {
      width: '100%' as const,
      aspectRatio: 2,
      borderRadius: 8,
      overflow: 'hidden' as const,
      borderWidth: 6,
      borderColor: '#5c3a21',
      backgroundColor: '#15803d',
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
  };
}
