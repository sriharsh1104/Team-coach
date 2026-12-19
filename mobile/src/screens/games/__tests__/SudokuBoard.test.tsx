import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { SudokuBoard } from '../SudokuBoard';
import { RoomView, SudokuPublicState } from '../../../api/games';
import { ThemeProvider } from '../../../theme/ThemeContext';

function emptyGrid(): number[] {
  return Array(81).fill(0);
}

function room(over: Partial<SudokuPublicState> = {}): RoomView {
  const grid = emptyGrid();
  grid[0] = 5;
  const sudoku: SudokuPublicState = {
    playerIds: ['me', 'them'],
    phase: 'play',
    winnerId: null,
    lastEvent: 'Game started. Fill the board with correct numbers.',
    version: 0,
    grid,
    given: grid.map((v) => v !== 0),
    filledBy: Array(81).fill(null),
    scores: { me: 0, them: 0 },
    lives: { me: 3, them: 3 },
    hintsLeft: { me: 3, them: 3 },
    out: { me: false, them: false },
    turnId: 'me',
    isTie: false,
    remaining: [9, 9, 9, 9, 8, 9, 9, 9, 9],
    endReason: null,
    ...over,
  };
  return {
    id: 'r1',
    sudoku,
    players: [
      { userId: 'me', name: 'Rhea', avatarUrl: null, seat: 0, connected: true },
      { userId: 'them', name: 'Vik', avatarUrl: null, seat: 1, connected: true },
    ],
  } as unknown as RoomView;
}

describe('SudokuBoard', () => {
  it('places a number into the selected empty cell', () => {
    const onMove = jest.fn();
    render(
      <ThemeProvider>
        <SudokuBoard room={room()} meId="me" busy={false} onMove={onMove} />
      </ThemeProvider>,
    );

    fireEvent.press(screen.getByLabelText('Row 1 Column 2 Empty'));
    fireEvent.press(screen.getByLabelText('Place 7'));
    expect(onMove).toHaveBeenCalledWith({ type: 'place', cell: 1, value: 7 });
  });

  it('asks for a hint on the selected empty cell', () => {
    const onMove = jest.fn();
    render(
      <ThemeProvider>
        <SudokuBoard room={room()} meId="me" busy={false} onMove={onMove} />
      </ThemeProvider>,
    );
    fireEvent.press(screen.getByLabelText('Row 2 Column 1 Empty'));
    fireEvent.press(screen.getByLabelText('Hint, 3 left'));
    expect(onMove).toHaveBeenCalledWith({ type: 'hint', cell: 9 });
  });
});
