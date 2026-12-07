import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import {
  ColorStackBoard as ColorStackBoardState,
  ColorStackColor,
  ColorStackPublicState,
  COLOR_STACK_COLORS,
  COLOR_STACK_TUBE_CAPACITY,
  colorStackHex,
  RoomView,
} from '../../api/games';
import { ThemeColors } from '../../theme';
import { useThemedStyles } from '../../theme/useThemedStyles';

type Props = {
  room: RoomView;
  meId: string;
  busy: boolean;
  onMove: (from: number, to: number) => void;
};

/** A tube is done once it is empty, or full of one colour. */
function tubeDone(tube: ColorStackColor[]): 'empty' | 'full' | null {
  if (tube.length === 0) return 'empty';
  if (tube.length === COLOR_STACK_TUBE_CAPACITY && tube.every((c) => c === tube[0])) {
    return 'full';
  }
  return null;
}

function Tube({
  tube,
  size,
  selected,
  onPress,
  styles,
}: {
  tube: ColorStackColor[];
  size: 'large' | 'small';
  selected: boolean;
  onPress?: () => void;
  styles: ReturnType<typeof boardStyles>;
}) {
  const slot = size === 'large' ? styles.slotLarge : styles.slotSmall;
  const done = tubeDone(tube);
  const Wrapper = onPress ? Pressable : View;
  return (
    <Wrapper
      onPress={onPress}
      style={[
        size === 'large' ? styles.tubeLarge : styles.tubeSmall,
        selected && styles.tubeSelected,
        done === 'full' && styles.tubeDone,
      ]}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={
        tube.length === 0
          ? 'Empty tube'
          : `Tube with ${tube.length} ball${tube.length === 1 ? '' : 's'}, top ${tube[tube.length - 1]}${done === 'full' ? ', sorted' : ''}`
      }
    >
      {Array.from({ length: COLOR_STACK_TUBE_CAPACITY }).map((_, i) => {
        const color = tube[i];
        return (
          <View
            key={i}
            style={[
              slot,
              color ? { backgroundColor: colorStackHex[color] } : styles.slotEmpty,
            ]}
          />
        );
      })}
    </Wrapper>
  );
}

/**
 * Color Stack — everyone races to sort their own identical tubes.
 *
 * Nobody waits a turn: tap one of your tubes to pick up its top colour, tap
 * another to pour it there. The server is the only one who decides whether
 * that pour was legal — this screen just shows whatever it sends back.
 */
