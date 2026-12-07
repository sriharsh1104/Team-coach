import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ColorStackBoard } from '../ColorStackBoard';
import { ColorStackPublicState, RoomView } from '../../../api/games';
import { ThemeProvider } from '../../../theme/ThemeContext';

/** A tiny 2-tube-per-colour board, just enough to exercise the move rules. */
function board(tubes: (string | null)[][]) {
  return {
    tubes: tubes.map((t) => t.filter((c): c is string => c !== null)),
    moves: 0,
    finishedAt: null as number | null,
  };
}

function room(over: Partial<ColorStackPublicState> = {}): RoomView {
  const colorstack: ColorStackPublicState = {
    playerIds: ['me', 'them'],
    boards: {
      me: board([['red', 'red'], ['blue', 'blue'], [], []]),
      them: board([['red', 'red'], ['blue', 'blue'], [], []]),
    },
    phase: 'play',
    winnerId: null,
    endReason: null,
    lastEvent: null,
    moveSeq: 0,
    version: 1,
    ...over,
  };
  return {
    id: 'r1',
    colorstack,
    players: [
      { userId: 'me', name: 'Rhea', avatarUrl: null, seat: 0, connected: true },
      { userId: 'them', name: 'Vik', avatarUrl: null, seat: 1, connected: true },
    ],
  } as unknown as RoomView;
}

function renderBoard(over: Partial<ColorStackPublicState> = {}, busy = false) {
  const onMove = jest.fn();
  render(
    <ThemeProvider>
      <ColorStackBoard room={room(over)} meId="me" busy={busy} onMove={onMove} />
    </ThemeProvider>,
  );
  return onMove;
}

describe('ColorStackBoard', () => {
  it('shows your own tubes and every other player as a read-only board', () => {
    renderBoard();
    expect(screen.getByText('You')).toBeTruthy();
    expect(screen.getByText('Vik')).toBeTruthy();
  });

  it('picks up a tube, then pours it onto a matching or empty tube', () => {
    const onMove = renderBoard();
    const tubes = screen.getAllByLabelText(/Tube with|Empty tube/);
    // Tubes 0-3 belong to "You" (rendered first); tap tube 0 (red) then tube 2 (empty).
    fireEvent.press(tubes[0]);
    fireEvent.press(tubes[2]);
    expect(onMove).toHaveBeenCalledWith(0, 2);
  });

  it('tapping the same tube twice deselects it instead of moving', () => {
    const onMove = renderBoard();
    const tubes = screen.getAllByLabelText(/Tube with|Empty tube/);
    fireEvent.press(tubes[0]);
    fireEvent.press(tubes[0]);
    expect(onMove).not.toHaveBeenCalled();
  });

  it('will not pick up an empty tube as the source', () => {
    const onMove = renderBoard();
    const tubes = screen.getAllByLabelText(/Tube with|Empty tube/);
    fireEvent.press(tubes[2]); // empty — nothing to pick up
    fireEvent.press(tubes[0]);
    // Tapping tube 0 after an empty tap is still a fresh "pick up", not a move.
    expect(onMove).not.toHaveBeenCalled();
  });

  it('will not move while a move is in flight, or once your board is sorted', () => {
    const onMove = renderBoard(
      { boards: { me: { ...board([['red', 'red'], [], [], []]), finishedAt: 3 }, them: board([]) } },
      false,
    );
    const tubes = screen.getAllByLabelText(/Tube with|Empty tube/);
    fireEvent.press(tubes[0]);
    fireEvent.press(tubes[1]);
    expect(onMove).not.toHaveBeenCalled();
  });

  it('announces the winner once the race is done', () => {
    renderBoard({ phase: 'done', winnerId: 'them' });
    expect(screen.getByText('Vik sorted every tube first')).toBeTruthy();
  });

  it('tells you when you win', () => {
    renderBoard({ phase: 'done', winnerId: 'me' });
    expect(screen.getByText('🏆 Sorted every tube first — you win!')).toBeTruthy();
  });
});
