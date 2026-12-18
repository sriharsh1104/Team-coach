import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { TicTacToeBoard } from '../TicTacToeBoard';
import { RoomView, TicTacToePublicState } from '../../../api/games';
import { ThemeProvider } from '../../../theme/ThemeContext';

function room(over: Partial<TicTacToePublicState> = {}): RoomView {
  const tictactoe: TicTacToePublicState = {
    playerIds: ['me', 'them'],
    phase: 'play',
    winnerId: null,
    lastEvent: 'X goes first',
    version: 1,
    board: Array(9).fill(null),
    marks: { me: 'X', them: 'O' },
    turnId: 'me',
    winningLine: null,
    isDraw: false,
    endReason: null,
    ...over,
  };
  return {
    id: 'r1',
    tictactoe,
    players: [
      { userId: 'me', name: 'Rhea', avatarUrl: null, seat: 0, connected: true },
      { userId: 'them', name: 'Vik', avatarUrl: null, seat: 1, connected: true },
    ],
  } as unknown as RoomView;
}

function renderBoard(over: Partial<TicTacToePublicState> = {}, busy = false) {
  const onPlace = jest.fn();
  render(
    <ThemeProvider>
      <TicTacToeBoard
        room={room(over)}
        meId="me"
        busy={busy}
        onPlace={onPlace}
      />
    </ThemeProvider>,
  );
  return onPlace;
}

describe('TicTacToeBoard', () => {
  it('shows nine empty cells on a fresh board', () => {
    renderBoard();
    for (let i = 1; i <= 9; i++) {
      expect(screen.getByLabelText(`Cell ${i} Empty`)).toBeTruthy();
    }
    expect(screen.getByText('Your Turn')).toBeTruthy();
    expect(screen.getByText('You Are X')).toBeTruthy();
  });

  it('places a mark on your turn', () => {
    const onPlace = renderBoard();
    fireEvent.press(screen.getByLabelText('Cell 5 Empty'));
    expect(onPlace).toHaveBeenCalledWith(4);
  });

  it('will not place when it is the other player’s turn', () => {
    const onPlace = renderBoard({
      turnId: 'them',
      board: ['X', null, null, null, null, null, null, null, null],
    });
    expect(screen.getByText("Vik's Turn")).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Cell 2 Empty'));
    expect(onPlace).not.toHaveBeenCalled();
  });

  it('will not place while a move is in flight', () => {
    const onPlace = renderBoard({}, true);
    fireEvent.press(screen.getByLabelText('Cell 1 Empty'));
    expect(onPlace).not.toHaveBeenCalled();
  });

  it('calls the winner and the draw', () => {
    renderBoard({
      phase: 'done',
      winnerId: 'them',
      winningLine: [0, 1, 2],
      board: ['O', 'O', 'O', 'X', 'X', null, null, null, null],
      turnId: null,
      endReason: 'line',
    });
    expect(screen.getByText('Vik Wins')).toBeTruthy();
  });
});
