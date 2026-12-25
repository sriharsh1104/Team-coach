import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { RoomView, TicTacToePublicState } from '../../api/games';
import { ThemeColors } from '../../theme';
import { useThemedStyles } from '../../theme/useThemedStyles';

type Props = {
  room: RoomView;
  meId: string;
  busy: boolean;
  onPlace: (cell: number) => void;
};

function MarkGraphic({
  mark,
  size,
  win,
}: {
  mark: 'X' | 'O';
  size: number;
  win: boolean;
}) {
  const scale = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    scale.setValue(0.45);
    Animated.spring(scale, {
      toValue: 1,
      friction: 5,
      tension: 190,
      useNativeDriver: true,
    }).start();
  }, [mark, scale]);

  const pad = size * 0.24;
  const strokeMain = mark === 'X' ? (win ? '#34d399' : '#38bdf8') : win ? '#34d399' : '#f472b6';
  const strokeGlow =
    mark === 'X'
      ? win
        ? 'rgba(52,211,153,0.32)'
        : 'rgba(56,189,248,0.28)'
      : win
        ? 'rgba(52,211,153,0.32)'
        : 'rgba(244,114,182,0.28)';

  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {mark === 'X' ? (
          <>
            <Line
              x1={pad}
              y1={pad}
              x2={size - pad}
              y2={size - pad}
              stroke={strokeGlow}
              strokeWidth={14}
              strokeLinecap="round"
            />
            <Line
              x1={size - pad}
              y1={pad}
              x2={pad}
              y2={size - pad}
              stroke={strokeGlow}
              strokeWidth={14}
              strokeLinecap="round"
            />
            <Line
              x1={pad}
              y1={pad}
              x2={size - pad}
              y2={size - pad}
              stroke={strokeMain}
              strokeWidth={7}
              strokeLinecap="round"
            />
            <Line
              x1={size - pad}
              y1={pad}
              x2={pad}
              y2={size - pad}
              stroke={strokeMain}
              strokeWidth={7}
              strokeLinecap="round"
            />
          </>
        ) : (
          <>
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={size * 0.28}
              fill="none"
              stroke={strokeGlow}
              strokeWidth={14}
            />
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={size * 0.28}
              fill="none"
              stroke={strokeMain}
              strokeWidth={7}
            />
          </>
        )}
      </Svg>
    </Animated.View>
  );
}

/**
 * Tic Tac Toe — neon arcade 3×3 board with spring-animated SVG marks and
 * glowing winning-line highlights.
 */
