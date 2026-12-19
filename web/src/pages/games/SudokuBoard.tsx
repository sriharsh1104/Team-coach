import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { RoomView, SudokuPublicState } from '../../api/games';

type Props = {
  room: RoomView;
  meId: string;
  busy: boolean;
  isSpectating: boolean;
  onPlace: (cell: number, value: number) => void;
  onHint: (cell: number) => void;
  onRematch?: () => void;
};

function peerOf(a: number, b: number): boolean {
  const r = Math.floor(a / 9);
  const c = a % 9;
  const sr = Math.floor(b / 9);
  const sc = b % 9;
  return r === sr || c === sc || (Math.floor(r / 3) === Math.floor(sr / 3) && Math.floor(c / 3) === Math.floor(sc / 3));
}

/**
 * Shared 9×9 Sudoku. Clues stay locked. A correct fill scores a point and
 * passes the turn; a miss costs a life. Notes stay on this device only.
 */
export function SudokuBoard({ room, meId, busy, isSpectating, onPlace, onHint, onRematch }: Props) {
  const s = room.sudoku as SudokuPublicState;
  const [sel, setSel] = useState(0);
  const [notesOn, setNotesOn] = useState(false);
  const [notes, setNotes] = useState<Record<number, number[]>>({});
  const cellRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const nameOf = useCallback(
    (id: string | null) => {
      if (id === null) return 'Nobody';
      if (id === meId) return 'You';
      return room.players.find((p) => p.userId === id)?.name?.trim() || 'Opponent';
    },
    [meId, room.players],
  );

  const isMyTurn = s.phase === 'play' && s.turnId === meId && !s.out[meId] && !isSpectating;
  const canAct = isMyTurn && !busy;
  const selValue = s.grid[sel] ?? 0;
  const selEmpty = s.grid[sel] === 0;

  const status = useMemo(() => {
    if (s.phase === 'done') {
      if (s.isTie) return "It's A Tie";
      return s.winnerId === meId ? 'You Win' : `${nameOf(s.winnerId)} Wins`;
    }
    if (s.out[meId] && !isSpectating) return "You're Out";
    return isMyTurn ? 'Your Turn' : `${nameOf(s.turnId)}'s Turn`;
  }, [s, meId, isSpectating, isMyTurn, nameOf]);

  let eventText = s.lastEvent;
  for (const id of s.playerIds) {
    eventText = eventText.split(id).join(nameOf(id));
  }

  const focusCell = (index: number) => {
    setSel(index);
    cellRefs.current[index]?.focus();
    cellRefs.current[index]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const placeOrNote = (value: number) => {
    if (!canAct || !selEmpty) return;
    if (notesOn) {
      setNotes((n) => {
        const cur = n[sel] ?? [];
        return { ...n, [sel]: cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value].sort() };
      });
      return;
    }
    onPlace(sel, value);
  };

  const onGridKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const row = Math.floor(sel / 9);
    const col = sel % 9;
    let next: number | null = null;
    if (e.key === 'ArrowRight' && col < 8) next = sel + 1;
    if (e.key === 'ArrowLeft' && col > 0) next = sel - 1;
    if (e.key === 'ArrowDown' && row < 8) next = sel + 9;
    if (e.key === 'ArrowUp' && row > 0) next = sel - 9;
    if (next !== null) {
      e.preventDefault();
      focusCell(next);
      return;
    }
    if (/^[1-9]$/.test(e.key)) {
      e.preventDefault();
      placeOrNote(Number(e.key));
    }
  };

  return (
    <div className="sudoku-board-wrap">
      <p className={`sudoku-status${isMyTurn ? ' mine' : ''}`} aria-live="polite">
        {status}
      </p>

      <ul className="sudoku-players" role="list">
        {s.playerIds.map((id) => (
          <li key={id} className={`sudoku-player${s.turnId === id ? ' turn' : ''}${s.out[id] ? ' out' : ''}`}>
            <strong>{nameOf(id)}</strong>
            <span>Score {s.scores[id]}</span>
            <span className="sudoku-hearts">{s.out[id] ? 'Out' : '♥'.repeat(Math.max(0, s.lives[id]))}</span>
          </li>
        ))}
      </ul>

      <div
        className="sudoku-grid"
        role="grid"
        aria-label="Sudoku board"
        onKeyDown={onGridKeyDown}
      >
        {Array.from({ length: 9 }, (_, r) => (
          <div key={r} className="sudoku-row" role="row">
            {Array.from({ length: 9 }, (_, c) => {
              const i = r * 9 + c;
              const v = s.grid[i];
              const owner = s.filledBy[i];
              const classes = [
                'sudoku-cell',
                peerOf(i, sel) ? 'peer' : '',
                selValue !== 0 && v === selValue ? 'same' : '',
                sel === i ? 'selected' : '',
                c % 3 === 2 && c < 8 ? 'box-r' : '',
                r % 3 === 2 && r < 8 ? 'box-b' : '',
                s.given[i] ? 'given' : owner === meId ? 'mine' : owner ? 'theirs' : '',
              ]
                .filter(Boolean)
                .join(' ');
              return (
                <button
                  key={i}
                  ref={(el) => {
                    cellRefs.current[i] = el;
                  }}
                  type="button"
                  role="gridcell"
                  tabIndex={sel === i ? 0 : -1}
                  aria-selected={sel === i}
                  aria-label={`Row ${r + 1} Column ${c + 1} ${v || 'Empty'}`}
                  className={classes}
                  onClick={() => setSel(i)}
                >
                  {v !== 0 ? (
                    <span>{v}</span>
                  ) : (notes[i]?.length ?? 0) > 0 ? (
                    <span className="sudoku-notes">{notes[i].join(' ')}</span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <div className="sudoku-tools">
        <button
          type="button"
          className={`btn${notesOn ? ' btn-primary' : ''}`}
          aria-pressed={notesOn}
          disabled={!canAct}
          onClick={() => setNotesOn((n) => !n)}
        >
          {notesOn ? 'Notes On' : 'Notes Off'}
        </button>
        <button
          type="button"
          className="btn"
          disabled={!canAct || !selEmpty || (s.hintsLeft[meId] ?? 0) <= 0}
          onClick={() => onHint(sel)}
        >
          Hint ({s.hintsLeft[meId] ?? 0})
        </button>
      </div>

      <div className="sudoku-pad" role="toolbar" aria-label="Number pad">
        {Array.from({ length: 9 }, (_, k) => {
          const v = k + 1;
          const off = !canAct || !selEmpty || (!notesOn && s.remaining[k] === 0);
          return (
            <button
              key={v}
              type="button"
              className="sudoku-pad-key"
              disabled={off}
              aria-label={`Place ${v}`}
              onClick={() => placeOrNote(v)}
            >
              <strong>{v}</strong>
              <span>{s.remaining[k]}</span>
            </button>
          );
        })}
      </div>

      <p className="sudoku-event muted">{eventText}</p>

      {s.phase === 'done' && onRematch && !isSpectating ? (
        <button type="button" className="btn btn-primary" disabled={busy} onClick={onRematch}>
          Play Again
        </button>
      ) : null}
    </div>
  );
}
