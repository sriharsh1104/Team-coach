import React from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import { RoomView, TicTacToePublicState } from '../../api/games';
import { ThemeColors } from '../../theme';
import { useThemedStyles } from '../../theme/useThemedStyles';

type Props = {
  room: RoomView;
  meId: string;
  busy: boolean;
  onPlace: (cell: number) => void;
};

/**
 * Tic Tac Toe — a 3×3 board. Seat order is X then O; X always opens.
 * The winning line lights up once the match is decided.
 */
export function TicTacToeBoard({ room, meId, busy, onPlace }: Props) {
  const styles = useThemedStyles(boardStyles);
  const ttt = room.tictactoe as TicTacToePublicState;
  const { width } = useWindowDimensions();
  const size = Math.min(width - 48, 360);
  const cellSize = size / 3;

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
      <Text style={styles.sub}>
        {myMark ? `You Are ${myMark}` : 'Watching'}
      </Text>
      <View style={[styles.banner, isMyTurn && styles.bannerLive]}>
        {isMyTurn ? <View style={styles.bannerDot} /> : null}
        <Text style={styles.bannerText}>{status}</Text>
      </View>

      <View style={[styles.grid, { width: size, height: size }]}>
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
              <Text
                style={[
                  styles.mark,
                  cell === 'X' ? styles.markX : styles.markO,
                ]}
              >
                {cell ?? ''}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {ttt.lastEvent ? (
        <Text style={styles.event}>{ttt.lastEvent}</Text>
      ) : null}
    </View>
  );
}

function boardStyles(c: ThemeColors) {
  return {
    root: {
      alignItems: 'center' as const,
      paddingHorizontal: 16,
      paddingTop: 12,
      paddingBottom: 8,
      gap: 12,
    },
    sub: {
      color: c.textMuted,
      fontSize: 13,
      fontWeight: '700' as const,
    },
    banner: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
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
    bannerDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: '#22c55e',
    },
    bannerText: {
      color: c.text,
      fontSize: 13,
      fontWeight: '800' as const,
    },
    grid: {
      flexDirection: 'row' as const,
      flexWrap: 'wrap' as const,
      borderRadius: 12,
      overflow: 'hidden' as const,
      backgroundColor: c.border,
    },
    cell: {
      backgroundColor: c.bg,
      borderWidth: 1,
      borderColor: c.border,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
    },
    cellPressed: {
      backgroundColor: c.surface,
    },
    cellWin: {
      backgroundColor: 'rgba(34,197,94,0.22)',
    },
    mark: {
      fontSize: 48,
      fontWeight: '800' as const,
    },
    markX: { color: c.link },
    markO: { color: '#f472b6' },
    event: {
      color: c.textMuted,
      fontSize: 13,
      textAlign: 'center' as const,
    },
  };
}