export function TicTacToeBoard({ room, meId, busy, onPlace }: Props) {
  const styles = useThemedStyles(boardStyles);
  const ttt = room.tictactoe as TicTacToePublicState;
  const { width } = useWindowDimensions();
  const size = Math.min(width - 48, 356);
  const gap = 8;
  const cellSize = Math.floor((size - gap * 2) / 3);

  const myMark = ttt.marks[meId];
  const isMyTurn = ttt.phase === 'play' && ttt.turnId === meId;
  const canTap = isMyTurn && !busy;
  const nameOf = (id: string | null) =>
    room.players.find((p) => p.userId === id)?.name?.trim() ||
    (id === meId ? 'You' : 'Opponent');

  let status: string;
  if (ttt.phase === 'done') {
    if (ttt.isDraw) status = "It's A Draw";
    else if (ttt.winnerId === meId) status = 'You Win';
    else status = `${nameOf(ttt.winnerId)} Wins`;
  } else {
    status = isMyTurn ? 'Your Turn' : `${nameOf(ttt.turnId)}'s Turn`;
  }

  return (
    <View style={styles.root}>
      {/* Player Versus Pills */}
      <View style={styles.versusRow}>
        {ttt.playerIds.map((id) => {
          const mark = ttt.marks[id];
          const active = ttt.phase === 'play' && ttt.turnId === id;
          const isX = mark === 'X';
          return (
            <View
              key={id}
              style={[
                styles.playerPill,
                active && (isX ? styles.playerPillX : styles.playerPillO),
              ]}
            >
              <Text style={[styles.playerBadge, isX ? styles.badgeX : styles.badgeO]}>
                {mark}
              </Text>
              <Text style={styles.playerName} numberOfLines={1}>
                {nameOf(id)}
              </Text>
            </View>
          );
        })}
      </View>

      <Text style={styles.sub}>{myMark ? `You Are ${myMark}` : 'Watching'}</Text>

      <View style={[styles.banner, isMyTurn && styles.bannerLive]}>
        {isMyTurn ? <View style={styles.bannerDot} /> : null}
        <Text style={styles.bannerText}>{status}</Text>
      </View>

      <View style={styles.boardFrame}>
        <View style={[styles.grid, { width: cellSize * 3 + gap * 2, gap }]}>
          {ttt.board.map((cell, i) => {
            const win = ttt.winningLine?.includes(i) ?? false;
            const disabled = !canTap || cell !== null;
            return (
              <Pressable
                key={i}
                accessibilityRole="button"
                accessibilityLabel={`Cell ${i + 1} ${cell ?? 'Empty'}`}
                disabled={disabled}
                onPress={() => onPlace(i)}
                style={({ pressed }) => [
                  styles.cell,
                  { width: cellSize, height: cellSize },
                  win && styles.cellWin,
                  pressed && !disabled && styles.cellPressed,
                ]}
              >
                {cell ? (
                  <MarkGraphic mark={cell} size={cellSize} win={win} />
                ) : canTap ? (
                  <View style={styles.emptyDot} />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </View>

      {ttt.lastEvent ? <Text style={styles.event}>{ttt.lastEvent}</Text> : null}
    </View>
  );
}

function boardStyles(c: ThemeColors) {
  return {
    root: {
      alignItems: 'center' as const,
      paddingHorizontal: 16,
      paddingTop: 12,
      paddingBottom: 12,
      gap: 12,
    },
    versusRow: {
      flexDirection: 'row' as const,
      gap: 10,
      width: '100%' as const,
      maxWidth: 360,
    },
    playerPill: {
      flex: 1,
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 12,
      backgroundColor: c.surface,
      borderWidth: 1.5,
      borderColor: c.border,
    },
    playerPillX: {
      borderColor: 'rgba(56,189,248,0.65)',
      backgroundColor: 'rgba(14,165,233,0.12)',
    },
    playerPillO: {
      borderColor: 'rgba(244,114,182,0.65)',
      backgroundColor: 'rgba(244,114,182,0.12)',
    },
    playerBadge: {
      fontSize: 16,
      fontWeight: '900' as const,
    },
    badgeX: { color: '#38bdf8' },
    badgeO: { color: '#f472b6' },
    playerName: {
      flex: 1,
      color: c.text,
      fontSize: 13,
      fontWeight: '700' as const,
    },
    sub: {
      color: c.textMuted,
      fontSize: 12,
      fontWeight: '700' as const,
      letterSpacing: 0.6,
    },
    banner: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 8,
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: 999,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
    },
    bannerLive: {
      borderColor: 'rgba(52,211,153,0.55)',
      backgroundColor: 'rgba(52,211,153,0.14)',
    },
    bannerDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: '#34d399',
    },
    bannerText: {
      color: c.text,
      fontSize: 13,
      fontWeight: '800' as const,
    },
    boardFrame: {
      padding: 10,
      borderRadius: 20,
      backgroundColor: c.surface,
      borderWidth: 1.5,
      borderColor: c.border,
      shadowColor: '#000',
      shadowOpacity: 0.35,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 8 },
      elevation: 8,
    },
    grid: {
      flexDirection: 'row' as const,
      flexWrap: 'wrap' as const,
    },
    cell: {
      borderRadius: 14,
      backgroundColor: c.bg,
      borderWidth: 1.5,
      borderColor: c.border,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
    },
    cellPressed: {
      backgroundColor: c.surface,
      transform: [{ scale: 0.96 }],
    },
    cellWin: {
      backgroundColor: 'rgba(52,211,153,0.18)',
      borderColor: 'rgba(52,211,153,0.75)',
    },
    emptyDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: c.border,
      opacity: 0.6,
    },
    event: {
      color: c.textMuted,
      fontSize: 12,
      textAlign: 'center' as const,
    },
  };
}
