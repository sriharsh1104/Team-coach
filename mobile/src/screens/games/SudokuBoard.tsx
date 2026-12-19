import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { RoomView, SudokuPublicState } from '../../api/games';
import { ThemeColors } from '../../theme';
import { useThemedStyles } from '../../theme/useThemedStyles';

export type SudokuMove =
  | { type: 'place'; cell: number; value: number }
  | { type: 'hint'; cell: number };

type Props = {
  room: RoomView;
  meId: string;
  busy: boolean;
  onMove: (move: SudokuMove) => void;
};

/**
 * Shared 9×9 Sudoku. Clues stay locked. A correct fill scores a point and
 * passes the turn; a miss costs a life. Notes stay on this device only.
 */
export function SudokuBoard({ room, meId, busy, onMove }: Props) {
  const styles = useThemedStyles(boardStyles);
  const s = room.sudoku as SudokuPublicState;
  const { width } = useWindowDimensions();
  const size = Math.min(width - 24, 420);
  const cellSize = Math.floor(size / 9);
  const boardSize = cellSize * 9;

  const [sel, setSel] = useState<number | null>(null);
  const [notesOn, setNotesOn] = useState(false);
  const [notes, setNotes] = useState<Record<number, number[]>>({});

  const nameOf = (id: string | null) => {
    if (id === null) return 'Nobody';
    if (id === meId) return 'You';
    return room.players.find((p) => p.userId === id)?.name?.trim() || 'Opponent';
  };

  const isMyTurn = s.phase === 'play' && s.turnId === meId && !s.out[meId];
  const canAct = isMyTurn && !busy;
  const selValue = sel !== null ? s.grid[sel] : 0;
  const selEmpty = sel !== null && s.grid[sel] === 0;

  let status: string;
  if (s.phase === 'done') {
    status = s.isTie ? "It's A Tie" : s.winnerId === meId ? 'You Win' : 'You Lose';
  } else if (s.out[meId]) status = "You're Out";
  else status = isMyTurn ? 'Your Turn' : `${nameOf(s.turnId)}'s Turn`;

  const press = (v: number) => {
    if (!canAct || sel === null || !selEmpty) return;
    if (notesOn) {
      setNotes((n) => {
        const cur = n[sel] ?? [];
        return { ...n, [sel]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v].sort() };
      });
      return;
    }
    onMove({ type: 'place', cell: sel, value: v });
  };

  const hint = () => {
    if (!canAct || sel === null || !selEmpty) return;
    onMove({ type: 'hint', cell: sel });
  };

  const peer = (i: number) => {
    if (sel === null) return false;
    const r = Math.floor(i / 9);
    const c = i % 9;
    const sr = Math.floor(sel / 9);
    const sc = sel % 9;
    return (
      r === sr ||
      c === sc ||
      (Math.floor(r / 3) === Math.floor(sr / 3) && Math.floor(c / 3) === Math.floor(sc / 3))
    );
  };

  let eventText = s.lastEvent;
  for (const id of s.playerIds) {
    eventText = eventText.split(id).join(nameOf(id));
  }

  return (
    <View style={styles.root}>
      <Text style={styles.title}>Sudoku</Text>
      <Text style={[styles.status, isMyTurn && styles.statusMine]}>{status}</Text>

      <View style={styles.players}>
        {s.playerIds.map((id) => (
          <View
            key={id}
            style={[styles.player, s.turnId === id && styles.playerTurn, s.out[id] && styles.playerOut]}
          >
            <Text style={styles.playerName} numberOfLines={1}>
              {nameOf(id)}
            </Text>
            <Text style={styles.playerStat}>{`Score ${s.scores[id]}`}</Text>
            <Text style={styles.hearts}>{s.out[id] ? 'Out' : '♥'.repeat(Math.max(0, s.lives[id]))}</Text>
          </View>
        ))}
      </View>

      <View style={{ width: boardSize, height: boardSize }}>
        {Array.from({ length: 9 }, (_, r) => (
          <View key={r} style={styles.row}>
            {Array.from({ length: 9 }, (_, c) => {
              const i = r * 9 + c;
              const v = s.grid[i];
              const same = selValue !== 0 && v === selValue;
              const owner = s.filledBy[i];
              return (
                <Pressable
                  key={i}
                  accessibilityRole="button"
                  accessibilityLabel={`Row ${r + 1} Column ${c + 1} ${v || 'Empty'}`}
                  onPress={() => setSel(i)}
                  style={[
                    styles.cell,
                    { width: cellSize, height: cellSize },
                    peer(i) && styles.cellPeer,
                    same && styles.cellSame,
                    sel === i && styles.cellSelected,
                    {
                      borderRightWidth: c % 3 === 2 && c < 8 ? 2 : StyleSheet.hairlineWidth,
                      borderBottomWidth: r % 3 === 2 && r < 8 ? 2 : StyleSheet.hairlineWidth,
                    },
                  ]}
                >
                  {v !== 0 ? (
                    <Text
                      style={[
                        styles.digit,
                        { fontSize: cellSize * 0.55 },
                        s.given[i] ? styles.digitGiven : owner === meId ? styles.digitMine : styles.digitTheirs,
                      ]}
                    >
                      {v}
                    </Text>
                  ) : (notes[i]?.length ?? 0) > 0 ? (
                    <Text style={[styles.note, { fontSize: cellSize * 0.22 }]}>{notes[i].join(' ')}</Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      <View style={styles.tools}>
        <Pressable
          disabled={!canAct}
          onPress={() => setNotesOn((n) => !n)}
          style={[styles.tool, notesOn && styles.toolOn, !canAct && styles.disabled]}
          accessibilityRole="button"
          accessibilityLabel={notesOn ? 'Notes On' : 'Notes Off'}
        >
          <Text style={styles.toolText}>{notesOn ? 'Notes On' : 'Notes Off'}</Text>
        </Pressable>
        <Pressable
          disabled={!canAct || !selEmpty || (s.hintsLeft[meId] ?? 0) <= 0}
          onPress={hint}
          style={[
            styles.tool,
            (!canAct || !selEmpty || (s.hintsLeft[meId] ?? 0) <= 0) && styles.disabled,
          ]}
          accessibilityRole="button"
          accessibilityLabel={`Hint, ${s.hintsLeft[meId] ?? 0} left`}
        >
          <Text style={styles.toolText}>{`Hint (${s.hintsLeft[meId] ?? 0})`}</Text>
        </Pressable>
      </View>

      <View style={styles.pad}>
        {Array.from({ length: 9 }, (_, k) => {
          const v = k + 1;
          const off = !canAct || !selEmpty || (!notesOn && s.remaining[k] === 0);
          return (
            <Pressable
              key={v}
              disabled={off}
              onPress={() => press(v)}
              style={[styles.padKey, off && styles.disabled]}
              accessibilityRole="button"
              accessibilityLabel={`Place ${v}`}
            >
              <Text style={styles.padDigit}>{v}</Text>
              <Text style={styles.padLeft}>{s.remaining[k]}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.event}>{eventText}</Text>
    </View>
  );
}

function boardStyles(c: ThemeColors) {
  return {
    root: {
      alignItems: 'center' as const,
      paddingTop: 12,
      paddingHorizontal: 12,
      paddingBottom: 8,
    },
    title: { color: c.text, fontSize: 22, fontWeight: '800' as const },
    status: { color: c.textMuted, fontSize: 16, fontWeight: '700' as const, marginTop: 4, marginBottom: 10 },
    statusMine: { color: '#34d399' },
    players: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8, marginBottom: 12, justifyContent: 'center' as const },
    player: {
      backgroundColor: c.surface,
      borderRadius: 10,
      paddingVertical: 6,
      paddingHorizontal: 10,
      alignItems: 'center' as const,
      borderWidth: 1,
      borderColor: c.border,
      minWidth: 84,
      maxWidth: 120,
    },
    playerTurn: { borderColor: '#34d399' },
    playerOut: { opacity: 0.4 },
    playerName: { color: c.text, fontSize: 13, fontWeight: '700' as const },
    playerStat: { color: c.textMuted, fontSize: 12 },
    hearts: { color: '#f87171', fontSize: 12, minHeight: 16 },
    row: { flexDirection: 'row' as const },
    cell: {
      backgroundColor: c.surface,
      borderColor: c.border,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
    },
    cellPeer: { backgroundColor: 'rgba(168,176,255,0.10)' },
    cellSame: { backgroundColor: 'rgba(96,165,250,0.22)' },
    cellSelected: { backgroundColor: 'rgba(43,79,133,0.85)' },
    digit: { fontWeight: '700' as const },
    digitGiven: { color: c.text },
    digitMine: { color: '#60a5fa' },
    digitTheirs: { color: '#f472b6' },
    note: { color: c.textMuted, textAlign: 'center' as const },
    tools: { flexDirection: 'row' as const, gap: 12, marginTop: 16 },
    tool: {
      backgroundColor: c.surface,
      borderRadius: 10,
      paddingVertical: 12,
      paddingHorizontal: 18,
      minHeight: 44,
      justifyContent: 'center' as const,
      borderWidth: 1,
      borderColor: c.border,
    },
    toolOn: { backgroundColor: 'rgba(43,79,133,0.85)' },
    toolText: { color: c.text, fontSize: 14, fontWeight: '700' as const },
    pad: { flexDirection: 'row' as const, gap: 4, marginTop: 14, flexWrap: 'wrap' as const, justifyContent: 'center' as const },
    padKey: {
      minWidth: 36,
      minHeight: 44,
      backgroundColor: c.surface,
      borderRadius: 8,
      paddingVertical: 6,
      paddingHorizontal: 6,
      alignItems: 'center' as const,
      borderWidth: 1,
      borderColor: c.border,
    },
    padDigit: { color: c.link, fontSize: 20, fontWeight: '800' as const },
    padLeft: { color: c.textMuted, fontSize: 11 },
    disabled: { opacity: 0.35 },
    event: { color: c.textMuted, fontSize: 13, marginTop: 16, textAlign: 'center' as const },
  };
}
