import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  GestureResponderEvent,
  GestureResponderHandlers,
  Text,
  View,
} from 'react-native';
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

/** Finger movement under this (dp) is a tap, not a drag. */
const DRAG_THRESHOLD = 10;
const GHOST_SIZE = 28;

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
  hovered,
  lifted,
  interactive,
  handlers,
  setRef,
  styles,
}: {
  tube: ColorStackColor[];
  size: 'large' | 'small';
  selected: boolean;
  hovered?: boolean;
  lifted?: boolean;
  interactive?: boolean;
  handlers?: GestureResponderHandlers;
  setRef?: (node: View | null) => void;
  styles: ReturnType<typeof boardStyles>;
}) {
  const slot = size === 'large' ? styles.slotLarge : styles.slotSmall;
  const done = tubeDone(tube);
  return (
    <View
      ref={setRef}
      {...handlers}
      style={[
        size === 'large' ? styles.tubeLarge : styles.tubeSmall,
        selected && styles.tubeSelected,
        hovered && styles.tubeHover,
        done === 'full' && styles.tubeDone,
        lifted && styles.tubeLifted,
      ]}
      accessibilityRole={interactive ? 'button' : undefined}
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
          >
            {color ? (
              <View style={size === 'large' ? styles.ballGlossLarge : styles.ballGlossSmall} />
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/**
 * Color Stack — everyone races to sort their own identical tubes.
 *
 * Nobody waits a turn: drag a tube onto another to pour its top colour
 * there, or just tap-then-tap if dragging on a small screen is fiddly. The
 * server is the only one who decides whether that pour was legal — this
 * screen just shows whatever it sends back.
 */
export function ColorStackBoard({ room, meId, busy, onMove }: Props) {
  const styles = useThemedStyles(boardStyles);
  const cs = room.colorstack as ColorStackPublicState;
  const [selected, setSelected] = useState<number | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [ghostColor, setGhostColor] = useState<ColorStackColor | null>(null);

  const myBoard: ColorStackBoardState | undefined = cs.boards[meId];
  const amSorted = (myBoard?.finishedAt ?? null) !== null;
  const canPlay = cs.phase === 'play' && !!myBoard && !amSorted && !busy;

  // Event handlers below fire long after this render, so they read state
  // through this ref rather than closing over a stale canPlay/myBoard/onMove.
  const latest = useRef({ canPlay, myBoard, onMove });
  latest.current = { canPlay, myBoard, onMove };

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

  // ── Drag plumbing ─────────────────────────────────────────────────────
  //
  // Hand-rolled on the raw responder props rather than PanResponder: we only
  // ever need this touch's own pageX/pageY, never its velocity or history,
  // so there is nothing PanResponder's gesture-state tracking buys us here.
  const rootNode = useRef<View>(null);
  const rootRect = useRef({ x: 0, y: 0 });
  const tubeNodes = useRef<Record<number, View | null>>({});
  const tubeRects = useRef<Record<number, { x: number; y: number; w: number; h: number }>>({});
  const dragged = useRef(false);
  const dragStart = useRef({ x: 0, y: 0 });
  const ghostPos = useRef(new Animated.ValueXY()).current;
  const ghostScale = useRef(new Animated.Value(0)).current;

  function measureAll(done: () => void) {
    const indices = Object.keys(tubeNodes.current).map(Number);
    let remaining = indices.length + 1;
    const dec = () => {
      remaining -= 1;
      if (remaining === 0) done();
    };
    if (rootNode.current) {
      rootNode.current.measure((_x, _y, _w, _h, pageX, pageY) => {
        rootRect.current = { x: pageX, y: pageY };
        dec();
      });
    } else {
      dec();
    }
    indices.forEach((i) => {
      const node = tubeNodes.current[i];
      if (!node) {
        dec();
        return;
      }
      node.measure((_x, _y, w, h, pageX, pageY) => {
        tubeRects.current[i] = { x: pageX, y: pageY, w, h };
        dec();
      });
    });
  }

  function hitTest(pageX: number, pageY: number): number | null {
    for (const [key, r] of Object.entries(tubeRects.current)) {
      if (pageX >= r.x && pageX <= r.x + r.w && pageY >= r.y && pageY <= r.y + r.h) {
        return Number(key);
      }
    }
    return null;
  }

  function handlersFor(index: number): GestureResponderHandlers {
    return {
      onStartShouldSetResponder: () => latest.current.canPlay,
      onResponderTerminationRequest: () => false,
      onResponderGrant: (e: GestureResponderEvent) => {
        dragged.current = false;
        dragStart.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
        measureAll(() => {
          const tube = latest.current.myBoard?.tubes[index] ?? [];
          const r = tubeRects.current[index];
          if (r) {
            ghostPos.setValue({
              x: r.x + r.w / 2 - GHOST_SIZE / 2 - rootRect.current.x,
              y: r.y - GHOST_SIZE / 2 - rootRect.current.y,
            });
          }
          setGhostColor(tube.length ? tube[tube.length - 1] : null);
          setDragFrom(index);
        });
      },
      onResponderMove: (e: GestureResponderEvent) => {
        const { pageX, pageY } = e.nativeEvent;
        if (
          !dragged.current &&
          (Math.abs(pageX - dragStart.current.x) > DRAG_THRESHOLD ||
            Math.abs(pageY - dragStart.current.y) > DRAG_THRESHOLD)
        ) {
          dragged.current = true;
          Animated.timing(ghostScale, { toValue: 1, duration: 90, useNativeDriver: true }).start();
        }
        if (!dragged.current) return;
        ghostPos.setValue({
          x: pageX - GHOST_SIZE / 2 - rootRect.current.x,
          y: pageY - GHOST_SIZE - rootRect.current.y,
        });
        setHoverIndex(hitTest(pageX, pageY));
      },
      onResponderRelease: (e: GestureResponderEvent) => {
        const { myBoard: board, onMove: move } = latest.current;
        ghostScale.setValue(0);
        setDragFrom(null);
        setHoverIndex(null);
        if (dragged.current) {
          const target = hitTest(e.nativeEvent.pageX, e.nativeEvent.pageY);
          if (target !== null && target !== index) move(index, target);
          return;
        }
        // Not enough movement to count as a drag — fall back to tap-tap.
        setSelected((sel) => {
          if (sel === null) return (board?.tubes[index]?.length ?? 0) > 0 ? index : null;
          if (sel === index) return null;
          move(sel, index);
          return null;
        });
      },
      onResponderTerminate: () => {
        ghostScale.setValue(0);
        setDragFrom(null);
        setHoverIndex(null);
      },
    };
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
          : 'Drag a tube onto another to pour — or tap, tap';

  return (
    <View style={styles.root} ref={rootNode}>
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
            hovered={hoverIndex === i && dragFrom !== i}
            lifted={dragFrom === i}
            interactive={canPlay}
            handlers={canPlay ? handlersFor(i) : undefined}
            setRef={(node) => {
              tubeNodes.current[i] = node;
            }}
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

      <Animated.View
        pointerEvents="none"
        style={[
          styles.ghost,
          ghostColor ? { backgroundColor: colorStackHex[ghostColor] } : null,
          {
            opacity: ghostScale,
            transform: [
              { translateX: ghostPos.x },
              { translateY: ghostPos.y },
              { scale: ghostScale },
            ],
          },
        ]}
      />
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
      width: 32,
      padding: 4,
      paddingTop: 7,
      borderTopLeftRadius: 8,
      borderTopRightRadius: 8,
      borderBottomLeftRadius: 16,
      borderBottomRightRadius: 16,
      backgroundColor: 'rgba(15,23,42,0.55)',
      borderWidth: 1.5,
      borderColor: 'rgba(148,163,184,0.35)',
      gap: 3,
      alignItems: 'center' as const,
    },
    tubeSmall: {
      flexDirection: 'column-reverse' as const,
      width: 17,
      padding: 2,
      paddingTop: 4,
      borderTopLeftRadius: 5,
      borderTopRightRadius: 5,
      borderBottomLeftRadius: 9,
      borderBottomRightRadius: 9,
      backgroundColor: 'rgba(15,23,42,0.45)',
      borderWidth: 1,
      borderColor: 'rgba(148,163,184,0.3)',
      gap: 2,
      alignItems: 'center' as const,
    },
    tubeSelected: {
      borderColor: '#facc15',
      borderWidth: 2,
      backgroundColor: 'rgba(250,204,21,0.12)',
      transform: [{ translateY: -4 }],
    },
    tubeHover: {
      borderColor: '#38bdf8',
      borderWidth: 2,
      backgroundColor: 'rgba(56,189,248,0.16)',
    },
    tubeDone: {
      borderColor: 'rgba(52,211,153,0.75)',
      backgroundColor: 'rgba(16,185,129,0.1)',
    },
    tubeLifted: {
      opacity: 0.45,
    },

    slotLarge: {
      width: 22,
      height: 22,
      borderRadius: 11,
      overflow: 'hidden' as const,
      borderWidth: 1,
      borderColor: 'rgba(0,0,0,0.28)',
    },
    slotSmall: {
      width: 11,
      height: 11,
      borderRadius: 6,
      overflow: 'hidden' as const,
    },
    slotEmpty: { backgroundColor: 'transparent', borderWidth: 0 },
    ballGlossLarge: {
      position: 'absolute' as const,
      top: 3,
      left: 4,
      width: 7,
      height: 5,
      borderRadius: 4,
      backgroundColor: 'rgba(255,255,255,0.55)',
    },
    ballGlossSmall: {
      position: 'absolute' as const,
      top: 2,
      left: 2,
      width: 4,
      height: 3,
      borderRadius: 2,
      backgroundColor: 'rgba(255,255,255,0.5)',
    },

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

    ghost: {
      position: 'absolute' as const,
      width: GHOST_SIZE,
      height: GHOST_SIZE,
      borderRadius: GHOST_SIZE / 2,
      borderWidth: 2,
      borderColor: 'rgba(255,255,255,0.85)',
      shadowColor: '#000',
      shadowOpacity: 0.35,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 3 },
      elevation: 8,
    },
  };
}