export function ColorStackBoard({ room, meId, busy, onMove }: Props) {
  const styles = useThemedStyles(boardStyles);
  const cs = room.colorstack as ColorStackPublicState;
  const [selected, setSelected] = useState<number | null>(null);

  const myBoard: ColorStackBoardState | undefined = cs.boards[meId];
  const amSorted = (myBoard?.finishedAt ?? null) !== null;
  const canPlay = cs.phase === 'play' && !!myBoard && !amSorted && !busy;

  // Clear any pending selection the moment play stops (match ends, or it's
  // no longer safe to act), so a stale tap can't fire later.
  useEffect(() => {
    if (!canPlay) setSelected(null);
  }, [canPlay]);

  const nameOf = (id: string) =>
    room.players?.find((p) => p.userId === id)?.name?.trim() ||
    (id === meId ? 'You' : 'Player');

  const others = useMemo(
    () => cs.playerIds.filter((id) => id !== meId),
    [cs.playerIds, meId],
  );

  const pop = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!myBoard) return;
    pop.setValue(0.92);
    Animated.spring(pop, { toValue: 1, friction: 6, tension: 160, useNativeDriver: true }).start();
  }, [myBoard?.moves, pop]);

  function tapTube(index: number) {
    if (!canPlay || !myBoard) return;
    if (selected === null) {
      if (myBoard.tubes[index].length === 0) return; // nothing there to pick up
      setSelected(index);
      return;
    }
    if (selected === index) {
      setSelected(null);
      return;
    }
    onMove(selected, index);
    setSelected(null);
  }

  const winnerName = cs.winnerId ? nameOf(cs.winnerId) : null;
  const banner =
    cs.phase === 'done'
      ? cs.winnerId === meId
        ? '🏆 Sorted every tube first — you win!'
        : `${winnerName} sorted every tube first`
      : amSorted
        ? 'Your tubes are sorted — waiting on the rest of the race'
        : selected !== null
          ? 'Tap a tube to pour into'
          : 'Tap a tube, then tap where to pour it';

  return (
    <View style={styles.root}>
      <View style={[styles.banner, canPlay && selected === null && styles.bannerLive]}>
        {canPlay ? <View style={styles.bannerDot} /> : null}
        <Text style={styles.bannerText}>{banner}</Text>
      </View>

      <View style={styles.youHead}>
        <Text style={styles.youLabel}>You</Text>
        <Text style={styles.youMoves}>{myBoard?.moves ?? 0} moves</Text>
      </View>
      <Animated.View style={[styles.tubesRow, { transform: [{ scale: pop }] }]}>
        {(myBoard?.tubes ?? []).map((tube, i) => (
          <Tube
            key={i}
            tube={tube}
            size="large"
            selected={selected === i}
            onPress={canPlay ? () => tapTube(i) : undefined}
            styles={styles}
          />
        ))}
      </Animated.View>

      {others.length > 0 ? (
        <View style={styles.others}>
          {others.map((id) => {
            const board = cs.boards[id];
            if (!board) return null;
            const solvedCount = board.tubes.filter((t) => tubeDone(t) === 'full').length;
            return (
              <View key={id} style={styles.otherBoard}>
                <View style={styles.otherHead}>
                  <Text style={styles.otherName} numberOfLines={1}>
                    {nameOf(id)}
                    {board.finishedAt != null ? ' ✓' : ''}
                  </Text>
                  <Text style={styles.otherProgress}>
                    {solvedCount}/{COLOR_STACK_COLORS.length} · {board.moves} moves
                  </Text>
                </View>
                <View style={styles.tubesRowSmall}>
                  {board.tubes.map((tube, i) => (
                    <Tube key={i} tube={tube} size="small" selected={false} styles={styles} />
                  ))}
                </View>
              </View>
            );
          })}
        </View>
      ) : null}

      {cs.lastEvent ? (
        <Text style={styles.event} numberOfLines={1}>
          {cs.lastEvent}
        </Text>
      ) : null}
    </View>
  );
}

function boardStyles(c: ThemeColors) {
  return {
    root: { padding: 16, gap: 14 },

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

    youHead: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'space-between' as const,
    },
    youLabel: { color: c.text, fontSize: 14, fontWeight: '900' as const },
    youMoves: { color: c.textMuted, fontSize: 12, fontWeight: '700' as const },

    tubesRow: {
      flexDirection: 'row' as const,
      flexWrap: 'wrap' as const,
      gap: 8,
      justifyContent: 'center' as const,
    },
    tubesRowSmall: {
      flexDirection: 'row' as const,
      flexWrap: 'wrap' as const,
      gap: 4,
    },

    tubeLarge: {
      flexDirection: 'column-reverse' as const,
      width: 26,
      padding: 3,
      borderRadius: 13,
      backgroundColor: c.bg,
      borderWidth: 1,
      borderColor: c.border,
      gap: 2,
    },
    tubeSmall: {
      flexDirection: 'column-reverse' as const,
      width: 14,
      padding: 2,
      borderRadius: 7,
      backgroundColor: c.bg,
      borderWidth: 1,
      borderColor: c.border,
      gap: 1,
    },
    tubeSelected: {
      borderColor: '#facc15',
      borderWidth: 2,
    },
    tubeDone: {
      borderColor: 'rgba(34,197,94,0.6)',
    },

    slotLarge: {
      width: 18,
      height: 16,
      borderRadius: 8,
    },
    slotSmall: {
      width: 9,
      height: 8,
      borderRadius: 4,
    },
    slotEmpty: { backgroundColor: 'transparent' },

    others: { gap: 10 },
    otherBoard: {
      padding: 8,
      borderRadius: 12,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      gap: 6,
    },
    otherHead: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'space-between' as const,
      gap: 8,
    },
    otherName: { color: c.text, fontSize: 12, fontWeight: '800' as const, flexShrink: 1 },
    otherProgress: {
      color: c.textMuted,
      fontSize: 10,
      fontWeight: '700' as const,
      fontVariant: ['tabular-nums'] as never,
    },

    event: { color: c.textDim, fontSize: 12, textAlign: 'center' as const },
  };
}
