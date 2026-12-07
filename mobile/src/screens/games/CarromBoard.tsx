import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  GestureResponderEvent,
  GestureResponderHandlers,
  LayoutChangeEvent,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, Line, Rect } from 'react-native-svg';
import {
  CarromPiece,
  CarromPublicState,
  CARROM_BOARD_SIZE,
  CARROM_COIN_RADIUS,
  CARROM_POCKET_RADIUS,
  CARROM_STRIKER_RADIUS,
  carromBaselineSpot,
  carromCoinHex,
  carromPieceKind,
  RoomView,
} from '../../api/games';
import { ThemeColors } from '../../theme';
import { useThemedStyles } from '../../theme/useThemedStyles';

type Props = {
  room: RoomView;
  meId: string;
  busy: boolean;
  onStrike: (angle: number, power: number) => void;
};

const MAX_DRAG_UNITS = 55;
const MIN_POWER = 0.08;
const TAP_THRESHOLD = 3;
const REPLAY_FRAME_MS = 1000 / 24;
const CORNERS = [
  { x: 0, y: 0 },
  { x: CARROM_BOARD_SIZE, y: 0 },
  { x: 0, y: CARROM_BOARD_SIZE },
  { x: CARROM_BOARD_SIZE, y: CARROM_BOARD_SIZE },
];

function Piece({ piece }: { piece: CarromPiece }) {
  const kind = carromPieceKind(piece.id);
  const r = kind === 'striker' ? CARROM_STRIKER_RADIUS : CARROM_COIN_RADIUS;
  const fill = kind === 'striker' ? '#fde68a' : kind === 'queen' ? '#dc2626' : carromCoinHex(piece.id);
  return (
    <Circle
      cx={piece.x}
      cy={piece.y}
      r={r}
      fill={fill}
      stroke="rgba(0,0,0,0.4)"
      strokeWidth={0.3}
    />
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
  const [replayFrame, setReplayFrame] = useState<number | null>(null);

  const myTurn = carrom.phase !== 'done' && carrom.playerIds[carrom.turnIndex] === meId;
  const canPlay = myTurn && !busy;

  const latest = useRef({ canPlay, carrom, onStrike });
  latest.current = { canPlay, carrom, onStrike };

  const lastVersion = useRef(carrom.version);
  useEffect(() => {
    if (!carrom.lastShot || carrom.version === lastVersion.current) return;
    lastVersion.current = carrom.version;
    const frames = carrom.lastShot.frames;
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
  }, [carrom.version, carrom.lastShot]);

  const displayPieces = useMemo(() => {
    if (replayFrame !== null && carrom.lastShot) {
      const frame = carrom.lastShot.frames[replayFrame];
      return carrom.pieces.map((p, i) => ({ ...p, x: frame[i]?.x ?? p.x, y: frame[i]?.y ?? p.y }));
    }
    return carrom.pieces;
  }, [replayFrame, carrom.lastShot, carrom.pieces]);

  const visiblePieces = displayPieces.filter((p) => replayFrame !== null || !p.potted);

  const myStriker = useMemo(() => {
    const side = carrom.sides[meId];
    return side ? carromBaselineSpot(side) : { x: CARROM_BOARD_SIZE / 2, y: CARROM_BOARD_SIZE - 22 };
  }, [carrom.sides, meId]);

  function toBoardUnits(locationX: number, locationY: number) {
    const w = boardWidth || 1;
    return { x: (locationX / w) * CARROM_BOARD_SIZE, y: (locationY / w) * CARROM_BOARD_SIZE };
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

      <View style={styles.boardWrap} onLayout={onLayout} accessibilityLabel="Carrom board" {...(canPlay ? boardHandlers : {})}>
        <Svg width={boardWidth} height={boardWidth} viewBox={`0 0 ${CARROM_BOARD_SIZE} ${CARROM_BOARD_SIZE}`}>
          <Rect x={0} y={0} width={CARROM_BOARD_SIZE} height={CARROM_BOARD_SIZE} fill="#d2a679" />
          <Rect
            x={CARROM_BOARD_SIZE * 0.08}
            y={CARROM_BOARD_SIZE * 0.08}
            width={CARROM_BOARD_SIZE * 0.84}
            height={CARROM_BOARD_SIZE * 0.84}
            fill="none"
            stroke="#5c3a21"
            strokeWidth={0.6}
          />
          {CORNERS.map((c, i) => (
            <Circle key={i} cx={c.x} cy={c.y} r={CARROM_POCKET_RADIUS} fill="#0a0a0a" />
          ))}
          {visiblePieces.map((p) => (
            <Piece key={p.id} piece={p} />
          ))}
          {canPlay && replayFrame === null ? (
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
            <>
              <Line x1={aim.x} y1={aim.y} x2={myStriker.x} y2={myStriker.y} stroke="#f8fafc" strokeWidth={0.8} />
              <Line
                x1={myStriker.x}
                y1={myStriker.y}
                x2={myStriker.x - (aim.x - myStriker.x) * 1.6}
                y2={myStriker.y - (aim.y - myStriker.y) * 1.6}
                stroke="rgba(248,250,252,0.5)"
                strokeWidth={0.5}
                strokeDasharray="2,2"
              />
            </>
          ) : null}
        </Svg>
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
